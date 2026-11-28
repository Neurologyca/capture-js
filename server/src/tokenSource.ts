/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertServerEnvironment } from './guard'
import { EngineAdminError } from './errors'
import {
  TOKEN_CACHE_TIMEOUT_MS, assertEngineBaseUrl, assertMintTimeout, boundedMint, isLate, parseRetryAfterMs, safeBody, within,
  type TokenCache,
} from './http'
import { errorResponse, retryAfterHeader } from './httpCommon'
import { trimTrailingSlashes } from './trailingSlashes'





export interface TokenSource {
  get(): Promise<{ token: string; expiresAt: number }>   
  
  
  
  invalidate(refusedToken?: string): void
}

export interface CreateTokenSourceOptions {
  baseUrl: string
  apiKey: string
  cache?: TokenCache
  refreshMarginMs?: number
  
  
  
  
  mintTimeoutMs?: number
  fetch?: typeof fetch
}

type Minted = { token: string; expiresAt: number }

export function createTokenSource(opts: CreateTokenSourceOptions): TokenSource {
  assertServerEnvironment()
  assertEngineBaseUrl(opts?.baseUrl, 'createTokenSource', 'baseUrl', { requireHttps: true })
  if (typeof opts.apiKey !== 'string' || opts.apiKey === '') throw new TypeError('createTokenSource: apiKey is required')
  const mintTimeoutMs = assertMintTimeout(opts.mintTimeoutMs, 'createTokenSource')
  const margin = opts.refreshMarginMs ?? 60_000
  if (!Number.isFinite(margin) || margin < 0) throw new TypeError('createTokenSource: refreshMarginMs must be a number >= 0')
  const base = trimTrailingSlashes(opts.baseUrl)
  const doFetch = opts.fetch ?? fetch
  const cache = opts.cache
  const cacheMs = Math.min(TOKEN_CACHE_TIMEOUT_MS, Math.floor(mintTimeoutMs / 2))

  let local: Minted | null = null
  let localStaleAt = 0         
  let inflight: Promise<Minted> | null = null
  let inflightReplaces: string | null = null   
  let skipShared = false       
  let generation = 0

  const fresh = (t: Minted | null): t is Minted => t !== null && t.expiresAt - margin > Date.now()

  
  
  
  function staleAt(t: Minted): number {
    const life = t.expiresAt - Date.now()
    return life > margin ? t.expiresAt - margin : Date.now() + Math.min(Math.max(life / 2, 5_000), life)
  }

  
  
  async function readShared(): Promise<Minted | null> {
    if (!cache) return null
    let raw: string | null
    try {
      const r = await within(cache.get(), cacheMs)
      if (isLate(r)) {
        console.warn(`createTokenSource: cache.get did not answer within ${cacheMs} ms; minting without the shared cache`)
        return null
      }
      raw = r
    } catch {
      console.warn('createTokenSource: cache.get failed; minting without the shared cache')
      return null
    }
    if (raw === null) return null
    try {
      const v = JSON.parse(raw) as Partial<Minted> | null
      if (typeof v?.token === 'string' && v.token !== '' && typeof v.expiresAt === 'number' && Number.isFinite(v.expiresAt)) {
        return { token: v.token, expiresAt: v.expiresAt }
      }
    } catch {   }
    return null
  }

  
  async function mint(gen: number, signal: AbortSignal): Promise<Minted> {
    
    if (signal.aborted) throw signal.reason
    const res = await doFetch(`${base}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: opts.apiKey }),
      
      redirect: 'error',
      signal,
    })
    if (res.status === 429) {
      throw new EngineAdminError('E_RATE_LIMITED', 'Engine rate-limited the token mint (POST /token)', {
        status: 429, retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')), cause: await safeBody(res),
      })
    }
    if (!res.ok) {
      throw new EngineAdminError('E_ENGINE_HTTP', `Engine refused to mint a token (HTTP ${res.status})`, {
        status: res.status, cause: await safeBody(res),
      })
    }
    const data = (await safeBody(res)) as { token?: unknown; expiresIn?: unknown } | undefined
    if (typeof data?.token !== 'string' || data.token === '' || typeof data.expiresIn !== 'number' || !(data.expiresIn > 0)) {
      throw new EngineAdminError('E_ENGINE_HTTP', 'Engine answered POST /token without a token and a positive expiresIn', {
        status: res.status,
      })
    }
    const minted = { token: data.token, expiresAt: Date.now() + data.expiresIn * 1000 }
    
    
    
    
    if (cache && gen === generation && !signal.aborted) {
      try {
        if (isLate(await within(cache.set(JSON.stringify(minted), data.expiresIn * 1000), cacheMs))) {
          console.warn(`createTokenSource: cache.set did not answer within ${cacheMs} ms; the minted token is used but not shared`)
        }
      } catch {
        console.warn('createTokenSource: cache.set failed; the minted token is used but not shared')
      }
    }
    return minted
  }

  return {
    async get() {
      if (local !== null && localStaleAt > Date.now()) return local
      if (inflight === null) {
        const gen = generation
        const bypass = skipShared
        
        
        const p = boundedMint(mintTimeoutMs, async (signal) => {
          if (!bypass) {
            const shared = await readShared()
            if (fresh(shared)) return shared
          }
          return mint(gen, signal)
        })
        inflight = p
        p.then(
          (t) => { if (gen === generation) { local = t; localStaleAt = staleAt(t); if (bypass) skipShared = false } },
          
          (e: unknown) => { if (gen === generation && (e as { code?: unknown } | null)?.code === 'E_MINT_TIMEOUT') generation++ },
        ).finally(() => { if (inflight === p) { inflight = null; inflightReplaces = null } })
      }
      return inflight
    },
    invalidate(refusedToken?: string) {
      if (refusedToken !== undefined) {
        
        if (local !== null && local.token !== refusedToken) return
        if (local === null && inflight !== null && inflightReplaces === refusedToken) return
      }
      local = null
      skipShared = true
      generation++
      inflight = null
      inflightReplaces = refusedToken ?? null
    },
  }
}

export function isTokenSource(x: unknown): x is TokenSource {
  return x !== null && typeof x === 'object' &&
    typeof (x as TokenSource).get === 'function' && typeof (x as TokenSource).invalidate === 'function'
}



export function mintFailure(e: unknown): Response {
  if (e instanceof EngineAdminError && e.code === 'E_RATE_LIMITED') {
    return errorResponse(503, 'E_RATE_LIMITED', 'the Engine rate-limited the token mint; retry later', {
      headers: retryAfterHeader(e.retryAfterMs),
    })
  }
  return errorResponse(502, 'E_ENGINE', 'could not obtain an Engine token')
}
