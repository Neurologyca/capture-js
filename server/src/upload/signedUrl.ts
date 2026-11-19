/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




const enc = new TextEncoder()

export const EXP = /^[1-9]\d{0,15}$/



const KEY_CACHE_MAX = 8
type HmacKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>
const keys = new Map<string, Promise<HmacKey>>()
function keyOf(secret: string): Promise<HmacKey> {
  const hit = keys.get(secret)
  if (hit !== undefined) return hit
  const p = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  p.catch(() => { if (keys.get(secret) === p) keys.delete(secret) })
  if (keys.size >= KEY_CACHE_MAX) keys.delete(keys.keys().next().value as string)
  keys.set(secret, p)
  return p
}

async function mac(secret: string, captureId: string, exp: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(secret), enc.encode(`video.${captureId}.${exp}`)))
  let bin = ''
  for (const b of sig) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function signVideo(secret: string, captureId: string, exp: string): Promise<string> {
  return mac(secret, captureId, exp)
}




export async function checkVideo(secret: string, captureId: string, exp: string | null, sig: string | null, now: number): Promise<boolean> {
  if (exp === null || sig === null || !EXP.test(exp) || !(Number(exp) > now)) return false
  const want = await mac(secret, captureId, exp)
  if (want.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
