/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { StorageFullError } from '../engine2/errors'
import type { ProtocolWarningEvent } from '../engine2/types'
import type { RecordingManifest } from './manifest'
import { browserLocks, uploadsInFlight } from '../upload/lockName'




export const CHUNK_TTL_MS = 72 * 3600 * 1000
const DB = 'neuro-capture-recordings'



const DB_VERSION = 2
const STORE = 'chunks'
const RECORDINGS = 'recordings'



export interface RecordingRow {
  captureId: string
  manifest: RecordingManifest
  mimeType: string
  size: number
  completedAt: number
}

export interface ChunkStore {
  readonly kind: 'indexeddb' | 'memory'
  
  
  ready(): Promise<void>
  put(recordingId: string, index: number, blob: Blob): Promise<void>
  assemble(recordingId: string, type: string): Promise<Blob>
  
  delete(recordingId: string): Promise<void>
  putRecording(row: RecordingRow): Promise<void>
  listRecordings(): Promise<RecordingRow[]>
  
  
  
  
  has(recordingId: string): Promise<boolean>
  
  
  
  sweepExpired(nowMs: number, skip?: ReadonlySet<string>): Promise<number>
}



export class ChunkStoreBlockedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ChunkStoreBlockedError'
    Object.setPrototypeOf(this, ChunkStoreBlockedError.prototype)
  }
}

export function memoryChunkStore(): ChunkStore {
  const m = new Map<string, Map<number, Blob>>()
  return {
    kind: 'memory',
    async ready() {},
    async put(id, i, b) { if (!m.has(id)) m.set(id, new Map()); m.get(id)!.set(i, b) },
    async assemble(id, type) {
      const parts = [...(m.get(id) ?? new Map<number, Blob>()).entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
      return new Blob(parts, { type })
    },
    async delete(id) { m.delete(id) },
    
    async putRecording() {},
    async listRecordings() { return [] },
    async has(id) { return m.has(id) },
    async sweepExpired() { return 0 },   
  }
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error) })



const done = (tx: IDBTransaction): Promise<void> => new Promise((ok, ko) => {
  tx.oncomplete = () => ok()
  tx.onerror = (ev) => ko(tx.error ?? (ev.target as IDBRequest | null)?.error ?? new Error('IndexedDB transaction failed'))
  tx.onabort = () => ko(tx.error ?? new Error('IndexedDB transaction aborted'))
})
const isQuota = (e: unknown) => (e as { name?: string } | null)?.name === 'QuotaExceededError'

export function indexedDbChunkStore(idb: IDBFactory = indexedDB, now: () => number = Date.now): ChunkStore {
  let dbp: Promise<IDBDatabase> | null = null
  const db = () => dbp ??= new Promise<IDBDatabase>((ok, ko) => {
    const r = idb.open(DB, DB_VERSION)
    r.onupgradeneeded = () => {
      const d = r.result
      
      if (!d.objectStoreNames.contains(STORE)) {
        const s = d.createObjectStore(STORE, { keyPath: ['recordingId', 'index'] })
        s.createIndex('byRecording', 'recordingId')
      }
      if (!d.objectStoreNames.contains(RECORDINGS)) d.createObjectStore(RECORDINGS, { keyPath: 'captureId' })
    }
    
    
    let refused = false
    r.onblocked = () => {
      refused = true
      ko(new ChunkStoreBlockedError('another tab holds an older version of the recordings database open, so it cannot be upgraded to version 2'))
    }
    r.onsuccess = () => {
      const d = r.result
      
      
      if (refused) { d.close(); return }
      
      d.onversionchange = () => { d.close(); dbp = null }
      ok(d)
    }
    r.onerror = () => ko(r.error)
  })
  
  const open = () => db().catch((e) => { dbp = null; throw e })
  const all = async (id: string) => {
    const tx = (await open()).transaction(STORE, 'readonly')
    
    return req(tx.objectStore(STORE).index('byRecording').getAll(id)) as Promise<Array<{ index: number; blob: Blob; at: number }>>
  }
  
  const store: ChunkStore = {
    kind: 'indexeddb',
    async ready() { await open() },
    async put(id, i, blob) {
      try {
        const tx = (await open()).transaction(STORE, 'readwrite')
        tx.objectStore(STORE).put({ recordingId: id, index: i, blob, at: now() })
        await done(tx)
      } catch (e) {
        if (isQuota(e)) throw new StorageFullError('the device ran out of space for the recording (IndexedDB quota)')
        throw e
      }
    },
    async assemble(id, type) {
      
      const rows = (await all(id)).sort((a, b) => a.index - b.index)
      return new Blob(rows.map((r) => r.blob), { type })
    },
    async delete(id) {
      
      const tx = (await open()).transaction([STORE, RECORDINGS], 'readwrite')
      const os = tx.objectStore(STORE)
      for (const k of await req(os.index('byRecording').getAllKeys(id))) os.delete(k)
      tx.objectStore(RECORDINGS).delete(id)
      await done(tx)
    },
    async putRecording(row) {
      try {
        const tx = (await open()).transaction(RECORDINGS, 'readwrite')
        tx.objectStore(RECORDINGS).put(row)
        await done(tx)
      } catch (e) {
        if (isQuota(e)) throw new StorageFullError('the device ran out of space for the recording row (IndexedDB quota)')
        throw e
      }
    },
    async listRecordings() {
      const tx = (await open()).transaction(RECORDINGS, 'readonly')
      return await req(tx.objectStore(RECORDINGS).getAll()) as RecordingRow[]
    },
    async has(id) {
      const tx = (await open()).transaction([STORE, RECORDINGS], 'readonly')
      const [row, n] = await Promise.all([
        req(tx.objectStore(RECORDINGS).count(id)),
        req(tx.objectStore(STORE).index('byRecording').count(id)),
      ])
      return row > 0 || n > 0
    },
    async sweepExpired(nowMs, skip = new Set<string>()) {
      const tx = (await open()).transaction([STORE, RECORDINGS], 'readonly')
      const rows = await req(tx.objectStore(STORE).getAll()) as Array<{ recordingId: string; at: number }>
      const recordingIds = await req(tx.objectStore(RECORDINGS).getAllKeys()) as string[]
      const firstAt = new Map<string, number>()
      for (const r of rows) firstAt.set(r.recordingId, Math.min(firstAt.get(r.recordingId) ?? Infinity, r.at))
      const expired = [...firstAt].filter(([id, at]) => nowMs - at > CHUNK_TTL_MS && !skip.has(id)).map(([id]) => id)
      
      
      const orphans = recordingIds.filter((id) => !firstAt.has(id) && !skip.has(id))
      for (const id of [...expired, ...orphans]) await store.delete(id)
      return expired.length + orphans.length
    },
  }
  return store
}











export async function sweepExpiredBounded(store: ChunkStore, o: {
  nowMs: number; timeoutMs: number; onWarning?: (w: ProtocolWarningEvent) => void
  
  locks?: LockManager | null
}): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let outcome: unknown
  try {
    outcome = await Promise.race([
      Promise.resolve()
        .then(() => uploadsInFlight(o.locks === undefined ? browserLocks() : o.locks))
        .then((skip) => store.sweepExpired(o.nowMs, skip))
        .then(() => true),
      new Promise<false>((r) => { timer = setTimeout(() => r(false), o.timeoutMs) }),
    ])
  } catch (e) {
    outcome = e
  } finally {
    clearTimeout(timer)
  }
  if (outcome === true) return true
  try {
    o.onWarning?.({
      code: 'recording.sweep-skipped',
      message: `expired recordings from earlier visits were not swept (${outcome === false ? `no answer in ${o.timeoutMs} ms` : String(outcome)}); ` +
        'they are retried by the next record-mode client, recording, release() or listPendingRecordings()',
    })
  } catch {   }
  return false
}

export function openChunkStore(opts: { idb?: IDBFactory | null; now?: () => number } = {}): { store: ChunkStore; fallbackReason: string | null } {
  const idb = opts.idb === undefined ? (typeof indexedDB === 'undefined' ? null : indexedDB) : opts.idb
  if (!idb) {
    return { store: memoryChunkStore(), fallbackReason: 'IndexedDB is not available (private mode?): the recording is kept in memory and is lost if the tab dies' }
  }
  return { store: indexedDbChunkStore(idb, opts.now), fallbackReason: null }
}








let sharedIdb: { idb: IDBFactory; store: ChunkStore } | null = null
export function sharedChunkStore(): { store: ChunkStore; fallbackReason: string | null } {
  const idb = typeof indexedDB === 'undefined' ? null : indexedDB
  if (idb !== null && sharedIdb?.idb === idb) return { store: sharedIdb.store, fallbackReason: null }
  const opened = openChunkStore({ idb })
  if (idb !== null && opened.store.kind === 'indexeddb') sharedIdb = { idb, store: opened.store }
  return opened
}
