/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





import type { RecordingResult } from '../recording/recordingSession'
import type { ProtocolWarningEvent } from '../engine2/types'
import { UploadRecordingError, type UploadRecordingErrorCode } from './errors'
import { browserLocks, uploadLockName } from './lockName'
import { parseRetryAfter } from '../retryAfter'
import { trimTrailingSlashes } from '../trailingSlashes'
export { parseRetryAfter }

export interface UploadRecordingOptions {
  
  url: string
  
  headers?: () => Record<string, string> | Promise<Record<string, string>>
  credentials?: RequestCredentials            
  
  
  retries?: number
  onProgress?: (p: { sent: number; total: number }) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  signal?: AbortSignal
  /** @internal */ _fetch?: typeof fetch
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _locks?: LockManager | null
  /** @internal */ _timeouts?: UploadTimeouts
}



interface UploadTimeouts { requestMs?: number; completeMs?: number; partMs?: number }

export interface UploadRecordingResult {
  captureId: string
  size: number
  
  released: boolean
}





export interface AbandonUploadOptions {
  url: string
  headers?: UploadRecordingOptions['headers']
  credentials?: RequestCredentials
  signal?: AbortSignal
  /** @internal */ _fetch?: typeof fetch
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _timeouts?: UploadTimeouts
}

const DEFAULT_RETRIES = 6


const MAX_RESYNCS = 8


const MAX_RESTARTS = 2
const BACKOFF_BASE_MS = 1000
const BACKOFF_MAX_MS = 30_000





export const UPLOAD_REQUEST_TIMEOUT_MS = 60_000

export const UPLOAD_COMPLETE_TIMEOUT_MS = 120_000


export const UPLOAD_PART_MIN_BYTES_PER_SECOND = 16 * 1024
export const partTimeoutMs = (partBytes: number): number =>
  UPLOAD_REQUEST_TIMEOUT_MS + Math.ceil((partBytes * 1000) / UPLOAD_PART_MIN_BYTES_PER_SECOND)

interface ServerState { bytes: number; size: number; committed: boolean; notified: boolean; partBytes: number; maxBytes: number }
interface Answer { status: number; code: string | null; body: unknown; retryAfterMs: number | null }
const GONE = Symbol('gone')
const RESTART = Symbol('restart')

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)


interface Ctx {
  base: string
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
  retries: number
  credentials: RequestCredentials
  headers?: UploadRecordingOptions['headers']
  signal?: AbortSignal
  requestMs: number
  completeMs: number
  partMs: (partBytes: number) => number
}



function validBase(url: string): boolean {
  if (/[?#]/.test(url)) return false
  try {
    const u = new URL(url, 'http://base.invalid')
    return u.username === '' && u.password === ''
  } catch {
    return false
  }
}

function context(where: string, opts: AbandonUploadOptions & { retries?: number }): Ctx {
  if (typeof opts?.url !== 'string' || opts.url === '') throw new TypeError(`${where}: url (the receiver's base, e.g. '/uploads') is required`)
  if (!validBase(opts.url)) {
    throw new TypeError(`${where}: url must be the receiver's base (e.g. '/uploads' or 'https://host/uploads'), without credentials, query or fragment`)
  }
  const retries = opts.retries ?? DEFAULT_RETRIES
  if (!Number.isSafeInteger(retries) || retries < 0) throw new TypeError(`${where}: retries must be a whole number ≥ 0`)
  return {
    base: trimTrailingSlashes(opts.url),
    fetch: opts._fetch ?? ((input, init) => fetch(input, init)),
    sleep: opts._sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    retries, credentials: opts.credentials ?? 'same-origin', headers: opts.headers, signal: opts.signal,
    requestMs: opts._timeouts?.requestMs ?? UPLOAD_REQUEST_TIMEOUT_MS,
    completeMs: opts._timeouts?.completeMs ?? UPLOAD_COMPLETE_TIMEOUT_MS,
    partMs: (partBytes) => opts._timeouts?.partMs ?? partTimeoutMs(partBytes),
  }
}

const aborted = () => new UploadRecordingError('E_UPLOAD_ABORTED', 'the upload was aborted (signal)')

async function waitOrAbort(c: Ctx, ms: number): Promise<void> {
  if (c.signal?.aborted) throw aborted()
  if (!c.signal) { await c.sleep(ms); return }
  const s = c.signal
  let onAbort!: () => void
  const stop = new Promise<never>((_, ko) => { onAbort = () => ko(aborted()); s.addEventListener('abort', onAbort, { once: true }) })
  try { await Promise.race([c.sleep(ms), stop]) } finally { s.removeEventListener('abort', onAbort) }
}

const backoff = (attempt: number) => Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_MAX_MS)







const transient = (a: Answer, part: boolean) =>
  a.status >= 500 || a.status === 408 || (a.status === 429 && a.code !== 'E_TOO_MANY_OPEN') ||
  (part && a.status === 409 && a.code === 'E_UPLOAD_CONFLICT')





async function send(
  c: Ctx, method: string, url: string, timeoutMs: number,
  body?: { json?: unknown; bytes?: ArrayBuffer; complete?: true; part?: true },
): Promise<Answer> {
  for (let attempt = 0; ; attempt++) {
    if (c.signal?.aborted) throw aborted()
    
    
    
    let extra: Record<string, string> = {}
    if (c.headers) {
      try { extra = await c.headers() } catch (e) {
        throw new UploadRecordingError('E_UPLOAD_AUTH', `${method} ${url}: headers() threw (see cause); nothing was sent`, { cause: e })
      }
    }
    const headers: Record<string, string> = { ...extra }
    let payload: BodyInit | undefined
    if (body?.json !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body.json) }
    if (body?.bytes !== undefined) { headers['Content-Type'] = 'application/octet-stream'; payload = body.bytes }
    
    if (body?.complete) headers['X-Neuro-Upload'] = '1'

    
    
    const ctl = new AbortController()
    let timedOut = false
    const onParent = () => ctl.abort()
    c.signal?.addEventListener('abort', onParent, { once: true })
    const timer = setTimeout(() => { timedOut = true; ctl.abort() }, timeoutMs)
    const cut = new Promise<never>((_, ko) => {
      ctl.signal.addEventListener('abort', () => ko(new Error(timedOut ? `no answer within ${timeoutMs} ms` : 'aborted')), { once: true })
    })
    cut.catch(() => undefined)
    let outcome: { ok: true; res: Response; text: string } | { ok: false; error: unknown; status: number | null }
    let res: Response | null = null
    try {
      res = await Promise.race([c.fetch(url, { method, headers, body: payload, credentials: c.credentials, signal: ctl.signal }), cut])
      
      
      outcome = { ok: true, res, text: await Promise.race([res.text(), cut]) }
    } catch (e) {
      outcome = { ok: false, error: e, status: res?.status ?? null }
    } finally {
      clearTimeout(timer)
      c.signal?.removeEventListener('abort', onParent)
    }
    if (!outcome.ok) {
      if (c.signal?.aborted) throw aborted()
      const e = outcome.error
      if (attempt >= c.retries) {
        const what = timedOut ? `no answer within ${timeoutMs} ms` : e instanceof Error ? e.message : String(e)
        throw new UploadRecordingError('E_UPLOAD_NETWORK',
          `${method} ${url}: the network failed ${attempt + 1} times (${outcome.status === null ? what : `the answer (${outcome.status}) broke while it was read: ${what}`})`,
          { status: outcome.status, cause: e })
      }
      await waitOrAbort(c, backoff(attempt))
      continue
    }
    const text = outcome.text
    let parsed: unknown = null
    try { parsed = text === '' ? null : JSON.parse(text) } catch { parsed = null }
    const code = isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.code === 'string' ? parsed.error.code : null
    const a: Answer = { status: outcome.res.status, code, body: parsed, retryAfterMs: parseRetryAfter(outcome.res.headers.get('retry-after')) }
    if (!transient(a, body?.part === true)) return a
    if (attempt >= c.retries) {
      const notNotified = a.code === 'E_NOTIFY_FAILED'
      throw new UploadRecordingError(notNotified ? 'E_UPLOAD_NOT_NOTIFIED' : 'E_UPLOAD_NETWORK',
        notNotified
          ? `the receiver stored the recording but could not notify it after ${attempt + 1} attempts: the local copy is kept; call again later`
          : a.status === 409
            ? `${method} ${url}: another part of this upload was still being received after ${attempt + 1} attempts (409 E_UPLOAD_CONFLICT); call again later`
            : `${method} ${url} answered ${a.status}${a.code ? ` ${a.code}` : ''} ${attempt + 1} times`,
        { status: a.status, retryAfterMs: a.retryAfterMs })
    }
    await waitOrAbort(c, a.retryAfterMs ?? backoff(attempt))
  }
}


function refused(a: Answer, what: string): UploadRecordingError {
  const why = `${what}: the receiver answered ${a.status}${a.code ? ` ${a.code}` : ''}`
  const o = { status: a.status, retryAfterMs: a.retryAfterMs }
  let code: UploadRecordingErrorCode
  if (a.status === 401) code = 'E_UPLOAD_AUTH'
  else if (a.status === 409) code = 'E_UPLOAD_CONFLICT'
  else if (a.status === 413 && a.code === 'E_TOO_LARGE') code = 'E_UPLOAD_TOO_LARGE'
  else if (a.status === 413 && a.code === 'E_PART_TOO_LARGE') code = 'E_UPLOAD_PROTOCOL'
  else if ([400, 403, 413, 415, 429].includes(a.status)) code = 'E_UPLOAD_REJECTED'
  else code = 'E_UPLOAD_PROTOCOL'
  return new UploadRecordingError(code, why, o)
}

const protocol = (message: string, status: number | null = null) => new UploadRecordingError('E_UPLOAD_PROTOCOL', message, { status })


function stateOf(body: unknown, size: number, what: string): ServerState {
  const ok = isRecord(body)
    && Number.isSafeInteger(body.bytes) && Number.isSafeInteger(body.size) && Number.isSafeInteger(body.partBytes)
    && typeof body.committed === 'boolean' && typeof body.notified === 'boolean'
  if (!ok) throw protocol(`${what}: the receiver's state is not { bytes, size, committed, notified, partBytes, maxBytes }`)
  const s = body as unknown as ServerState
  if (s.size !== size) {
    throw new UploadRecordingError('E_UPLOAD_CONFLICT', `${what}: the receiver holds this captureId with size ${s.size}, and this recording has ${size} bytes`)
  }
  if (s.bytes < 0 || s.bytes > size) throw protocol(`${what}: the receiver says it holds ${s.bytes} bytes of ${size}`)
  if (s.partBytes <= 0) throw protocol(`${what}: partBytes ${s.partBytes} is not a positive size`)
  return s
}




async function readPart(blob: Blob, start: number, end: number): Promise<ArrayBuffer> {
  try {
    return await blob.slice(start, end).arrayBuffer()
  } catch (e) {
    throw new UploadRecordingError('E_UPLOAD_LOCAL_UNREADABLE',
      `the local copy of the recording cannot be read (${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}): ` +
      'it was evicted or deleted on this device. The recording is lost here; abandonUpload() frees its slot at the receiver.',
      { cause: e })
  }
}

function warn(onWarning: UploadRecordingOptions['onWarning'], w: ProtocolWarningEvent): void {
  try { onWarning?.(w) } catch {   }
}

export async function uploadRecording(rec: RecordingResult, opts: UploadRecordingOptions): Promise<UploadRecordingResult> {
  const c = context('uploadRecording', opts)
  if (!rec || typeof rec.blob?.slice !== 'function' || !Number.isSafeInteger(rec.blob.size) || !isRecord(rec.manifest) || typeof rec.release !== 'function') {
    throw new TypeError('uploadRecording: rec must be a RecordingResult ({ blob, manifest, storage, release })')
  }
  
  
  const rm = rec.manifest as { captureId?: unknown; recorder?: { mimeType?: unknown } }
  if (typeof rm.captureId !== 'string' || rm.captureId === '' || !isRecord(rm.recorder) || typeof rm.recorder.mimeType !== 'string') {
    throw new TypeError('uploadRecording: rec.manifest must carry captureId and recorder.mimeType (a RecordingManifest)')
  }
  const captureId = rec.manifest.captureId
  const size = rec.blob.size
  
  
  if (size === 0) throw new TypeError('uploadRecording: rec.blob is empty (0 bytes): there is nothing to upload')
  if (rec.storage === 'memory') {
    warn(opts.onWarning, {
      code: 'upload.not-persistent',
      message: 'this recording lives only in memory: if the tab closes before the upload ends, it is lost and cannot be resumed',
    })
  }
  const locks = opts._locks === undefined ? browserLocks() : opts._locks
  const run = () => upload(rec, c, captureId, size, opts)
  if (!locks) return run()
  
  
  
  try {
    return await locks.request(uploadLockName(captureId), c.signal ? { signal: c.signal } : {}, run)
  } catch (e) {
    if (c.signal?.aborted && !(e instanceof UploadRecordingError)) throw aborted()
    throw e
  }
}

async function upload(rec: RecordingResult, c: Ctx, captureId: string, size: number, opts: UploadRecordingOptions): Promise<UploadRecordingResult> {
  const at = `${c.base}/${encodeURIComponent(captureId)}`
  const progress = (sent: number) => { try { opts.onProgress?.({ sent, total: size }) } catch {   } }

  
  
  const begin = async (): Promise<ServerState | typeof GONE> => {
    const g = await send(c, 'GET', at, c.requestMs)
    if (g.status === 410) return GONE
    if (g.status === 200) return stateOf(g.body, size, `GET ${at}`)
    if (g.status !== 404) throw refused(g, `GET ${at}`)
    const s = await send(c, 'POST', at, c.requestMs, { json: { size, mimeType: rec.manifest.recorder.mimeType, manifest: rec.manifest } })
    if (s.status === 410) return GONE
    if (s.status === 200 || s.status === 201) return stateOf(s.body, size, `POST ${at}`)
    throw refused(s, `POST ${at}`)
  }

  
  const parts = async (from: ServerState): Promise<ServerState | typeof GONE | typeof RESTART> => {
    let st = from
    let bytes = from.bytes
    let resyncs = 0
    
    
    
    
    let sent = 0
    while (bytes < size) {
      const end = Math.min(bytes + st.partBytes, size)
      const url = `${at}/parts?offset=${bytes}`
      const cap = 2 * Math.ceil(size / st.partBytes) + MAX_RESYNCS
      if (++sent > cap) {
        throw protocol(`POST ${url}: more than ${cap} part requests for ${size} bytes in parts of ${st.partBytes}; the receiver goes back and forth`)
      }
      const data = await readPart(rec.blob, bytes, end)
      const a = await send(c, 'POST', url, c.partMs(st.partBytes), { bytes: data, part: true })
      if (a.status === 200) {
        const next = stateOf(a.body, size, `POST ${url}`)
        if (next.bytes <= bytes) {
          if (++resyncs > MAX_RESYNCS) throw protocol(`POST ${url}: ${resyncs} answers in a row without progress`, 200)
        } else {
          resyncs = 0
        }
        st = next
        bytes = next.bytes
        progress(bytes)
        if (next.committed) return next
        continue
      }
      if (a.status === 409 && a.code === 'E_OFFSET_MISMATCH') {
        
        const b = isRecord(a.body) ? a.body.bytes : undefined
        if (!Number.isSafeInteger(b) || (b as number) < 0 || (b as number) > size) {
          throw protocol(`POST ${url}: E_OFFSET_MISMATCH with bytes ${String(b)} outside 0..${size}`, 409)
        }
        if (++resyncs > MAX_RESYNCS) throw protocol(`POST ${url}: more than ${MAX_RESYNCS} resyncs in a row without progress`, 409)
        bytes = b as number
        progress(bytes)
        continue
      }
      if (a.status === 409 && a.code === 'E_ALREADY_COMPLETE') return { ...st, bytes: size, committed: true }
      if (a.status === 404) return RESTART
      if (a.status === 410) return GONE
      throw refused(a, `POST ${url}`)
    }
    return { ...st, bytes }
  }

  
  const complete = async (): Promise<ServerState | typeof GONE | typeof RESTART> => {
    const url = `${at}/complete`
    const a = await send(c, 'POST', url, c.completeMs, { json: {}, complete: true })
    if (a.status === 200) {
      const s = stateOf(a.body, size, `POST ${url}`)
      if (!s.committed || !s.notified) throw protocol(`POST ${url}: 200 without committed and notified`, 200)
      return s
    }
    if (a.status === 404) return RESTART
    if (a.status === 410) return GONE
    throw refused(a, `POST ${url}`)
  }

  
  let restarts = 0
  const again = async () => {
    if (++restarts > MAX_RESTARTS) throw protocol(`the receiver lost this upload ${restarts} times during one call (404 on parts or complete)`, 404)
    return begin()
  }
  let state = await begin()
  while (state !== GONE && !(state.committed && state.notified)) {
    progress(state.bytes)
    const next = state.committed || state.bytes === size ? await complete() : await parts(state)
    state = next === RESTART ? await again() : next
  }
  
  let released = true
  try {
    await rec.release()
  } catch (e) {
    released = false
    warn(opts.onWarning, {
      code: 'upload.release-failed',
      message: `the recording was uploaded, but its local copy could not be deleted (${e instanceof Error ? e.message : String(e)}); ` +
        'the 72 h sweep removes it, and listPendingRecordings() may list it until then. A new upload of it ends at once without ' +
        'sending anything (the receiver says it is committed and notified, or answers 410 once the backend removed it)',
    })
  }
  progress(size)
  return { captureId, size, released }
}



export async function abandonUpload(captureId: string, opts: AbandonUploadOptions): Promise<void> {
  const c = context('abandonUpload', opts)
  const url = `${c.base}/${encodeURIComponent(captureId)}`
  const a = await send(c, 'DELETE', url, c.requestMs)
  if (a.status === 204 || a.status === 404 || a.status === 410) return
  throw refused(a, `DELETE ${url}`)
}
