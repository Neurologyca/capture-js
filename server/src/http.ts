/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertServerEnvironment } from './guard'
import { EngineAdminError } from './errors'
import type { TokenSource } from './tokenSource'







export interface TokenCache {
  get(): Promise<string | null>
  set(token: string, ttlMs: number): Promise<void>
}

function createInMemoryCache(): TokenCache {
  let token: string | null = null
  let expiresAt = 0
  return {
    async get() {
      return token !== null && Date.now() < expiresAt ? token : null
    },
    async set(t, ttlMs) {
      token = t
      expiresAt = Date.now() + ttlMs
    },
  }
}



export const MINT_TIMEOUT_MS = 30_000




export const TOKEN_MINT_TIMEOUT_MS = 20_000




export const TOKEN_CACHE_TIMEOUT_MS = 2_000

const LATE: unique symbol = Symbol('late')
/** @internal */
export function within<T>(p: Promise<T>, ms: number): Promise<T | typeof LATE> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(LATE), ms)
    p.then((v) => { clearTimeout(timer); resolve(v) }, (e: unknown) => { clearTimeout(timer); reject(e) })
  })
}
export const isLate = (v: unknown): v is typeof LATE => v === LATE

/** @internal */
export function boundedMint<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController()
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctl.abort()
      reject(new EngineAdminError('E_MINT_TIMEOUT', `the Engine did not answer POST /token within ${ms} ms`))
    }, ms)
    run(ctl.signal).then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e: unknown) => { clearTimeout(timer); reject(e) },
    )
  })
}











/** @internal */
export function assertEngineBaseUrl(
  baseUrl: unknown, who: string, field = 'baseUrl', opts: { requireHttps?: boolean } = {},
): asserts baseUrl is string {
  let u: URL | null = null
  if (typeof baseUrl === 'string') { try { u = new URL(baseUrl) } catch { u = null } }
  if (u === null || !/^https?:$/.test(u.protocol) || u.username !== '' || u.password !== '' ||
      /[?#]/.test(baseUrl as string)) {
    throw new TypeError(`${who}: ${field} must be the absolute http(s) URL of the Engine, without credentials, query or ` +
      'fragment (the value is not repeated here)')
  }
  if (opts.requireHttps === true && u.protocol === 'http:' && !isLoopbackHostname(u.hostname)) {
    throw new TypeError(`${who}: ${field} must use https: unless it points at loopback (localhost, 127.0.0.0/8 or ::1) ` +
      '(the value is not repeated here)')
  }
}





/** @internal */
export function assertServiceUrl(
  value: unknown, who: string, field: string, opts: { allowInsecure?: boolean; base?: boolean } = {},
): asserts value is string {
  let u: URL | null = null
  if (typeof value === 'string') { try { u = new URL(value) } catch { u = null } }
  const base = opts.base === true
  if (u === null || !/^https?:$/.test(u.protocol) || u.username !== '' || u.password !== '' ||
      (base && /[?#]/.test(value as string))) {
    throw new TypeError(`${who}: ${field} must be an absolute http(s) URL without credentials` +
      `${base ? ', query or fragment' : ''} (the value is not repeated here)`)
  }
  if (u.protocol === 'http:' && opts.allowInsecure !== true && !isLoopbackHostname(u.hostname)) {
    throw new TypeError(`${who}: ${field} must use https: unless it points at loopback (localhost, 127.0.0.0/8 or ::1) ` +
      'or allowInsecureHttp is true (the value is not repeated here)')
  }
}

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)
  return m !== null && m[1] === '127' && m.slice(1).every((o) => Number(o) <= 255)
}

/** @internal */
export function assertMintTimeout(ms: unknown, who: string): number {
  const v = ms ?? TOKEN_MINT_TIMEOUT_MS
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v >= MINT_TIMEOUT_MS) {
    throw new TypeError(`${who}: mintTimeoutMs must be a finite number of ms > 0 and < ${MINT_TIMEOUT_MS} ` +
      '(the proxy waits that long for a token)')
  }
  return v
}

export interface RequestOptions {
  
  
  
  
  headers?: Record<string, string>
}

export function createHttp(opts: {
  baseUrl: string
  apiKey: string
  cache?: TokenCache
  
  
  tokens?: TokenSource
  fetch?: typeof fetch
}): { request(method: string, path: string, body?: unknown, reqOpts?: RequestOptions): Promise<unknown> } {
  
  
  
  assertServerEnvironment()
  assertEngineBaseUrl(opts?.baseUrl, 'createEngineAdmin', 'baseUrl', { requireHttps: true })

  const { baseUrl, apiKey } = opts
  const doFetch = opts.fetch ?? fetch
  const cache = opts.cache ?? createInMemoryCache()

  async function rawRequest(
    method: string,
    path: string,
    token: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    return doFetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  }

  
  
  
  
  function mint(): Promise<string> {
    return boundedMint(TOKEN_MINT_TIMEOUT_MS, (signal) => mintOnce(signal))
  }
  async function mintOnce(signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw signal.reason
    const res = await doFetch(`${baseUrl}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey }),
      
      redirect: 'error',
      signal,
    })
    
    
    if (res.status === 429) {
      throw new EngineAdminError('E_RATE_LIMITED', 'Engine rate-limited the token mint (POST /token)', {
        status: 429,
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
        cause: await safeBody(res),
      })
    }
    if (!res.ok) {
      throw new EngineAdminError('E_ENGINE_HTTP', `Engine refused to mint a token (HTTP ${res.status})`, {
        status: res.status,
        cause: await safeBody(res),
      })
    }
    
    const data = (await safeBody(res)) as { token?: unknown; expiresIn?: unknown } | undefined
    if (typeof data?.token !== 'string' || data.token === '' || typeof data.expiresIn !== 'number' || !(data.expiresIn > 0)) {
      throw new EngineAdminError('E_ENGINE_HTTP', 'Engine answered POST /token without a token and a positive expiresIn', {
        status: res.status,
      })
    }
    
    if (!signal.aborted && isLate(await within(cache.set(data.token, data.expiresIn * 1000), TOKEN_CACHE_TIMEOUT_MS))) {
      console.warn('createEngineAdmin: cache.set did not answer in time; the minted token is used but not cached')
    }
    return data.token
  }

  async function currentToken(): Promise<string> {
    if (opts.tokens) return (await opts.tokens.get()).token
    
    const cached = await within(cache.get(), TOKEN_CACHE_TIMEOUT_MS)
    return (isLate(cached) ? null : cached) ?? mint()
  }

  
  
  async function nextToken(refused: string): Promise<string> {
    if (opts.tokens) {
      opts.tokens.invalidate(refused)
      return (await opts.tokens.get()).token
    }
    return mint()
  }

  async function request(method: string, path: string, body?: unknown, reqOpts?: RequestOptions): Promise<unknown> {
    let token = await currentToken()

    let res = await rawRequest(method, path, token, body, reqOpts?.headers)

    if (res.status === 401) {
      token = await nextToken(token)
      res = await rawRequest(method, path, token, body, reqOpts?.headers)
    }

    if (res.status === 429) {
      throw new EngineAdminError('E_RATE_LIMITED', 'Engine rate-limited this request', {
        status: 429,
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
        cause: await safeBody(res),
      })
    }

    if (!res.ok) {
      const cause = await safeBody(res)
      
      
      
      if (res.status === 403 && readField(cause, 'reason') === 'USER_BLOCKED') {
        throw new EngineAdminError(
          'E_USER_BLOCKED',
          readField(cause, 'message') ?? `The user is blocked (${method} ${path})`,
          { status: 403, cause },
        )
      }
      throw new EngineAdminError('E_ENGINE_HTTP', `Engine responded with HTTP ${res.status} for ${method} ${path}`, {
        status: res.status,
        cause,
      })
    }

    return safeBody(res)
  }

  return { request }
}






export function parseRetryAfterMs(header: string | null): number | undefined {
  if (header === null) return undefined
  const trimmed = header.trim()

  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000

  const dateMs = Date.parse(trimmed)
  if (!Number.isNaN(dateMs)) return Math.max(0, dateMs - Date.now())

  return undefined
}

function readField(body: unknown, key: string): string | null {
  if (body !== null && typeof body === 'object' && key in body) {
    const v = (body as Record<string, unknown>)[key]
    if (typeof v === 'string') return v
  }
  return null
}



export async function safeBody(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
