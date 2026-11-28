/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertServerEnvironment } from '../guard'
import { assertEngineBaseUrl, assertServiceUrl, parseRetryAfterMs, safeBody } from '../http'
import { isRecord } from '../httpCommon'
import { trimTrailingSlashes } from '../trailingSlashes'
import { PROCESSOR_INTERPRETATIONS, type ProcessorInterpretation } from './webhookHandler'









export type ProcessorJobStatus =
  'queued' | 'downloading' | 'preparing' | 'transcribing' | 'replaying' | 'waiting' | 'interpreting' | 'succeeded' | 'failed'

export interface ProcessorJob {
  jobId: string
  captureId: string
  status: ProcessorJobStatus
  outcome: 'processed' | 'already-processed' | null
  errorCode: string | null
  errorMessage: string | null
  retryable: boolean | null
  attempt: number
  report: unknown | null
  processor: unknown
  
  
  waits: number | null
  
  
  
  webhook: ProcessorWebhookDelivery | null
  
  
  interpretation: ProcessorInterpretation | null
  
  
  interimWebhook: ProcessorWebhookDelivery | null
}

export type ProcessorWebhookStatus = 'none' | 'pending' | 'delivered' | 'failed'
export interface ProcessorWebhookDelivery { status: ProcessorWebhookStatus; attempts: number }

export class ProcessorError extends Error {
  
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly retryAfterMs: number | undefined = undefined,
    
    
    readonly problems: string[] | undefined = undefined,
  ) {
    super(message)
    this.name = 'ProcessorError'
    Object.setPrototypeOf(this, ProcessorError.prototype)
  }
}

export interface CreateProcessorClientOptions {
  url: string
  apiKey: string
  fetch?: typeof fetch
  
  
  
  timeoutMs?: number
  /**
   * Lets `url`, and each job's `videoUrl`, `tokenUrl` and `webhookUrl`, use `http:` on a host that is not loopback.
   * Default `false`: they must be `https:` unless they point at loopback (`localhost`, `127.0.0.0/8`, `::1`). Only for a
   * private network the traffic never leaves, such as a compose network; `engineBaseUrl` is never loosened by it.
   */
  allowInsecureHttp?: boolean
}

export interface ProcessorCallOptions { signal?: AbortSignal }
/** The taxonomy a job is processed with: the context id the Engine evaluates it against. */
export interface ProcessorJobTaxonomy { contextId: string; hciId?: string; subcontextId?: string }
export interface ProcessorSubmit {
  /** The signed video URL. Absolute `https:` URL reachable from the processor (Neurologyca's service: a public
   *  origin, never localhost). */
  videoUrl: string
  manifest: unknown
  /** The Engine your account uses (`ENGINE_BASE`). Neurologyca's service refuses any origin that is not one of the
   *  Engines it serves. */
  engineBaseUrl: string
  /** Absolute `https:` URL reachable from the processor (Neurologyca's service: a public origin, never localhost). */
  tokenUrl: string
  /** Absolute `https:` URL reachable from the processor (Neurologyca's service: a public origin, never localhost). */
  webhookUrl: string
  /**
   * The context of THIS capture. Required by a client of Neurologyca's hosted processor service (one key per account,
   * for every protocol); a processor client whose configuration fixes it refuses a different value
   * (`E_JOB_PARAMS_CONFLICT`). Absent: not sent.
   */
  taxonomy?: ProcessorJobTaxonomy
  /** The language of the session (e.g. `'es'`). Required by a client of the hosted service, like `taxonomy`. */
  language?: string
  /**
   * The steps whose speech is transcribed. `[]`: no transcription. Absent: no transcription with the hosted service;
   * with a processor client whose configuration fixes it, the configured steps.
   */
  transcribeSteps?: string[]
  /** Whether the processor sends the interim `interpreting` webhook for this job. Absent: the client's default. */
  interimWebhook?: boolean
}
export interface ProcessorClient {
  submit(job: ProcessorSubmit, opts?: ProcessorCallOptions): Promise<{ jobId: string; status: ProcessorJobStatus; existing: boolean }>
  getJob(jobId: string, opts?: ProcessorCallOptions): Promise<ProcessorJob>
  retry(jobId: string, opts?: ProcessorCallOptions & { videoUrl?: string }): Promise<{ jobId: string; status: 'queued' }>
}




const TAXONOMY_KEYS: ReadonlySet<string> = new Set(['contextId', 'hciId', 'subcontextId'])
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== ''
function jobParams(job: ProcessorSubmit): Partial<Pick<ProcessorSubmit, 'taxonomy' | 'language' | 'transcribeSteps' | 'interimWebhook'>> {
  const bad = (what: string) => new TypeError(`ProcessorClient.submit: ${what}`)
  const out: Partial<Pick<ProcessorSubmit, 'taxonomy' | 'language' | 'transcribeSteps' | 'interimWebhook'>> = {}
  if (job.taxonomy !== undefined) {
    const t = job.taxonomy as unknown
    if (!isRecord(t) || !nonEmpty(t.contextId) || Object.keys(t).some((k) => !TAXONOMY_KEYS.has(k)) ||
        (t.hciId !== undefined && !nonEmpty(t.hciId)) || (t.subcontextId !== undefined && !nonEmpty(t.subcontextId))) {
      throw bad('taxonomy must be { contextId, hciId?, subcontextId? } with non-empty strings')
    }
    out.taxonomy = { ...(t as unknown as ProcessorJobTaxonomy) }
  }
  if (job.language !== undefined) {
    if (!nonEmpty(job.language)) throw bad('language must be a non-empty string')
    out.language = job.language
  }
  if (job.transcribeSteps !== undefined) {
    if (!Array.isArray(job.transcribeSteps) || !job.transcribeSteps.every(nonEmpty)) {
      throw bad('transcribeSteps must be an array of non-empty strings')
    }
    out.transcribeSteps = [...job.transcribeSteps]
  }
  if (job.interimWebhook !== undefined) {
    if (typeof job.interimWebhook !== 'boolean') throw bad('interimWebhook must be a boolean')
    out.interimWebhook = job.interimWebhook
  }
  return out
}

const WEBHOOK_STATUSES: ReadonlySet<string> = new Set(['none', 'pending', 'delivered', 'failed'])

function webhookOf(v: unknown): ProcessorWebhookDelivery | null {
  if (!isRecord(v) || !WEBHOOK_STATUSES.has(String(v.status)) || !Number.isSafeInteger(v.attempts)) return null
  return { status: v.status as ProcessorWebhookStatus, attempts: v.attempts as number }
}


export const PROCESSOR_TIMEOUT_MS = 30_000


export const PROCESSOR_ERROR_BODY_MAX_BYTES = 64 * 1024
const MAX_TIMER_MS = 2 ** 31 - 1




function discardLate(v: unknown): void {
  if (v instanceof Response) void v.body?.cancel().catch(() => undefined)
}

function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    p.then(discardLate, () => undefined)
    return Promise.reject(signal.reason)
  }
  return new Promise<T>((resolve, reject) => {
    let aborted = false
    const onAbort = () => { aborted = true; reject(signal.reason) }
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); if (aborted) discardLate(v); else resolve(v) },
      (e: unknown) => { signal.removeEventListener('abort', onAbort); reject(e) },
    )
  })
}


async function readBytes(res: Response, max: number | null, signal: AbortSignal): Promise<Uint8Array | 'too-large'> {
  if (res.body === null) return new Uint8Array(0)
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const chunk = await untilAborted(reader.read(), signal)
      if (chunk.done) break
      total += chunk.value.byteLength
      if (max !== null && total > max) {
        reader.cancel().catch(() => undefined)
        return 'too-large'
      }
      parts.push(chunk.value)
    }
  } catch (e) {
    reader.cancel().catch(() => undefined)
    throw e
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.byteLength }
  return out
}

const STATUSES: ReadonlySet<string> = new Set([
  'queued', 'downloading', 'preparing', 'transcribing', 'replaying', 'waiting', 'interpreting', 'succeeded', 'failed',
])

export function createProcessorClient(opts: CreateProcessorClientOptions): ProcessorClient {
  assertServerEnvironment()
  if (opts?.allowInsecureHttp !== undefined && typeof opts.allowInsecureHttp !== 'boolean') {
    throw new TypeError('createProcessorClient: allowInsecureHttp must be a boolean')
  }
  const allowInsecure = opts?.allowInsecureHttp === true
  
  assertServiceUrl(opts?.url, 'createProcessorClient', 'url', { allowInsecure, base: true })
  const jobUrl = (who: string, field: string, v: unknown) => assertServiceUrl(v, `ProcessorClient.${who}`, field, { allowInsecure })
  if (typeof opts.apiKey !== 'string' || opts.apiKey === '') throw new TypeError('createProcessorClient: apiKey is required')
  const base = trimTrailingSlashes(opts.url)
  const doFetch = opts.fetch ?? fetch
  const timeoutMs = opts.timeoutMs ?? PROCESSOR_TIMEOUT_MS
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMER_MS) {
    throw new TypeError('createProcessorClient: timeoutMs must be a finite number > 0 and <= 2^31-1')
  }
  const jobPath = (who: string, jobId: unknown): string => {
    
    if (typeof jobId !== 'string' || jobId === '') throw new TypeError(`ProcessorClient.${who}: jobId must be a non-empty string`)
    
    if (jobId === '.' || jobId === '..') throw new TypeError(`ProcessorClient.${who}: jobId must not be "." or ".."`)
    return `/jobs/${encodeURIComponent(jobId)}`
  }

  
  
  async function call(
    method: string, path: string, body: unknown, callOpts: ProcessorCallOptions | undefined,
  ): Promise<{ status: number; body: unknown }> {
    const signals = [AbortSignal.timeout(timeoutMs)]
    if (callOpts?.signal !== undefined) signals.push(callOpts.signal)
    const signal = AbortSignal.any(signals)
    const headers: Record<string, string> = { authorization: `Bearer ${opts.apiKey}`, accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    
    const res = await untilAborted(doFetch(`${base}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual', signal,
    }), signal)
    const failed = res.status < 200 || res.status > 299
    const bytes = await readBytes(res, failed ? PROCESSOR_ERROR_BODY_MAX_BYTES : null, signal)
    const parsed = bytes === 'too-large' ? undefined : await safeBody(new Response(bytes))
    if (failed) {
      const err = isRecord(parsed) && isRecord(parsed.error) ? parsed.error : null
      throw new ProcessorError(
        typeof err?.code === 'string' ? err.code : 'E_PROCESSOR_HTTP',
        res.status,
        typeof err?.message === 'string' ? err.message : `the processor answered HTTP ${res.status} to ${method} ${path}`,
        parseRetryAfterMs(res.headers.get('retry-after')),
        Array.isArray(err?.problems) && err.problems.every((x) => typeof x === 'string') ? [...err.problems] : undefined,
      )
    }
    return { status: res.status, body: parsed }
  }

  const protocol = (what: string, status: number) =>
    new ProcessorError('E_PROCESSOR_PROTOCOL', status, `the processor answered ${what} with a body this client does not understand`)

  return {
    async submit(job, o) {
      
      
      assertEngineBaseUrl(job?.engineBaseUrl, 'ProcessorClient.submit', 'engineBaseUrl', { requireHttps: true })
      jobUrl('submit', 'videoUrl', job.videoUrl)
      jobUrl('submit', 'tokenUrl', job.tokenUrl)
      jobUrl('submit', 'webhookUrl', job.webhookUrl)
      const r = await call('POST', '/jobs', {
        videoUrl: job.videoUrl, manifest: job.manifest, engineBaseUrl: job.engineBaseUrl, tokenUrl: job.tokenUrl, webhookUrl: job.webhookUrl,
        ...jobParams(job),
      }, o)
      const b = r.body
      if ((r.status !== 200 && r.status !== 202) || !isRecord(b) || typeof b.jobId !== 'string' || !STATUSES.has(String(b.status))) {
        throw protocol('POST /jobs', r.status)
      }
      return { jobId: b.jobId, status: b.status as ProcessorJobStatus, existing: r.status === 200 }
    },

    async getJob(jobId, o) {
      const r = await call('GET', jobPath('getJob', jobId), undefined, o)
      const b = r.body
      if (!isRecord(b) || typeof b.jobId !== 'string' || typeof b.captureId !== 'string' || !STATUSES.has(String(b.status)) ||
          !Number.isSafeInteger(b.attempt)) {
        throw protocol('GET /jobs/{id}', r.status)
      }
      const str = (v: unknown) => (typeof v === 'string' ? v : null)
      return {
        jobId: b.jobId,
        captureId: b.captureId,
        status: b.status as ProcessorJobStatus,
        outcome: b.outcome === 'processed' || b.outcome === 'already-processed' ? b.outcome : null,
        errorCode: str(b.errorCode),
        errorMessage: str(b.errorMessage),
        retryable: typeof b.retryable === 'boolean' ? b.retryable : null,
        attempt: b.attempt as number,
        report: b.report ?? null,
        processor: b.processor ?? null,
        waits: Number.isSafeInteger(b.waits) ? (b.waits as number) : null,
        webhook: webhookOf(b.webhook),
        interpretation: PROCESSOR_INTERPRETATIONS.includes(b.interpretation as ProcessorInterpretation)
          ? (b.interpretation as ProcessorInterpretation) : null,
        interimWebhook: webhookOf(b.interimWebhook),
      }
    },

    async retry(jobId, o = {}) {
      if (o.videoUrl !== undefined) jobUrl('retry', 'videoUrl', o.videoUrl)
      const r = await call('POST', `${jobPath('retry', jobId)}/retry`, o.videoUrl === undefined ? undefined : { videoUrl: o.videoUrl }, o)
      const b = r.body
      if (!isRecord(b) || typeof b.jobId !== 'string' || b.status !== 'queued') throw protocol('POST /jobs/{id}/retry', r.status)
      return { jobId: b.jobId, status: 'queued' }
    },
  }
}
