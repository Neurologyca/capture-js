/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






export type ProcessorPurpose = 'webhook' | 'token'

/**
 * Remembers the nonces of accepted signatures for at least NONCE_TTL_MS (600 000 ms, twice the ±300 s window).
 *
 * `seen(nonce, now)` must CHECK AND RECORD IN ONE ATOMIC STEP: it answers `true` if the nonce was already recorded
 * within the ttl, and otherwise records it and answers `false`. A store that reads first and writes afterwards
 * ("GET, then SET") lets two copies of the same request arrive together, both read "absent", and both be accepted:
 * the replay protection is gone exactly when an attacker races it. Use the storage's own record-if-absent:
 *
 * ```ts
 * // Redis: SET NX with an expiry. OK = newly recorded; null = already there.
 * const redisNonces: NonceStore = {
 *   async seen(nonce) { return (await redis.set(`nonce:${nonce}`, '1', { NX: true, PX: 600_000 })) === null },
 * }
 * // SQL: a primary key on `nonce` and INSERT … ON CONFLICT DO NOTHING; zero rows inserted = already there.
 * //   INSERT INTO nonces (nonce, at) VALUES ($1, $2) ON CONFLICT (nonce) DO NOTHING
 * // (purge rows older than 600 000 ms separately; never purge younger ones.)
 * ```
 *
 * `memoryNonceStore` is atomic because its `seen` is synchronous; it serves ONE process only.
 */
export interface NonceStore { seen(nonce: string, now: number): Promise<boolean> | boolean }
export type SignatureVerdict =
  | { ok: true }
  | { ok: false; reason: 'missing' | 'malformed' | 'stale' | 'bad-signature' | 'replayed' }

export const CLOCK_TOLERANCE_MS = 300_000
export const NONCE_TTL_MS = 600_000



const HEADER = /^t=(0|[1-9]\d{0,15}),n=([0-9a-f-]{36}),v1=([0-9a-f]{64})$/
const enc = new TextEncoder()



function assertNow(now: unknown, who: string): void {
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    throw new TypeError(`${who}: now must be a finite number (epoch ms), got ${String(now)}`)
  }
}


export function memoryNonceStore(ttlMs: number = NONCE_TTL_MS): NonceStore {
  
  if (!(typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs >= NONCE_TTL_MS)) {
    throw new RangeError(`memoryNonceStore: ttlMs must be a finite number of at least ${NONCE_TTL_MS} (twice the ±${CLOCK_TOLERANCE_MS} ms window)`)
  }
  const m = new Map<string, number>()
  return {
    seen(n, now) {
      assertNow(now, 'memoryNonceStore.seen')
      for (const [k, at] of m) {
        if (now - at > ttlMs) m.delete(k)
        else break
      }
      const at = m.get(n)
      if (at !== undefined && now - at <= ttlMs) return true
      m.delete(n)
      m.set(n, now)
      return false
    },
  }
}

export function isNonceStore(x: unknown): x is NonceStore {
  return x !== null && typeof x === 'object' && typeof (x as NonceStore).seen === 'function'
}



const KEY_CACHE_MAX = 8
type HmacKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>
const keys = new Map<string, Promise<HmacKey>>()
function hmacKey(secret: string): Promise<HmacKey> {
  const hit = keys.get(secret)
  if (hit !== undefined) return hit
  const p = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  p.catch(() => { if (keys.get(secret) === p) keys.delete(secret) })
  if (keys.size >= KEY_CACHE_MAX) keys.delete(keys.keys().next().value as string)
  keys.set(secret, p)
  return p
}

export async function verifyProcessorSignature(
  headers: Headers, rawBody: Uint8Array, secret: string, nonces: NonceStore, now: number, purpose: ProcessorPurpose,
): Promise<SignatureVerdict> {
  assertNow(now, 'verifyProcessorSignature')
  const raw = headers.get('x-neuro-signature')
  if (raw === null) return { ok: false, reason: 'missing' }
  const m = HEADER.exec(raw.trim())
  if (m === null) return { ok: false, reason: 'malformed' }
  const [, t, n, v1] = m
  if (Math.abs(now - Number(t)) > CLOCK_TOLERANCE_MS) return { ok: false, reason: 'stale' }
  
  const prefix = enc.encode(`${purpose}.${t}.${n}.`)
  const data = new Uint8Array(prefix.byteLength + rawBody.byteLength)
  data.set(prefix)
  data.set(rawBody, prefix.byteLength)
  const mac = new Uint8Array(32)
  for (let i = 0; i < 32; i++) mac[i] = parseInt(v1.slice(2 * i, 2 * i + 2), 16)
  const key = await hmacKey(secret)
  
  if (!(await crypto.subtle.verify('HMAC', key, mac, data))) return { ok: false, reason: 'bad-signature' }
  if (await nonces.seen(n, now)) return { ok: false, reason: 'replayed' }
  return { ok: true }
}



const claims = new WeakMap<object, ProcessorPurpose>()
export function claimNonceStore(store: NonceStore, purpose: ProcessorPurpose, who: string): void {
  const prev = claims.get(store)
  if (prev !== undefined && prev !== purpose) {
    throw new TypeError(`${who}: this NonceStore already serves "${prev}"; webhook and token need separate stores (call memoryNonceStore() twice)`)
  }
  claims.set(store, purpose)
}
