/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type * as fsp from 'node:fs/promises'




































export type LockFs = Pick<typeof fsp, 'link' | 'open' | 'readFile' | 'stat' | 'unlink' | 'utimes' | 'writeFile'>

export interface FileLockOptions {
  fs: LockFs
  staleMs?: number        
  waitMs?: number         
  refreshMs?: number      
  breakStaleMs?: number   
  pollMs?: number
  maxHoldMs?: number      
  now?: () => number      
}

export interface FileLock { withLock<T>(file: string, fn: () => Promise<T>): Promise<T> }



export class FileLockTimeoutError extends Error {
  constructor(readonly lockName: string, readonly waitMs: number) {
    super(`fileLock: ${lockName} stayed locked for more than ${waitMs} ms`)
    this.name = 'FileLockTimeoutError'
  }
}

const RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY'])
const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? '')
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const mono = () => performance.now()

export function createFileLock(opts: FileLockOptions): FileLock {
  const fs = opts.fs
  const staleMs = opts.staleMs ?? 30_000
  const waitMs = opts.waitMs ?? 45_000
  const refreshMs = opts.refreshMs ?? 10_000
  const breakStaleMs = opts.breakStaleMs ?? 5_000
  const pollMs = opts.pollMs ?? 5
  const maxHoldMs = opts.maxHoldMs ?? 600_000
  const now = opts.now ?? (() => Date.now())

  async function statOrNull(file: string) {
    try { return await fs.stat(file, { bigint: true }) } catch (e) { if (codeOf(e) === 'ENOENT') return null; throw e }
  }
  const ageMs = (st: { mtimeMs: bigint }) => now() - Number(st.mtimeMs)

  
  
  async function readToken(file: string): Promise<string | null> {
    const deadline = mono() + 2_000
    for (;;) {
      try { return await fs.readFile(file, 'utf8') } catch (e) {
        if (codeOf(e) === 'ENOENT') return null
        if (RETRYABLE.has(codeOf(e)) && mono() < deadline) { await sleep(10); continue }
        throw e
      }
    }
  }

  async function breakStale(file: string, seen: { ino: bigint; birthtimeNs: bigint }): Promise<void> {
    const brk = `${file}.break`
    let h: fsp.FileHandle
    try {
      h = await fs.open(brk, 'wx')
    } catch (e) {
      if (codeOf(e) !== 'EEXIST' && !RETRYABLE.has(codeOf(e))) throw e
      const b = await statOrNull(brk)
      if (b !== null && ageMs(b) > breakStaleMs) await fs.unlink(brk).catch(() => undefined)
      await sleep(pollMs)
      return
    }
    try {
      await h.close()
      const cur = await statOrNull(file)
      if (cur !== null && ageMs(cur) > staleMs && cur.ino === seen.ino && cur.birthtimeNs === seen.birthtimeNs) {
        await fs.unlink(file).catch((e) => { if (codeOf(e) !== 'ENOENT') throw e })
      }
    } finally {
      await fs.unlink(brk).catch(() => undefined)
    }
  }

  async function acquire(file: string): Promise<string> {
    const token = randomUUID()
    const tmp = `${file}.${token}.tmp`
    await fs.writeFile(tmp, token)
    let touchedAt = mono()
    try {
      const deadline = mono() + waitMs
      for (;;) {
        
        
        if (mono() - touchedAt > staleMs / 3) { const t = new Date(now()); await fs.utimes(tmp, t, t); touchedAt = mono() }
        try { await fs.link(tmp, file); return token } catch (e) {
          if (codeOf(e) !== 'EEXIST' && !RETRYABLE.has(codeOf(e))) throw e
        }
        if (mono() > deadline) throw new FileLockTimeoutError(basename(file), waitMs)
        const st = await statOrNull(file)
        if (st !== null && ageMs(st) > staleMs) { await breakStale(file, st); continue }
        await sleep(pollMs)
      }
    } finally {
      await fs.unlink(tmp).catch(() => undefined)
    }
  }

  return {
    async withLock(file, fn) {
      const token = await acquire(file)
      const takenAt = mono()
      let refreshing: Promise<void> = Promise.resolve()
      const timer = setInterval(() => {
        if (mono() - takenAt > maxHoldMs) { clearInterval(timer); return }      
        refreshing = (async () => {
          if (await readToken(file).catch(() => null) !== token) return
          const t = new Date(now())
          await fs.utimes(file, t, t)
        })().catch(() => undefined)
      }, refreshMs)
      timer.unref?.()
      try {
        return await fn()
      } finally {
        clearInterval(timer)
        await refreshing
        if (await readToken(file).catch(() => null) === token) {
          await fs.unlink(file).catch(() => undefined)
        }
      }
    },
  }
}
