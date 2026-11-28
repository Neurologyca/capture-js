/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import {
  assertOnError, errorResponse, guarded, isRecord, jsonResponse, readCapped, reportError, type HandlerErrorHook,
} from '../httpCommon'
import { isTokenSource, mintFailure, type TokenSource } from '../tokenSource'
import { EngineAdminError } from '../errors'
import { MINT_TIMEOUT_MS, assertEngineBaseUrl } from '../http'
import { trimTrailingSlashes } from '../trailingSlashes'
import { assertProcessorSecret, verifyOrFail } from './handlerCommon'
import { claimNonceStore, isNonceStore, type NonceStore } from './signature'







/** The four fields of the signed body. Signed by the processor, NOT validated here (any non-empty string): validate
 *  `captureId` before using it as a key or a path. */
export interface ProcessorTokenRequest { jobId: string; captureId: string; userProtocolId: string; protocolMechanicId: string }

export interface CreateProcessorTokenHandlerOptions {
  /** The secret shared with the processor; at least 32 characters, as the processor itself requires. */
  secret: string
  /** Its OWN store, not the webhook's (separate in its backing storage too). */
  nonces: NonceStore
  tokens: TokenSource
  
  
  /**
   * Decides WHETHER to hand the processor a token for this request; anything but `true` is 404.
   *
   * ⚠️ Without `captureToken`, the token is the tenant's developer token (`tokens.get()`), NOT scoped to this
   * capture: it works for any capture and for administration. `authorize` limits issuance, never scope. Check that
   * `jobId` is the one `processor.submit` returned for this `captureId`, that the job is still in flight —
   * `interpreting` included, and a `failed` you will still `retry` —, and that the pair is the one the manifest
   * carried. Otherwise a leaked processor secret plus
   * any stored capture and its pair mints tokens.
   *
   * A job in `interpreting` IS in flight — the processor may renew its token
   * while it waits for the Engine's interpretation. Compare the pair with what you stored FOR THE JOB when you called
   * `submit` (from the manifest), not with `receiver.manifest(captureId)`: after the `interpreting` notice you have
   * already removed the upload, manifest included, and that comparison would deny the renewal (the wait then ends in a
   * false `timeout`).
   */
  authorize: (b: ProcessorTokenRequest) => Promise<boolean>
  
  /**
   * Hand the processor a CAPTURE token instead of the developer token. The handler mints it with
   * `POST {baseUrl}/token/capture` for exactly this `{ userProtocolId, protocolMechanicId, captureId }`, authenticated
   * with `tokens` (the developer token never leaves this server). The Engine lets that token reach only this capture's
   * ingestion routes, its plan and a stream of its mechanic, for 30 minutes; the processor asks again when it expires.
   * Off by default: an Engine deployment without `POST /token/capture` cannot mint a capture token at all.
   */
  captureToken?: { baseUrl: string; fetch?: typeof fetch }
  /** Called with every error this handler answers with a 5xx (a mint that failed, an authorize that threw, a nonce
   *  store that failed), with `{ piece: 'processor-token' }`. Never with the body or the token. Its own failures are
   *  ignored. */
  onError?: HandlerErrorHook
}

export const TOKEN_BODY_MAX = 64 * 1024            

const KEYS = ['captureId', 'jobId', 'protocolMechanicId', 'userProtocolId'] as const

function asTokenRequest(b: unknown): ProcessorTokenRequest | null {
  if (!isRecord(b)) return null
  if (Object.keys(b).sort().join() !== KEYS.join()) return null
  for (const k of KEYS) if (typeof b[k] !== 'string' || b[k] === '') return null
  return { jobId: b.jobId as string, captureId: b.captureId as string, userProtocolId: b.userProtocolId as string, protocolMechanicId: b.protocolMechanicId as string }
}

export function createProcessorTokenHandler(opts: CreateProcessorTokenHandlerOptions): (req: Request) => Promise<Response> {
  if (typeof opts?.authorize !== 'function') {
    throw new TypeError('createProcessorTokenHandler requires opts.authorize(body): is this job in flight (interpreting included) and does it carry this pair? (compare with what you stored for the job at submit)')
  }
  if (!isTokenSource(opts.tokens)) throw new TypeError('createProcessorTokenHandler requires opts.tokens (createTokenSource)')
  assertProcessorSecret(opts.secret, 'createProcessorTokenHandler')
  if (!isNonceStore(opts.nonces)) throw new TypeError('createProcessorTokenHandler requires opts.nonces')
  assertOnError(opts.onError, 'createProcessorTokenHandler')
  claimNonceStore(opts.nonces, 'token', 'createProcessorTokenHandler')
  if (opts.captureToken !== undefined) assertEngineBaseUrl(opts.captureToken?.baseUrl, 'createProcessorTokenHandler', 'captureToken.baseUrl', { requireHttps: true })
  const { secret, nonces, tokens, authorize, onError } = opts
  const capture = opts.captureToken
    ? { base: trimTrailingSlashes(opts.captureToken.baseUrl), fetch: opts.captureToken.fetch ?? fetch }
    : null
  const report = (e: unknown) => reportError(onError, e, { piece: 'processor-token' })

  return guarded(async (req) => {
    if (req.method !== 'POST') return errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'POST only', { headers: { allow: 'POST' } })
    const raw = await readCapped(req, TOKEN_BODY_MAX)
    if (!raw.ok && raw.reason === 'too-large') return errorResponse(413, 'E_BODY_TOO_LARGE', 'the tokenUrl body is larger than 64 KiB')
    if (!raw.ok) return errorResponse(400, 'E_BAD_REQUEST', 'the tokenUrl body could not be read to its end')
    
    const refused = await verifyOrFail(req.headers, raw.bytes, secret, nonces, 'token', report)
    if (refused !== null) return refused
    let b: unknown
    try { b = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.bytes)) } catch {
      return errorResponse(400, 'E_BAD_REQUEST', 'the tokenUrl body is not JSON')
    }
    const request = asTokenRequest(b)
    if (request === null) {
      return errorResponse(400, 'E_BAD_REQUEST', 'the body must be exactly { jobId, captureId, userProtocolId, protocolMechanicId }')
    }
    if ((await authorize(request)) !== true) return errorResponse(404, 'E_NOT_FOUND', 'no such capture for this pair')
    let t: { token: string; expiresAt: number }
    try {
      if (capture === null) t = await tokens.get()
      else {
        const minted = await mintCaptureToken(capture, tokens, request)
        if (minted === 'not-found') return errorResponse(404, 'E_NOT_FOUND', 'no such capture for this pair')
        t = minted
      }
    } catch (e) { report(e); return mintFailure(e) }
    return jsonResponse(200, { token: t.token, expiresAt: t.expiresAt })
  }, report)
}





async function mintCaptureToken(
  c: { base: string; fetch: typeof fetch }, tokens: TokenSource, r: ProcessorTokenRequest,
): Promise<{ token: string; expiresAt: number } | 'not-found'> {
  const body = JSON.stringify({ userProtocolId: r.userProtocolId, protocolMechanicId: r.protocolMechanicId, captureId: r.captureId })
  const post = async (bearer: string) => c.fetch(`${c.base}/token/capture`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body,
    
    redirect: 'error', signal: AbortSignal.timeout(MINT_TIMEOUT_MS),
  })
  const first = (await tokens.get()).token
  let res = await post(first)
  if (res.status === 401) {
    await res.body?.cancel().catch(() => undefined)
    tokens.invalidate(first)
    res = await post((await tokens.get()).token)
  }
  
  
  
  if (res.status === 404 && (res.headers.get('content-type') ?? '').includes('application/json')) {
    await res.body?.cancel().catch(() => undefined)
    return 'not-found'
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined)
    
    const retry = Number(res.headers.get('retry-after'))
    throw new EngineAdminError(res.status === 429 ? 'E_RATE_LIMITED' : 'E_ENGINE_HTTP', `POST /token/capture answered ${res.status}`,
      { status: res.status, ...(Number.isFinite(retry) && retry >= 0 ? { retryAfterMs: retry * 1000 } : {}) })
  }
  const b: unknown = await res.json().catch(() => null)
  const token = isRecord(b) ? b.token : undefined
  const expiresIn = isRecord(b) ? b.expiresIn : undefined
  if (typeof token !== 'string' || token === '' || typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new EngineAdminError('E_ENGINE_HTTP', 'POST /token/capture answered without a token and a positive expiresIn')
  }
  return { token, expiresAt: Date.now() + expiresIn * 1000 }
}
