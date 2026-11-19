/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




import {
  assertCors, assertOnError, emptyResponse, errorResponse, guarded, readCapped, reportError,
  type HandlerErrorHook,
} from '../httpCommon'
import { slidingWindow } from './rateLimit'
import type { StartupReportRecord, StartupReportStorage } from './storage'
import { validateStartupReport } from './validate'

const DEFAULT_BODY_MAX = 65_536
const DEFAULT_MAX_PER_MINUTE = 600
const DEFAULT_MAX_PER_CLIENT_PER_MINUTE = 60
const DEFAULT_RETENTION_MS = 14 * 86_400_000
const DEFAULT_MAX_BYTES = 104_857_600
const SWEEP_EVERY_MS = 3_600_000


const ROOM_SHARE = 0.9

export interface CreateStartupReportReceiverOptions {
  /** Where the validated reports are kept. */
  storage: StartupReportStorage
  /** The exact origins (`scheme://host[:port]`) that may send reports. Required, non-empty; a request with another or no `Origin` gets 403. */
  allowedOrigins: string[]
  /** Optional extra gate, for example the integrator's session cookie. Anything but `true` answers 403. */
  authorize?: (req: Request) => boolean | Promise<boolean>
  /** Optional per-client key (never stored) to limit reports per client. `null` skips the per-client limit. */
  clientKey?: (req: Request) => string | null
  /** Largest body accepted, in bytes. Default 65 536. */
  maxBodyBytes?: number
  /** Reports accepted per minute, all clients together. Default 600. */
  maxPerMinute?: number
  /** Reports accepted per minute from one `clientKey`. Default 60. */
  maxPerClientPerMinute?: number
  /** How long a report is kept, in ms. Default 14 days. */
  retentionMs?: number
  /** Most bytes the storage keeps, enforced on every write: a report that does not fit is refused with 507 while a sweep makes room. Default 100 MiB. */
  maxBytes?: number
  /** Clock, in epoch ms. Default `Date.now`. */
  now?: () => number
  /** Where an error that became a 5xx goes. */
  onError?: HandlerErrorHook
}

export interface StartupReportReceiver {
  handler: (req: Request) => Promise<Response>
  /** The reports in a time range, one per `startupId` (the highest `seq`); `raw: true` returns every record. */
  read(range?: { since?: number; until?: number; raw?: boolean }): Promise<StartupReportRecord[]>
  /** Runs the retention sweep now (for a cron). Returns how many stored items it removed (the disk adapter counts files). */
  sweep(now?: number): Promise<number>
}

function positive(v: unknown, name: string, integer = false): void {
  if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || (integer && !Number.isInteger(v)))) {
    throw new TypeError(`createStartupReportReceiver: ${name} must be a positive ${integer ? 'integer' : 'number'}`)
  }
}

export function createStartupReportReceiver(opts: CreateStartupReportReceiverOptions): StartupReportReceiver {
  const who = 'createStartupReportReceiver'
  const storage = opts?.storage
  if (storage === undefined || storage === null || typeof storage.append !== 'function'
    || typeof storage.read !== 'function' || typeof storage.sweep !== 'function' || typeof storage.bytes !== 'function') {
    throw new TypeError(`${who}: storage is required (append, read, sweep and bytes)`)
  }
  if (!Array.isArray(opts.allowedOrigins) || opts.allowedOrigins.length === 0) {
    throw new TypeError(`${who}: allowedOrigins must be a non-empty array of origins`)
  }
  assertCors({ origins: opts.allowedOrigins }, who)
  assertOnError(opts.onError, who)
  for (const n of ['maxBodyBytes', 'maxPerMinute', 'maxPerClientPerMinute', 'retentionMs', 'maxBytes'] as const) {
    positive(opts[n], n, n === 'maxPerMinute' || n === 'maxPerClientPerMinute')
  }
  for (const n of ['authorize', 'clientKey', 'now'] as const) {
    if (opts[n] !== undefined && typeof opts[n] !== 'function') throw new TypeError(`${who}: ${n} must be a function`)
  }

  const origins = new Set(opts.allowedOrigins)
  const maxBody = opts.maxBodyBytes ?? DEFAULT_BODY_MAX
  const retentionMs = opts.retentionMs ?? DEFAULT_RETENTION_MS
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES
  const now = opts.now ?? Date.now
  const global = slidingWindow(opts.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE)
  const perClient = slidingWindow(opts.maxPerClientPerMinute ?? DEFAULT_MAX_PER_CLIENT_PER_MINUTE)
  const report = (e: unknown, route?: string) => reportError(opts.onError, e, { piece: 'startup-report', route })

  let lastSweep = Number.NEGATIVE_INFINITY

  
  
  
  
  let stored: number | null = null
  let syncing: Promise<void> | null = null
  let reservedWhileSyncing = 0
  
  let syncGen = 0
  const resync = (): Promise<void> => {
    syncing ??= (async () => {
      syncGen += 1
      reservedWhileSyncing = 0
      try {
        const b = await storage.bytes()
        if (!Number.isFinite(b) || b < 0) throw new TypeError('storage.bytes() must return a non-negative number')
        stored = b + reservedWhileSyncing
      } finally { syncing = null }
    })()
    return syncing
  }
  
  const reserve = (n: number): number | null => {
    stored = (stored ?? 0) + n
    if (!syncing) return null
    reservedWhileSyncing += n
    return syncGen
  }

  
  
  let sweeping: Promise<void> | null = null
  const startSweep = (at: number, target: number): void => {
    if (sweeping) return
    lastSweep = at
    sweeping = (async () => {
      try { await storage.sweep(at, { retentionMs, maxBytes: target }) } catch (e) { report(e, 'sweep') }
      try { await resync() } catch (e) { report(e, 'sweep') }
    })().finally(() => { sweeping = null })
  }
  const sweepNow = async (at: number): Promise<number> => {
    const removed = await storage.sweep(at, { retentionMs, maxBytes })
    try { await resync() } catch (e) { report(e, 'sweep') }
    return removed
  }
  const encoder = new TextEncoder()

  const inner = async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'POST only', { headers: { allow: 'POST' } })
    const origin = req.headers.get('origin')
    if (origin === null || !origins.has(origin)) return errorResponse(403, 'E_FORBIDDEN', 'origin not allowed')
    if (opts.authorize !== undefined && (await opts.authorize(req)) !== true) {
      return errorResponse(403, 'E_FORBIDDEN', 'not authorized')
    }
    const t = now()
    
    const key = opts.clientKey?.(req) ?? null
    if (key !== null && !perClient.check(key, t)) {
      return errorResponse(429, 'E_RATE_LIMITED', 'too many reports from this client', { headers: { 'retry-after': '60' } })
    }
    if (!global.check('*', t)) return errorResponse(429, 'E_RATE_LIMITED', 'too many reports', { headers: { 'retry-after': '60' } })
    global.record('*', t)
    if (key !== null) perClient.record(key, t)
    const body = await readCapped(req, maxBody)
    if (!body.ok) {
      return body.reason === 'too-large'
        ? errorResponse(413, 'E_BODY_TOO_LARGE', `the report is larger than ${maxBody} bytes`)
        : errorResponse(400, 'E_BAD_REQUEST', 'the body could not be read')
    }
    let parsed: unknown
    try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes)) } catch {
      return errorResponse(400, 'E_BAD_REQUEST', 'the body is not valid JSON')
    }
    const verdict = validateStartupReport(parsed)
    if (!verdict.ok) return errorResponse(400, 'E_BAD_REQUEST', verdict.why)

    const record: StartupReportRecord = verdict.unvalidated
      ? { receivedAt: t, unvalidated: true, report: verdict.report }
      : { receivedAt: t, report: verdict.report }
    
    const cost = encoder.encode(JSON.stringify(record)).length + 1
    if (stored === null) await resync()
    const full = (stored as number) + cost > maxBytes
    
    
    
    if (full && cost <= maxBytes) startSweep(t, Math.min(Math.floor(maxBytes * ROOM_SHARE), maxBytes - cost))
    else if (t - lastSweep >= SWEEP_EVERY_MS) startSweep(t, maxBytes)
    if (full) {
      return errorResponse(507, 'E_STORAGE_FULL', 'the report storage is full; retry later', { headers: { 'retry-after': '60' } })
    }
    const addedTo = reserve(cost)
    try { await storage.append(record) } catch (e) {
      stored = (stored as number) - cost
      
      if (syncing && addedTo === syncGen) reservedWhileSyncing -= cost
      throw e
    }
    return emptyResponse(204)
  }

  const seqOf = (x: StartupReportRecord): number => (typeof x.report.seq === 'number' ? x.report.seq : -1)

  return {
    handler: guarded(inner, (e) => report(e)),
    async read(range = {}) {
      const all = await storage.read({ since: range.since, until: range.until })
      if (range.raw === true) return all
      const best = new Map<string, StartupReportRecord>()
      for (const r of all) {
        const id = String(r.report.startupId)
        const cur = best.get(id)
        if (cur === undefined || seqOf(r) > seqOf(cur) || (seqOf(r) === seqOf(cur) && r.receivedAt >= cur.receivedAt)) best.set(id, r)
      }
      return [...best.values()].sort((a, b) => a.receivedAt - b.receivedAt)
    },
    sweep: (at) => sweepNow(at ?? now()),
  }
}
