/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


export function parseRetryAfter(v: string | null, now = Date.now()): number | null {
  if (v === null) return null
  const t = v.trim()
  if (/^\d+$/.test(t)) return Number(t) * 1000
  
  const at = /[A-Za-z]/.test(t) ? Date.parse(t) : NaN
  return Number.isFinite(at) ? Math.max(0, at - now) : null
}
