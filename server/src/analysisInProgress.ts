/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */










const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)



export function readAnalysisInProgress(body: unknown): { retryAfterMs: number | null } | null {
  if (!isRecord(body) || body.code !== 202 || body.reason !== 'ANALYSIS_IN_PROGRESS') return null
  const s = body.retryAfterSeconds
  return { retryAfterMs: typeof s === 'number' && s >= 0 && Number.isFinite(s * 1000) ? s * 1000 : null }
}
