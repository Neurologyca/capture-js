/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import * as nodeFs from 'node:fs/promises'
import { join } from 'node:path'
import type { StartupReportRecord, StartupReportStorage } from './storage'






export interface LocalDiskStartupReportsOptions {
  /** The directory the files live in; created on the first append. */
  dir: string
  /** A file is rotated before a record would take it past this size. Default 10 MiB. */
  maxFileBytes?: number
}


export type StartupDiskFs = Pick<typeof nodeFs, 'appendFile' | 'mkdir' | 'open' | 'readFile' | 'readdir' | 'stat' | 'unlink'>
export interface StartupDiskSeam { fs?: StartupDiskFs }

const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024
const NAME_RE = /^startup-(\d{4}-\d{2}-\d{2})(?:\.([1-9]\d*))?\.jsonl$/

interface Entry { name: string; day: string; n: number }

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const nameOf = (day: string, n: number) => (n === 0 ? `startup-${day}.jsonl` : `startup-${day}.${n}.jsonl`)
const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? '')
const byOrder = (a: Entry, b: Entry) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.n - b.n)

export function localDiskStartupReports(opts: LocalDiskStartupReportsOptions): StartupReportStorage {
  return createLocalDiskStartupReports(opts, {})
}

export function createLocalDiskStartupReports(opts: LocalDiskStartupReportsOptions, seam: StartupDiskSeam): StartupReportStorage {
  if (typeof opts?.dir !== 'string' || opts.dir === '') throw new TypeError('localDiskStartupReports: dir is required')
  const maxFileBytes = opts.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes <= 0) {
    throw new TypeError('localDiskStartupReports: maxFileBytes must be a positive integer')
  }
  const fs: StartupDiskFs = seam.fs ?? nodeFs
  const dir = opts.dir

  async function list(): Promise<Entry[]> {
    let names: string[]
    try { names = await fs.readdir(dir) } catch (e) {
      if (codeOf(e) === 'ENOENT') return []
      throw e
    }
    const out: Entry[] = []
    for (const name of names) {
      const m = NAME_RE.exec(name)
      if (m) out.push({ name, day: m[1], n: m[2] === undefined ? 0 : Number(m[2]) })
    }
    return out.sort(byOrder)
  }

  const sizeOf = async (name: string): Promise<number> => {
    try { return (await fs.stat(join(dir, name))).size } catch (e) {
      if (codeOf(e) === 'ENOENT') return 0
      throw e
    }
  }

  async function endsWithNewline(path: string, size: number): Promise<boolean> {
    let h: nodeFs.FileHandle | undefined
    try {
      h = await fs.open(path, 'r')
      const b = Buffer.alloc(1)
      await h.read(b, 0, 1, size - 1)
      return b[0] === 0x0a
    } catch (e) {
      if (codeOf(e) === 'ENOENT') return true
      throw e
    } finally { await h?.close() }
  }

  async function doAppend(record: StartupReportRecord): Promise<void> {
    const line = JSON.stringify(record) + '\n'
    const lineBytes = Buffer.byteLength(line, 'utf8')
    const day = dayOf(record.receivedAt)
    await fs.mkdir(dir, { recursive: true })
    const same = (await list()).filter((e) => e.day === day)
    let n = same.length > 0 ? same[same.length - 1].n : 0
    const size = same.length > 0 ? await sizeOf(nameOf(day, n)) : 0
    
    if (size > 0 && size + lineBytes > maxFileBytes) n += 1
    const target = join(dir, nameOf(day, n))
    
    
    const torn = size > 0 && n === (same[same.length - 1]?.n ?? 0) && !(await endsWithNewline(target, size))
    await fs.appendFile(target, torn ? '\n' + line : line, 'utf8')
  }

  
  
  let chain: Promise<unknown> = Promise.resolve()
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job)
    chain = run.catch(() => undefined)
    return run
  }
  const append: StartupReportStorage['append'] = (record) => enqueue(() => doAppend(record))

  const read: StartupReportStorage['read'] = async ({ since, until } = {}) => {
    const lo = since === undefined ? undefined : dayOf(since)
    const hi = until === undefined ? undefined : dayOf(until)
    const out: StartupReportRecord[] = []
    for (const e of await list()) {
      if ((lo !== undefined && e.day < lo) || (hi !== undefined && e.day > hi)) continue
      let text: string
      try { text = await fs.readFile(join(dir, e.name), 'utf8') } catch (err) {
        if (codeOf(err) === 'ENOENT') continue
        throw err
      }
      for (const raw of text.split('\n')) {
        if (raw === '') continue
        let rec: StartupReportRecord
        try { rec = JSON.parse(raw) as StartupReportRecord } catch { continue } 
        if (typeof rec?.receivedAt !== 'number') continue
        if ((since !== undefined && rec.receivedAt < since) || (until !== undefined && rec.receivedAt > until)) continue
        out.push(rec)
      }
    }
    return out
  }

  const doSweep = async (now: number, { retentionMs, maxBytes }: { retentionMs: number; maxBytes: number }): Promise<number> => {
    const cutoff = dayOf(now - retentionMs)
    let removed = 0
    const drop = async (name: string) => {
      try { await fs.unlink(join(dir, name)); removed += 1 } catch (e) { if (codeOf(e) !== 'ENOENT') throw e }
    }
    
    
    let kept: Entry[] = []
    for (const e of await list()) {
      if (e.day < cutoff) await drop(e.name)
      else kept.push(e)
    }
    
    
    
    
    const sizes = new Map<string, number>()
    let total = 0
    for (const e of kept) { const s = await sizeOf(e.name); sizes.set(e.name, s); total += s }
    kept = kept.sort(byOrder)
    const last = kept.length > 0 && kept[kept.length - 1].day === dayOf(now) ? kept.length - 1 : kept.length
    for (let i = 0; i < last && total > maxBytes; i++) {
      total -= sizes.get(kept[i].name) ?? 0
      await drop(kept[i].name)
    }
    return removed
  }

  const sweep: StartupReportStorage['sweep'] = (now, limits) => enqueue(() => doSweep(now, limits))

  
  const bytes: StartupReportStorage['bytes'] = () => enqueue(async () => {
    let total = 0
    for (const e of await list()) total += await sizeOf(e.name)
    return total
  })

  return { append, read, sweep, bytes }
}

