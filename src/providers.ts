/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { EngineToken, TokenProvider } from './types'
import { DEFAULT_TIMEOUT_MS } from './engine2/transport'
import { assertCredentialsOption, credentialsInit } from './credentials'











/** @internal */
export function assertSafeUrl(url: string, label: string): void {
  let parsed: URL | null = null
  try { parsed = new URL(url, 'http://x') } catch {   }
  if (!parsed) throw new Error(`${label} is not a valid URL`)
  
  
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} must be an http(s) or relative URL (got ${parsed.protocol})`)
  }
}










export function urlTokenProvider(
  tokenUrl: string,
  opts: { method?: 'GET' | 'POST'; timeoutMs?: number; credentials?: RequestCredentials } = {},
): TokenProvider {
  assertSafeUrl(tokenUrl, 'tokenUrl')
  assertCredentialsOption(opts.credentials, 'urlTokenProvider')
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  return async () => {
    const ctrl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
    try {
      const res = await fetch(tokenUrl, { method: opts.method ?? 'GET', ...credentialsInit(opts.credentials), signal: ctrl.signal })
      if (!res.ok) throw new Error(`token endpoint responded ${res.status}`)
      return (await res.json()) as EngineToken
    } catch (e) {
      if (timedOut) throw new Error(`token endpoint did not respond within ${timeoutMs} ms`)
      throw e
    } finally {
      clearTimeout(timer)
    }
  }
}
