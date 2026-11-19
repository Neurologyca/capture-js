/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





export const UUID_LC = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface CorsOptions { origins: string[]; credentials?: boolean; headers?: string[] }



/** @internal */
export function pathId(value: string, who: string, field: string): string {
  if (value === '.' || value === '..') throw new TypeError(`${who}: ${field} must not be "." or ".."`)
  return encodeURIComponent(value)
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })
}


export function errorResponse(
  status: number, code: string, message: string,
  opts: { extra?: Record<string, unknown>; headers?: Record<string, string> } = {},
): Response {
  return jsonResponse(status, { error: { code, message }, ...opts.extra }, opts.headers)
}

export function emptyResponse(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

export function withHeaders(res: Response, headers: Record<string, string>): Response {
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v)
  return res
}


export function mediaType(req: Request): string | null {
  const v = req.headers.get('content-type')
  if (v === null) return null
  return v.split(';', 1)[0].trim().toLowerCase()
}

export function assertCors(cors: CorsOptions | undefined, who: string): void {
  if (cors === undefined) return
  if (!isRecord(cors) || !Array.isArray(cors.origins) || cors.origins.length === 0) {
    throw new TypeError(`${who}: cors.origins must be a non-empty array of origins`)
  }
  for (const o of cors.origins) {
    
    if (o === 'null') throw new TypeError(`${who}: cors.origins may not contain "null"`)
    if (o === '*') throw new TypeError(`${who}: cors.origins may not contain "*"`)
    let u: URL
    try { u = new URL(o) } catch { throw new TypeError(`${who}: cors.origins entry ${JSON.stringify(o)} is not an origin`) }
    if (u.origin !== o) {
      throw new TypeError(`${who}: cors.origins entry ${JSON.stringify(o)} must be exactly an origin (scheme://host[:port])`)
    }
  }
  if (cors.headers !== undefined && (!Array.isArray(cors.headers) || cors.headers.some((h) => typeof h !== 'string'))) {
    throw new TypeError(`${who}: cors.headers must be an array of header names`)
  }
}

export function assertMountPath(path: unknown, who: string): asserts path is string {
  if (typeof path !== 'string' || !/^\/[^?#]*[^/?#]$/.test(path)) {
    throw new TypeError(`${who}: mountPath must start with "/" and not end with "/" (for example "/engine")`)
  }
}




export function crossSiteRefusal(req: Request, cors: CorsOptions | undefined): Response | null {
  if (req.headers.get('sec-fetch-site') !== 'cross-site') return null
  const origin = req.headers.get('origin')
  if (origin !== null && cors !== undefined && cors.origins.includes(origin)) return null
  return errorResponse(403, 'E_FORBIDDEN', 'cross-site request from an origin that is not allowed')
}


export function corsHeaders(req: Request, cors: CorsOptions | undefined): Record<string, string> {
  const origin = req.headers.get('origin')
  if (cors === undefined || origin === null || !cors.origins.includes(origin)) return {}
  const h: Record<string, string> = { 'access-control-allow-origin': origin, vary: 'Origin' }
  if (cors.credentials === true) h['access-control-allow-credentials'] = 'true'
  return h
}

export function preflight(req: Request, cors: CorsOptions | undefined, methods: string, baseHeaders: readonly string[]): Response {
  const origin = req.headers.get('origin')
  if (cors === undefined || origin === null || !cors.origins.includes(origin)) {
    return errorResponse(403, 'E_FORBIDDEN', 'origin not allowed')
  }
  return emptyResponse(204, {
    ...corsHeaders(req, cors),
    'access-control-allow-methods': methods,
    'access-control-allow-headers': [...baseHeaders, ...(cors.headers ?? [])].join(', '),
    'access-control-max-age': '600',
  })
}




export async function readCapped(
  req: Request, max: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: 'too-large' | 'aborted' }> {
  if (req.body === null) return { ok: true, bytes: new Uint8Array(0) }
  const reader = req.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    let chunk: { done: boolean; value?: Uint8Array }
    try { chunk = await reader.read() } catch { return { ok: false, reason: 'aborted' } }
    if (chunk.done || chunk.value === undefined) break
    total += chunk.value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      return { ok: false, reason: 'too-large' }
    }
    parts.push(chunk.value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.byteLength }
  return { ok: true, bytes: out }
}




export interface HandlerErrorContext { piece: string; route?: string; captureId?: string }
export type HandlerErrorHook = (error: unknown, context: HandlerErrorContext) => void

export function assertOnError(onError: unknown, who: string): asserts onError is HandlerErrorHook | undefined {
  if (onError !== undefined && typeof onError !== 'function') {
    throw new TypeError(`${who}: onError must be a function (error, { piece, route?, captureId? }) => void`)
  }
}



export function reportError(onError: HandlerErrorHook | undefined, error: unknown, context: HandlerErrorContext): void {
  if (typeof onError !== 'function') return
  try {
    const r: unknown = onError(error, context)
    if (r !== null && typeof r === 'object' && typeof (r as Promise<unknown>).then === 'function') {
      (r as Promise<unknown>).then(undefined, () => undefined)
    }
  } catch {   }
}



export function guarded(
  fn: (req: Request) => Promise<Response>, report?: (error: unknown) => void,
): (req: Request) => Promise<Response> {
  return async (req) => {
    try { return await fn(req) } catch (e) {
      report?.(e)
      return errorResponse(500, 'E_INTERNAL', 'internal error')
    }
  }
}


export function retryAfterHeader(ms: number | undefined): Record<string, string> {
  return ms !== undefined && Number.isFinite(ms) ? { 'retry-after': String(Math.max(0, Math.ceil(ms / 1000))) } : {}
}
