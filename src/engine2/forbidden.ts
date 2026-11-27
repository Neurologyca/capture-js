/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






export type RecognizedForbidden = 'token-scope' | 'route-closed'

export function recognizedForbidden(status: number, body: unknown): RecognizedForbidden | null {
  if (status !== 403 || !body || typeof body !== 'object') return null
  const b = body as { reason?: unknown; error?: unknown }
  if (b.reason === 'CAPTURE_TOKEN_SCOPE') return 'token-scope'
  if (b.error && typeof b.error === 'object' && (b.error as { code?: unknown }).code === 'E_ROUTE_CLOSED') return 'route-closed'
  return null
}
