/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */









 
export const DEFAULT_IN_PROGRESS_RETRY_MS = 30_000




export const IN_PROGRESS_MIN_WAIT_MS = 1_000






export const IN_PROGRESS_MIN_ASK_MS = 10_000

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)



export function readAnalysisInProgress(
  status: number, body: unknown, retryAfterHeaderMs: number | null,
): { retryAfterMs: number | null } | null {
  if (status !== 202 || !isRecord(body) || body.reason !== 'ANALYSIS_IN_PROGRESS') return null
  const s = body.retryAfterSeconds
  if (typeof s === 'number' && s >= 0 && Number.isFinite(s * 1000)) return { retryAfterMs: s * 1000 }
  return { retryAfterMs: retryAfterHeaderMs }
}
