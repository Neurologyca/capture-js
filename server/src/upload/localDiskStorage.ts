/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { constants } from 'node:fs'
import * as nodeFs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { FileLockTimeoutError, createFileLock, type FileLockOptions } from './fileLock'
import { UploadBusyError } from './lock'
import {
  UploadStorageError,
  type UploadAppendResult, type UploadCreateResult, type UploadLease, type UploadState, type UploadStorage,
  type UploadTombstone,
} from './storage'

























export interface LocalDiskStorageOptions { dir: string; partBytes?: number }


export type DiskFs = Pick<typeof nodeFs,
  'link' | 'mkdir' | 'open' | 'readFile' | 'readdir' | 'rename' | 'rm' | 'rmdir' | 'stat' | 'unlink' | 'utimes' | 'writeFile'>
export interface DiskSeam { fs?: DiskFs; platform?: NodeJS.Platform; lock?: Omit<FileLockOptions, 'fs'> }

const DEFAULT_PART_BYTES = 2 * 1024 * 1024
const LOCKS = '.locks'



const ID_RE = /^[A-Za-z0-9-]{1,64}$/
const CREATE_LOCK = '@create'
const RETRYABLE_FS = new Set(['EPERM', 'EACCES', 'EBUSY'])




const FS_RETRY_MS = 2_000
const FS_RETRY_SLEEP_MS = 10

const STALE_LOCK_TMP_MS = 60_000

type Paths = { dir: string; video: string; state: string; tomb: string; lease: string; committed: string }
type LeaseFile = { token: string; expiresAt: number }

const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? '')
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))


const mono = () => performance.now()

export function localDiskStorage(opts: LocalDiskStorageOptions): UploadStorage {
  return createLocalDiskStorage(opts, {})
}

export function createLocalDiskStorage(opts: LocalDiskStorageOptions, seam: DiskSeam): UploadStorage {
  if (typeof opts?.dir !== 'string' || opts.dir === '') throw new TypeError('localDiskStorage: dir is required')
  const partBytes = opts.partBytes ?? DEFAULT_PART_BYTES
  if (!Number.isSafeInteger(partBytes) || partBytes <= 0) throw new TypeError('localDiskStorage: partBytes must be a positive integer')
  const fs: DiskFs = seam.fs ?? nodeFs
  const platform = seam.platform ?? process.platform
  const root = resolve(opts.dir)
  const locksDir = join(root, LOCKS)
  const fileLock = createFileLock({ ...seam.lock, fs })

  
  function paths(id: string): Paths {
    if (typeof id !== 'string' || !ID_RE.test(id)) {
      throw new RangeError('localDiskStorage: the captureId must match /^[A-Za-z0-9-]{1,64}$/; it could resolve outside dir or alias another entry')
    }
    const dir = resolve(root, id)
    if (dirname(dir) !== root) throw new RangeError('localDiskStorage: the captureId resolves outside dir')
    return {
      dir, video: join(dir, 'video'), state: join(dir, 'state.json'), tomb: join(dir, 'tombstone.json'), lease: join(dir, 'lease'),
      committed: join(dir, 'committed'),
    }
  }

  async function retrying<T>(op: () => Promise<T>): Promise<T> {
    const deadline = mono() + FS_RETRY_MS
    for (;;) {
      try { return await op() } catch (e) {
        if (RETRYABLE_FS.has(codeOf(e)) && mono() < deadline) { await sleep(FS_RETRY_SLEEP_MS); continue }
        throw e
      }
    }
  }

  async function readJson<T>(file: string): Promise<T | null> {
    try { return JSON.parse(await retrying(() => fs.readFile(file, 'utf8'))) as T } catch (e) {
      if (codeOf(e) === 'ENOENT') return null
      throw e
    }
  }

  async function exists(file: string): Promise<boolean> {
    try { await retrying(() => fs.stat(file)); return true } catch (e) { if (codeOf(e) === 'ENOENT') return false; throw e }
  }

  
  
  async function syncDir(dir: string): Promise<void> {
    if (platform === 'win32') return
    const h = await fs.open(dir, 'r')
    try { await h.sync() } finally { await h.close() }
  }

  
  
  async function replace(file: string, data: string, durable: boolean): Promise<void> {
    const tmp = `${file}.${randomUUID()}.tmp`
    const h = await fs.open(tmp, 'w')
    try {
      await h.writeFile(data)
      if (durable) await h.sync()
    } finally { await h.close() }
    try { await retrying(() => fs.rename(tmp, file)) } catch (e) {
      await fs.unlink(tmp).catch(() => undefined)
      throw e
    }
    if (durable) await syncDir(dirname(file))
  }

  
  
  
  const chains = new Map<string, Promise<void>>()
  function mutex<T>(name: string, fn: () => Promise<T>, id = name): Promise<T> {
    const prev = chains.get(name) ?? Promise.resolve()
    const run = prev.then(async () => {
      await fs.mkdir(locksDir, { recursive: true })
      try {
        return await fileLock.withLock(join(locksDir, `${name}.lock`), fn)
      } catch (e) {
        if (e instanceof FileLockTimeoutError) throw new UploadBusyError(id, 'timeout')
        throw e
      }
    })
    const tail = run.then(() => undefined, () => undefined)
    chains.set(name, tail)
    void tail.then(() => { if (chains.get(name) === tail) chains.delete(name) })
    return run
  }

  
  async function readTomb(p: Paths, now = Date.now()): Promise<UploadTombstone | 'gone' | null> {
    let t: UploadTombstone | null
    try { t = await readJson<UploadTombstone>(p.tomb) } catch (e) { if (e instanceof SyntaxError) return 'gone'; throw e }
    if (t === null) return null
    return typeof t.expiresAt === 'number' && t.expiresAt > now ? t : 'gone'
  }

  
  
  
  
  async function readEntry(p: Paths): Promise<UploadState | UploadTombstone | null> {
    let state: UploadState | null = null
    let corrupt: unknown = null
    try { state = await readJson<UploadState>(p.state) } catch (e) { if (!(e instanceof SyntaxError)) throw e; corrupt = e }
    const tomb = await readTomb(p)
    if (tomb === 'gone') return null
    if (tomb !== null) return tomb
    if (corrupt !== null) throw new UploadStorageError(`localDiskStorage: the state of ${basename(p.dir)} cannot be read`, { cause: corrupt })
    return state
  }

  
  async function liveState(p: Paths): Promise<UploadState | null> {
    const state = await readJson<UploadState>(p.state)
    if (state === null) return null
    return (await exists(p.tomb)) ? null : state
  }

  
  
  
  async function captureNames(): Promise<string[]> {
    try {
      const entries = await fs.readdir(root, { withFileTypes: true })
      return entries.filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => d.name)
    } catch (e) { if (codeOf(e) === 'ENOENT') return []; throw e }
  }

  
  async function allStates(): Promise<Array<[string, UploadState]>> {
    const out: Array<[string, UploadState]> = []
    for (const n of await captureNames()) {
      try {
        const s = await liveState(paths(n))
        if (s !== null) out.push([n, s])
      } catch {   }
    }
    return out
  }

  
  
  
  
  
  
  
  
  
  
  async function openUploadsOf(owner: string, tell: ((captureId: string, error: Error) => void) | undefined): Promise<number> {
    let open = 0
    for (const n of await captureNames()) {
      const p = paths(n)
      let s: UploadState | null
      try { s = await liveState(p) } catch (e) {
        if (await exists(p.tomb).catch(() => false)) continue
        const committed = await exists(p.committed).catch(() => false)
        if (!committed) open++
        callHook(tell, n, new UploadStorageError(committed
          ? `localDiskStorage: the state of ${n} cannot be read and the upload was committed; it does not count against any quota: inspect it, or remove it`
          : `localDiskStorage: the state of ${n} cannot be read; it counts as one open upload of every subject until the sweep removes it or it is removed`, 
        { cause: e }))
        continue
      }
      if (s !== null && s.owner === owner && !s.committed) open++
    }
    return open
  }

  
  
  function callHook(hook: ((captureId: string, error: Error) => void) | undefined, id: string, e: Error): void {
    try {
      const r: unknown = hook?.(id, e)
      if (r !== null && typeof r === 'object' && typeof (r as PromiseLike<unknown>).then === 'function') (r as PromiseLike<unknown>).then(undefined, () => undefined)
    } catch {   }
  }

  async function readLease(p: Paths): Promise<LeaseFile | 'corrupt' | null> {
    let l: unknown
    try { l = await readJson<unknown>(p.lease) } catch (e) { if (e instanceof SyntaxError) return 'corrupt'; throw e }
    if (l === null) return null
    const ok = typeof l === 'object' && typeof (l as LeaseFile).token === 'string' && typeof (l as LeaseFile).expiresAt === 'number'
    return ok ? l as LeaseFile : 'corrupt'
  }

  
  
  
  async function unparsableSince(p: Paths): Promise<number | null> {
    try { await readJson<UploadState>(p.state); return null } catch (e) { if (!(e instanceof SyntaxError)) return null }
    const st = await fs.stat(p.state).catch(() => null)
    return st === null ? null : st.mtimeMs
  }

  
  
  const isMarked = (p: Paths): Promise<boolean> => exists(p.committed).catch(() => true)

  
  
  
  async function leaseLive(p: Paths): Promise<boolean> {
    let l: Awaited<ReturnType<typeof readLease>>
    try { l = await readLease(p) } catch { return true }
    return l !== null && l !== 'corrupt' && l.expiresAt > Date.now()
  }

  const rmEntry = (path: string) => fs.rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })

  
  
  
  async function clearData(p: Paths, now = Date.now()): Promise<void> {
    let names: string[]
    try { names = await fs.readdir(p.dir) } catch (e) { if (codeOf(e) === 'ENOENT') return; throw e }
    if (names.includes('video')) await rmEntry(p.video)
    for (const n of names) {
      if (!['video', 'state.json', 'tombstone.json', 'lease'].includes(n)) await rmEntry(join(p.dir, n))
    }
    if (names.includes('lease')) {
      const l = await readLease(p)
      
      
      if (l === 'corrupt' || (l !== null && l.expiresAt <= Math.min(now, Date.now()))) await rmEntry(p.lease)
    }
    if (names.includes('state.json')) await rmEntry(p.state)
  }

  function leaseHandle(id: string, token: string): UploadLease {
    const p = paths(id)
    return {
      token,
      renew: (ms) => mutex(id, async () => {
        const cur = await readLease(p)
        if (cur === null || cur === 'corrupt' || cur.token !== token) return false
        await replace(p.lease, JSON.stringify({ token, expiresAt: Date.now() + ms }), false)
        return true
      }),
      release: () => mutex(id, async () => {
        const cur = await readLease(p)
        if (cur === null || cur === 'corrupt' || cur.token !== token) return
        await fs.unlink(p.lease).catch(() => undefined)
        await fs.rmdir(p.dir).catch(() => undefined)       
      }),
    }
  }

  return {
    partBytes,

    async get(id) {
      return readEntry(paths(id))
    },

    async create(id, init, maxOpen, opts = {}) {
      const p = paths(id)
      return mutex<UploadCreateResult>(CREATE_LOCK, () => mutex<UploadCreateResult>(id, async () => {
        let cur: UploadState | UploadTombstone | null
        try { cur = await readEntry(p) } catch (e) {
          throw new UploadStorageError(`localDiskStorage: the state of ${id} cannot be read`, { cause: e })
        }
        if (cur !== null) return { ok: false, reason: 'exists', state: cur }
        if (await openUploadsOf(init.owner, opts.onUnreadable) >= maxOpen) return { ok: false, reason: 'quota' }
        await fs.mkdir(p.dir, { recursive: true })
        await syncDir(root)                            
        
        await clearData(p)
        await rmEntry(p.tomb)
        const state: UploadState = {
          owner: init.owner, size: init.size, mimeType: init.mimeType, manifest: init.manifest,
          bytes: 0, committed: false, notified: false, touchedAt: Date.now(),
        }
        await replace(p.state, JSON.stringify(state), true)
        return { ok: true, state }
      }), id)
    },

    async append(id, expectedOffset, data) {
      const p = paths(id)
      return mutex<UploadAppendResult>(id, async () => {
        const s = await liveState(p)
        if (s === null) return { ok: false, bytes: null }
        if (s.committed || s.bytes !== expectedOffset) return { ok: false, bytes: s.bytes }
        
        
        
        const h = await fs.open(p.video, constants.O_WRONLY | constants.O_CREAT)
        try {
          await h.write(data, 0, data.byteLength, expectedOffset)
          await h.datasync()
        } finally { await h.close() }
        
        const now = await liveState(p)
        if (now === null) return { ok: false, bytes: null }
        if (now.committed || now.bytes !== expectedOffset) return { ok: false, bytes: now.bytes }
        const next: UploadState = { ...now, bytes: expectedOffset + data.byteLength, touchedAt: Date.now() }
        await replace(p.state, JSON.stringify(next), true)
        return { ok: true, bytes: next.bytes }
      })
    },

    async commit(id) {
      const p = paths(id)
      return mutex(id, async () => {
        const s = await liveState(p)
        if (s === null || s.committed) return              
        if (s.bytes !== s.size) throw new Error(`localDiskStorage.commit: the upload is incomplete (${s.bytes} of ${s.size} bytes)`)
        
        
        
        
        if (s.bytes > 0) {
          
          
          const h = await fs.open(p.video, 'r+')
          try {
            await h.truncate(s.bytes)
            await h.datasync()
          } finally { await h.close() }
        }
        await replace(p.committed, JSON.stringify({ committedAt: Date.now() }), true)
        await replace(p.state, JSON.stringify({ ...s, committed: true, touchedAt: Date.now() }), true)
      })
    },

    async markNotified(id) {
      const p = paths(id)
      return mutex(id, async () => {
        const s = await liveState(p)
        if (s === null) return
        if (!s.committed) throw new Error('localDiskStorage.markNotified: the upload is not committed')
        await replace(p.state, JSON.stringify({ ...s, notified: true, touchedAt: Date.now() }), true)
      })
    },

    
    
    
    
    async read(id, range) {
      const p = paths(id)
      const s = await liveState(p)
      if (s === null || !s.committed) return null
      if (range !== undefined) {
        if (!(Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end) &&
          range.start >= 0 && range.start <= range.end && range.end <= s.bytes)) {
          throw new RangeError('localDiskStorage.read: the range is outside the file')
        }
      }
      
      if ((range !== undefined && range.start === range.end) || s.bytes === 0) {
        return new ReadableStream<Uint8Array>({ start(c) { c.close() } })
      }
      let h: nodeFs.FileHandle
      try { h = await retrying(() => fs.open(p.video, 'r')) } catch (e) {
        if (codeOf(e) !== 'ENOENT') throw e
        const again = await readEntry(p)
        if (again === null || !('owner' in again)) return null
        throw new UploadStorageError(`localDiskStorage.read: ${id} is committed but its video is missing`, { cause: e })
      }
      if ((await liveState(p)) === null) { await h.close(); return null }    
      const file = h.createReadStream(range ? { start: range.start, end: range.end - 1 } : {})
      return Readable.toWeb(file) as unknown as ReadableStream<Uint8Array>
    },

    async remove(id, tombstoneUntil) {
      const p = paths(id)
      return mutex(id, async () => {
        const present = await fs.readdir(p.dir).then(() => true, (e) => { if (codeOf(e) === 'ENOENT') return false; throw e })
        if (!present && tombstoneUntil === null) return
        await fs.mkdir(p.dir, { recursive: true })
        const removedAt = Date.now()
        
        
        await replace(p.tomb, JSON.stringify({ removedAt, expiresAt: tombstoneUntil ?? removedAt }), true)
        await clearData(p)
        if (tombstoneUntil === null) {
          await rmEntry(p.tomb)
          await fs.rmdir(p.dir).catch(() => undefined)       
        }
      })
    },

    async list(f) {
      const out: string[] = []
      for (const [id, s] of await allStates()) {
        if (f.owner !== undefined && s.owner !== f.owner) continue
        if (f.committed !== undefined && s.committed !== f.committed) continue
        if (f.notified !== undefined && s.notified !== f.notified) continue
        if (f.touchedBefore !== undefined && !(s.touchedAt < f.touchedBefore)) continue
        out.push(id)
      }
      return out
    },

    async lease(id, ms) {
      const p = paths(id)
      return mutex<UploadLease | null>(id, async () => {
        await fs.mkdir(p.dir, { recursive: true })
        const token = randomUUID()
        
        const tmp = `${p.lease}.${token}.tmp`
        await fs.writeFile(tmp, JSON.stringify({ token, expiresAt: Date.now() + ms }))
        try {
          try {
            await fs.link(tmp, p.lease)
            return leaseHandle(id, token)
          } catch (e) {
            if (codeOf(e) !== 'EEXIST') throw e
          }
          const cur = await readLease(p)
          if (cur !== null && cur !== 'corrupt' && cur.expiresAt > Date.now()) return null
          
          await retrying(() => fs.rename(tmp, p.lease))
          const after = await readLease(p)
          return after !== null && after !== 'corrupt' && after.token === token ? leaseHandle(id, token) : null
        } finally {
          await fs.unlink(tmp).catch(() => undefined)
        }
      })
    },

    
    
    async sweep(now = Date.now(), opts: { unreadableOlderThanMs?: number; onCommittedUnreadable?: (captureId: string, error: Error) => void } = {}) {
      const age = opts.unreadableOlderThanMs
      const tell = opts.onCommittedUnreadable
      if (age !== undefined && !(Number.isFinite(age) && age > 0)) {
        throw new TypeError('localDiskStorage.sweep: unreadableOlderThanMs must be a positive, finite number of ms')
      }
      let removed = 0
      
      
      
      const errors: unknown[] = []
      for (const n of await captureNames()) {
        const p = paths(n)
        let gone = false
        try { gone = await mutex(n, async () => {
          let entries: string[]
          try { entries = await fs.readdir(p.dir) } catch (e) { if (codeOf(e) === 'ENOENT') return false; throw e }
          
          
          
          let tomb: Awaited<ReturnType<typeof readTomb>>
          try { tomb = await readTomb(p, now) } catch { return false }
          const expired = tomb === 'gone' || (tomb !== null && tomb.expiresAt <= now)
          if (tomb !== null && !expired) {
            await clearData(p, now)                    
            return false
          }
          if (tomb === null && entries.includes('state.json')) {
            for (const e of entries) if (e.endsWith('.tmp')) await rmEntry(join(p.dir, e))
            
            
            if (age === undefined && tell === undefined) return false
            const since = await unparsableSince(p)
            if (since === null) return false
            
            
            if (await isMarked(p)) {
              
              callHook(tell, n, new UploadStorageError(`localDiskStorage: the state of ${n} cannot be read and the upload was committed; it is kept: inspect it, or remove it`))
              return false
            }
            
            if (age === undefined || !(Math.min(now, Date.now()) - since > age) || await leaseLive(p)) return false
            await clearData(p, now)
            return fs.rmdir(p.dir).then(() => true, () => false)
          }
          
          await clearData(p, now)
          await rmEntry(p.tomb)
          return fs.rmdir(p.dir).then(() => true, () => false)
        }) } catch (e) { errors.push(e) }
        if (gone) removed++
      }
      
      for (const n of await fs.readdir(locksDir).catch(() => [] as string[])) {
        if (!n.endsWith('.tmp')) continue
        const st = await fs.stat(join(locksDir, n)).catch(() => null)
        if (st !== null && now - st.mtimeMs > STALE_LOCK_TMP_MS) await fs.unlink(join(locksDir, n)).catch(() => undefined)
      }
      if (errors.length === 1) throw errors[0]
      if (errors.length > 1) throw new AggregateError(errors, `localDiskStorage.sweep: ${errors.length} errors; every other capture was swept`)
      return removed
    },
  }
}
