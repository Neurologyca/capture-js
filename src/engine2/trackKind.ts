/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


export function trackKind(detail: unknown): string | null {
  if (detail !== null && typeof detail === 'object' && 'kind' in detail) {
    const k = (detail as { kind: unknown }).kind
    if (typeof k === 'string') return k
  }
  return null
}
