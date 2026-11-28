/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertServerEnvironment } from './guard'
import {
  assertCors, assertMountPath, assertOnError, corsHeaders, crossSiteRefusal, errorResponse, guarded, mediaType, preflight,
  reportError, withHeaders, UUID_LC, type CorsOptions, type HandlerErrorHook,
} from './httpCommon'
import { buildEnginePath, matchEngineRoute, type EngineRouteName, type EngineRouteSpec } from './proxyRoutes'
import { readJsonBody } from './proxyBody'
import { MINT_TIMEOUT_MS, assertEngineBaseUrl } from './http'
import { isTokenSource, mintFailure, type TokenSource } from './tokenSource'
import { trimTrailingSlashes } from './trailingSlashes'





export interface EngineRoute {
  name: EngineRouteName
  method: 'GET' | 'POST' | 'PATCH'
  
  userProtocolId: string | null
  protocolMechanicId: string | null
  userId: string | null
}

export type ProxyCors = CorsOptions

export interface CreateEngineProxyOptions {
  baseUrl: string
  tokens: TokenSource
  mountPath: string
  authorize: (req: Request, route: EngineRoute) => Promise<boolean>
  /** The largest request body the proxy reads, in bytes; a larger one is answered 413 `E_BODY_TOO_LARGE`. Default 16 MiB. */
  maxBodyBytes?: number
  cors?: ProxyCors
  fetch?: typeof fetch
  
  
  
  
  
  onError?: HandlerErrorHook
  /**
   * Experimental. `true` closes `results`, `analyze` and `analyze-stream` with 403 `E_ROUTE_CLOSED` (without calling
   * `authorize` or the Engine) and rewrites `triggerAnalysis` to `false` on `/process-kpn-emo`, telling `onError` once.
   * The stream is not touched. Default `false`.
   */
  participant?: boolean
}



export interface ProxyInternals { timeoutScale?: number }

export const PROXY_TIMEOUT_MS = 120_000
export const ANALYZE_TIMEOUT_MS = 300_000


export { MINT_TIMEOUT_MS }

const MAX_TIMER_MS = 2 ** 31 - 1




export function proxyTimeoutMs(spec: EngineRouteSpec): number | null {
  if (spec.stream) return null
  return spec.name === 'analyze' ? ANALYZE_TIMEOUT_MS : PROXY_TIMEOUT_MS
}



const DEFAULT_MAX_BODY = 16 * 1024 * 1024
const OUT_HEADERS = ['accept', 'x-correlation-id'] as const
const BACK_HEADERS = ['content-type', 'x-correlation-id', 'etag', 'retry-after'] as const
const NULL_BODY = new Set([204, 205, 304])
const PREFLIGHT_HEADERS = ['content-type', 'x-correlation-id'] as const

const NOSNIFF = { 'x-content-type-options': 'nosniff' }



const NO_RETRY_ON_401: ReadonlySet<EngineRouteName> = new Set<EngineRouteName>(['analyze', 'analyze-stream'])

const CLOSED_TO_PARTICIPANT: ReadonlySet<EngineRouteName> = new Set<EngineRouteName>(['results', 'analyze', 'analyze-stream'])



function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v) },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e) },
    )
  })
}

export function createEngineProxy(opts: CreateEngineProxyOptions): (req: Request) => Promise<Response> {
  return createEngineProxyWith(opts, {})
}

/** @internal */
export function createEngineProxyWith(opts: CreateEngineProxyOptions, internals: ProxyInternals): (req: Request) => Promise<Response> {
  assertServerEnvironment()
  if (typeof opts?.authorize !== 'function') {
    throw new TypeError(
      'createEngineProxy requires opts.authorize(req, route): a callback that checks the CALLER\'s session owns every ' +
      'id of the route (see ownsAll). Without it this is an open proxy holding the tenant\'s token.',
    )
  }
  assertEngineBaseUrl(opts.baseUrl, 'createEngineProxy', 'baseUrl', { requireHttps: true })
  if (!isTokenSource(opts.tokens)) throw new TypeError('createEngineProxy requires opts.tokens (createTokenSource)')
  assertMountPath(opts.mountPath, 'createEngineProxy')
  const maxBody = opts.maxBodyBytes ?? DEFAULT_MAX_BODY
  if (!Number.isSafeInteger(maxBody) || maxBody <= 0) throw new TypeError('createEngineProxy: maxBodyBytes must be a positive integer')
  assertCors(opts.cors, 'createEngineProxy')
  assertOnError(opts.onError, 'createEngineProxy')
  if (opts.participant !== undefined && typeof opts.participant !== 'boolean') {
    throw new TypeError('createEngineProxy: participant must be a boolean')
  }
  const participant = opts.participant === true
  
  let rewriteReported = false
  const timeoutScale = internals.timeoutScale ?? 1
  
  if (typeof timeoutScale !== 'number' || !Number.isFinite(timeoutScale) || timeoutScale <= 0 ||
    Math.max(ANALYZE_TIMEOUT_MS, PROXY_TIMEOUT_MS, MINT_TIMEOUT_MS) * timeoutScale > MAX_TIMER_MS) {
    throw new TypeError('createEngineProxy: timeoutScale must be a finite number > 0 that keeps every timer <= 2^31-1 ms')
  }
  const scaled = (ms: number) => Math.max(1, Math.round(ms * timeoutScale))

  const base = trimTrailingSlashes(opts.baseUrl)
  const mount = opts.mountPath
  const doFetch = opts.fetch ?? fetch
  const { tokens, authorize, cors, onError } = opts

  const handler = guarded(async (req) => {
    
    
    
    const url = new URL(req.url)
    if (!url.pathname.startsWith(mount + '/')) return withHeaders(errorResponse(404, 'E_ROUTE_NOT_ALLOWED', 'route not allowed'), corsHeaders(req, cors))

    
    if (req.method === 'OPTIONS') return preflight(req, cors, 'GET, POST, PATCH', PREFLIGHT_HEADERS)
    const ch = corsHeaders(req, cors)
    const out = (r: Response) => withHeaders(r, ch)

    
    const m = matchEngineRoute(req.method, url.pathname.slice(mount.length))
    if (!m.ok) {
      if (m.status === 405) return out(errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'method not allowed for this route'))
      if (m.status === 400) return out(errorResponse(400, 'E_BAD_REQUEST', 'ids in the path must be lower-case uuids'))
      return out(errorResponse(404, 'E_ROUTE_NOT_ALLOWED', 'route not allowed'))
    }
    if (participant && CLOSED_TO_PARTICIPANT.has(m.spec.name)) {
      return out(errorResponse(403, 'E_ROUTE_CLOSED', 'this route is closed to the participant'))
    }
    
    
    
    let query = ''
    if (m.spec.name === 'cancel') {
      const ids = url.searchParams.getAll('captureId')
      if (ids.length > 1 || (ids.length === 1 && !UUID_LC.test(ids[0]))) {
        return out(errorResponse(400, 'E_BAD_REQUEST', 'captureId must be one lower-case uuid'))
      }
      if (ids.length === 1) query = `?captureId=${ids[0]}`
    }

    
    const refused = crossSiteRefusal(req, cors)
    if (refused) return out(refused)

    
    
    let text: string | null = null
    let up = m.params.up
    let pm = m.params.pm
    if (m.spec.method !== 'GET') {
      if (mediaType(req) !== 'application/json') {
        return out(errorResponse(415, 'E_UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json'))
      }
      const v = participant
        ? await readJsonBody(req, m.spec, maxBody, { forceTriggerAnalysisFalse: true })
        : await readJsonBody(req, m.spec, maxBody)
      if (!v.ok) return out(errorResponse(v.status, v.code, v.message))
      if (v.rewrote && !rewriteReported) {
        rewriteReported = true
        reportError(onError, new Error('participant: triggerAnalysis was rewritten to false before forwarding'), { piece: 'proxy', route: 'frames' })
      }
      text = v.text
      if (m.spec.idsFrom === 'body') { up = v.up; pm = v.pm }
    }

    
    
    const route: EngineRoute = { name: m.spec.name, method: m.spec.method, userProtocolId: up, protocolMechanicId: pm, userId: m.params.userId }
    const report = (e: unknown) => reportError(onError, e, { piece: 'proxy', route: m.spec.name })
    let allowed: unknown
    try { allowed = await authorize(req, route) } catch (e) { report(e); return out(errorResponse(500, 'E_INTERNAL', 'internal error')) }
    if (allowed !== true) return out(errorResponse(403, 'E_FORBIDDEN', 'not allowed'))

    
    const target = base + buildEnginePath(m.spec, m.params) + query
    
    
    
    const ms = proxyTimeoutMs(m.spec)
    const deadline = ms === null ? req.signal : AbortSignal.any([req.signal, AbortSignal.timeout(scaled(ms))])

    
    
    
    const mint = async (): Promise<{ ok: true; token: string } | { ok: false; res: Response }> => {
      try {
        const signal = AbortSignal.any([deadline, AbortSignal.timeout(scaled(MINT_TIMEOUT_MS))])
        const t: unknown = await untilAborted(Promise.resolve().then(() => tokens.get()), signal)
        const token = (t as { token?: unknown } | null)?.token
        if (typeof token !== 'string' || token === '') {
          const e = new TypeError('the token source gave no token')
          report(e)
          return { ok: false, res: out(mintFailure(e)) }
        }
        return { ok: true, token }
      } catch (e) {
        report(e)
        return { ok: false, res: out(mintFailure(e)) }
      }
    }

    const send = (token: string): Promise<Response> => {
      const headers: Record<string, string> = { authorization: `Bearer ${token}` }
      if (m.spec.method !== 'GET') headers['content-type'] = 'application/json'
      for (const k of OUT_HEADERS) {
        const v = req.headers.get(k)
        if (v !== null) headers[k] = v
      }
      return doFetch(target, { method: m.spec.method, headers, body: text ?? undefined, redirect: 'manual', signal: deadline })
    }
    const unreachable = () => out(errorResponse(502, 'E_ENGINE', 'the Engine could not be reached'))

    const first = await mint()
    if (!first.ok) return first.res
    let upstream: Response
    try { upstream = await send(first.token) } catch (e) { report(e); return unreachable() }
    if (upstream.status === 401 && !NO_RETRY_ON_401.has(m.spec.name)) {
      await upstream.body?.cancel().catch(() => undefined)
      
      
      tokens.invalidate(first.token)
      const second = await mint()
      if (!second.ok) return second.res
      try { upstream = await send(second.token) } catch (e) { report(e); return unreachable() }
    }

    
    
    
    const back: Record<string, string> = { 'cache-control': 'no-store', 'access-control-expose-headers': 'X-Correlation-Id, Retry-After', ...ch }
    for (const k of BACK_HEADERS) {
      const v = upstream.headers.get(k)
      if (v !== null) back[k] = v
    }
    return new Response(NULL_BODY.has(upstream.status) ? null : upstream.body, { status: upstream.status, headers: back })
  }, (e) => reportError(onError, e, { piece: 'proxy' }))
  
  return async (req) => withHeaders(await handler(req), NOSNIFF)
}

/**
 * The `authorize` helper. Both checks are REQUIRED in the type, so an integrator cannot forget the
 * baseline routes' `userId`. True only if EVERY id the route carries passes its check; false when the route carries
 * none (no route of the table is like that).
 */
export async function ownsAll(route: EngineRoute, checks: {
  userProtocol: (userProtocolId: string, protocolMechanicId: string | null) => Promise<boolean>
  user: (userId: string) => Promise<boolean>
}): Promise<boolean> {
  if (typeof checks?.userProtocol !== 'function' || typeof checks.user !== 'function') {
    throw new TypeError('ownsAll(route, checks): both checks.userProtocol and checks.user are required')
  }
  let any = false
  if (route.userProtocolId !== null) {
    any = true
    if ((await checks.userProtocol(route.userProtocolId, route.protocolMechanicId)) !== true) return false
  }
  if (route.userId !== null) {
    any = true
    if ((await checks.user(route.userId)) !== true) return false
  }
  return any
}
