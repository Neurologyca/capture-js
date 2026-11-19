/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */










import { TERMINAL_ATTEMPT_STATUSES } from './protocolState'
import { sameCaptureId } from './captureId'
import type { SessionAttempt } from './types'

export type OwnReleaseReason = 'cancelled' | 'nothing-open' | 'not-ours' | 'not-sending' | 'check-failed' | 'cancel-failed'



export interface OwnReleaseError { code: string | null; message: string }
export interface OwnReleaseResult {
  released: boolean
  reason: OwnReleaseReason
  open: { status: string; captureId: string | null } | null
  error: OwnReleaseError | null
}
export type ReleaseTransport = {
  getSessions(up: string, pm: string): Promise<SessionAttempt[]>
  cancelSession(up: string, pm: string, captureId?: string): Promise<{ cancelled: boolean; reason: string | null; status?: number | null }>
}



export const BENIGN_CANCEL_REASONS: ReadonlySet<string> = new Set(['no_open_session', 'POSITION_ALREADY_COMPLETED'])

const errorOf = (e: unknown): OwnReleaseError => {
  const code = (e as { code?: unknown } | null)?.code
  const status = (e as { status?: unknown } | null)?.status
  return {
    code: typeof code === 'string' ? code : typeof status === 'number' ? `http_${status}` : null,
    message: e instanceof Error ? e.message : String(e),
  }
}

export async function releaseIfOwnSending(t: ReleaseTransport, up: string, pm: string, captureId: string): Promise<OwnReleaseResult> {
  let attempts: SessionAttempt[]
  try {
    attempts = await t.getSessions(up, pm)
  } catch (e) {
    
    return { released: false, reason: 'check-failed', open: null, error: errorOf(e) }
  }
  const o = attempts.find((a) => !TERMINAL_ATTEMPT_STATUSES.has(a.status))
  if (!o) return { released: false, reason: 'nothing-open', open: null, error: null }
  const open = { status: o.status, captureId: o.captureId ?? null }
  if (!sameCaptureId(o.captureId, captureId)) return { released: false, reason: 'not-ours', open, error: null }
  if (o.status !== 'sending') return { released: false, reason: 'not-sending', open, error: null }
  try {
    const c = await t.cancelSession(up, pm, captureId)
    if (!c.cancelled) {
      
      if (c.reason === 'other_capture_open') return { released: false, reason: 'not-ours', open, error: null }
      const message = c.reason ?? `status ${c.status ?? 'unknown'}`
      const error = { code: c.reason ?? (typeof c.status === 'number' ? `http_${c.status}` : null), message }
      if (c.reason !== null && BENIGN_CANCEL_REASONS.has(c.reason)) return { released: false, reason: 'nothing-open', open, error }
      return { released: false, reason: 'cancel-failed', open, error }
    }
  } catch (e) {
    return { released: false, reason: 'cancel-failed', open, error: errorOf(e) }
  }
  return { released: true, reason: 'cancelled', open, error: null }
}
