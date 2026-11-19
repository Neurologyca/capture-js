/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import {
  UUID_LC, assertOnError, errorResponse, guarded, isRecord, jsonResponse, readCapped, reportError, type HandlerErrorHook,
} from '../httpCommon'
import { assertProcessorSecret, verifyOrFail } from './handlerCommon'
import { claimNonceStore, isNonceStore, type NonceStore } from './signature'










/** What the processor says about the Engine's interpretation of a `succeeded` job: `ready` (the interpretation's
 *  completion event arrived with the analysis `complete`: `EngineAdmin.analyze()` reads it from the cache, not billed twice), `degraded` /
 *  `failed` (the completion event arrived, but the analysis came out degraded or failed — the indicators are fine; do
 *  NOT call `EngineAdmin.analyze()` in a loop: the Engine regenerates it on every call), `timeout` (no event within the
 *  wait: the interpretation failed or is late), `unknown` (asked for and how it ended is not known: the completion event
 *  arrived without a readable status, the processor restarted during the wait, OR the session was already processed by
 *  an earlier job — `outcome: 'already-processed'` — and the processor did not hear how it ended), `not-requested`
 *  (triggerAnalysis: false, interpreted: false, or the Engine skipped it). */
export type ProcessorInterpretation = 'ready' | 'degraded' | 'failed' | 'timeout' | 'unknown' | 'not-requested'
export const PROCESSOR_INTERPRETATIONS: readonly ProcessorInterpretation[] = ['ready', 'degraded', 'failed', 'timeout', 'unknown', 'not-requested']

export interface ProcessorWebhookEvent {
  /** From the SIGNED body (never from the unsigned X-Neuro-Job header). */
  jobId: string
  /** Signed by the processor, NOT validated here (any string): validate it before using it as a key or a path. */
  captureId: string
  /** `interpreting` is NOT terminal: the replay is done and its video can be deleted now (the processor has
   *  purged its own copy), but the job is still in flight — keep serving its tokenUrl, and wait for `succeeded`. It
   *  may also arrive AFTER the terminal event (a retried delivery): it must reopen nothing. It carries no `outcome`,
   *  `errorCode`, `errorMessage` or `retryable` (absent even if the body sent them): an onEvent that treats every
   *  status but `succeeded` as a failure misreads it — branch on `interpreting` before turning interimWebhook on. */
  status: 'succeeded' | 'failed' | 'interpreting'
  /** Only on a `succeeded`, and only when the processor sent one of the six values; omitted otherwise (a processor
   *  older than the interpretation wait sends none). The text itself never travels here: read it with
   *  `EngineAdmin.analyze()`. */
  interpretation?: ProcessorInterpretation
  outcome?: string
  errorCode?: string
  errorMessage?: string
  retryable?: boolean
  /** null on `interpreting` (it carries no report). */
  report: unknown | null
  /** null on `interpreting`. */
  processor: unknown
  /** From the X-Neuro-Delivery header, which is NOT signed: a dedup hint only, never an authority. null if absent. */
  deliveryId: string | null
}

export interface CreateWebhookHandlerOptions {
  /** The secret shared with the processor; at least 32 characters, as the processor itself requires. */
  secret: string
  /** Its OWN store: the tokenUrl handler needs another one (separate in its backing storage too). */
  nonces: NonceStore
  onEvent: (e: ProcessorWebhookEvent) => Promise<void>
  /** Called with every error this handler answers with a 5xx (an onEvent that threw, a nonce store that failed), with
   *  `{ piece: 'webhook', captureId? }` (the signed captureId, when it is a lower-case uuid). Never with the body. Its
   *  own failures are ignored. */
  onError?: HandlerErrorHook
}

const STATUSES: ReadonlySet<string> = new Set(['succeeded', 'failed', 'interpreting'])

export const WEBHOOK_BODY_MAX = 1024 * 1024        

export function createWebhookHandler(opts: CreateWebhookHandlerOptions): (req: Request) => Promise<Response> {
  if (typeof opts?.onEvent !== 'function') throw new TypeError('createWebhookHandler requires opts.onEvent(event), idempotent per deliveryId')
  assertProcessorSecret(opts.secret, 'createWebhookHandler')
  if (!isNonceStore(opts.nonces)) throw new TypeError('createWebhookHandler requires opts.nonces (memoryNonceStore(), or a shared store)')
  assertOnError(opts.onError, 'createWebhookHandler')
  claimNonceStore(opts.nonces, 'webhook', 'createWebhookHandler')
  const { secret, nonces, onEvent, onError } = opts
  const report = (e: unknown, captureId?: string) =>
    reportError(onError, e, captureId !== undefined && UUID_LC.test(captureId) ? { piece: 'webhook', captureId } : { piece: 'webhook' })

  return guarded(async (req) => {
    if (req.method !== 'POST') return errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'POST only', { headers: { allow: 'POST' } })
    const raw = await readCapped(req, WEBHOOK_BODY_MAX)
    if (!raw.ok && raw.reason === 'too-large') return errorResponse(413, 'E_BODY_TOO_LARGE', 'the webhook body is larger than 1 MiB')
    if (!raw.ok) return errorResponse(400, 'E_BAD_REQUEST', 'the webhook body could not be read to its end')
    
    const refused = await verifyOrFail(req.headers, raw.bytes, secret, nonces, 'webhook', (e) => report(e))
    if (refused !== null) return refused
    let b: unknown
    try { b = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.bytes)) } catch {
      return errorResponse(400, 'E_BAD_REQUEST', 'the webhook body is not JSON')
    }
    if (!isRecord(b) || typeof b.jobId !== 'string' || typeof b.captureId !== 'string' || !STATUSES.has(b.status as string)) {
      return errorResponse(400, 'E_BAD_REQUEST', 'the webhook body is not an event { jobId, captureId, status }')
    }
    const status = b.status as ProcessorWebhookEvent['status']
    const interim = status === 'interpreting'
    const e: ProcessorWebhookEvent = {
      jobId: b.jobId, captureId: b.captureId, status,
      report: interim ? null : b.report ?? null, processor: interim ? null : b.processor ?? null,
      deliveryId: req.headers.get('x-neuro-delivery'),
    }
    if (status === 'succeeded' && PROCESSOR_INTERPRETATIONS.includes(b.interpretation as ProcessorInterpretation)) {
      e.interpretation = b.interpretation as ProcessorInterpretation
    }
    
    
    if (!interim) {
      if (typeof b.outcome === 'string') e.outcome = b.outcome
      if (typeof b.errorCode === 'string') e.errorCode = b.errorCode
      if (typeof b.errorMessage === 'string') e.errorMessage = b.errorMessage
      if (typeof b.retryable === 'boolean') e.retryable = b.retryable
    }
    try {
      await onEvent(e)
    } catch (err) {
      report(err, e.captureId)
      return errorResponse(500, 'E_INTERNAL', 'the event could not be handled; the processor will retry')
    }
    return jsonResponse(200, {})
  }, (e) => report(e))
}
