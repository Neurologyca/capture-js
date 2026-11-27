/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





import type { PositionHolder } from './errors'
import type { ProtocolError } from './types'










export const CONFLICT_REASONS = [
  'SESSION_ABANDONED',
  'POSITION_ALREADY_COMPLETED',
  'MECHANIC_EXPIRED',
  'MECHANIC_NOT_YET_AVAILABLE',
  'MUST_START_AT_FIRST_POSITION',
  
  
  
  
  
  
  
  
  
  
  
  
  'PROTOCOL_DEPRECATED',
  
  
  
  
  
  
  'POSITION_RESERVED',
  'CAPTURE_DISCARDED',
  'CAPTURE_OUT_OF_ORDER',
  
  
  
  
  
  'PROTOCOL_NOT_ANALYSED',
  
  
  
  'CAPTURE_CANCELLED',
  
  
  
  
  'ATTEMPT_COMPLETE',
] as const
export type ConflictReason = (typeof CONFLICT_REASONS)[number]










export type ConflictRule =
  | 'date_window' | 'time_of_day' | 'spacing' | 'start_order' | 'start_weekday'



export const CONFLICT_WARNINGS = [
  'conflict.unknown-reason', 'conflict.ambiguous-goto', 'conflict.earliestAt-assumed-utc',
] as const
export type ConflictWarning = (typeof CONFLICT_WARNINGS)[number]





export interface ConflictDetail {
  
  
  reason: ConflictReason | (string & {})
  
  
  
  
  
  
  expired: boolean | null
  
  
  goToPosition: { protocolMechanicId: string; order: number } | null
  
  
  earliestAt: Date | null
  
  expected: { step: number; order: number } | null
  
  rule: ConflictRule | (string & {}) | null
  
  hint: string | null
  
  
  
  holder: PositionHolder | null
  captureId: string | null
  capturedAt: number | null
  latestAnalysedAt: number | null
  
  raw: unknown
}




export class ProtocolConflictError extends Error implements ProtocolError {
  readonly code = 'E_CONFLICT' as const
  
  readonly recoverable = false as const
  readonly reason: ConflictReason | (string & {})
  readonly conflict: ConflictDetail
  readonly stepOrder?: number
  
  
  constructor(
    reason: ConflictReason | (string & {}),
    message: string,
    expired: boolean | null,
    goToPosition: { protocolMechanicId: string; order: number } | null,
    earliestAt: Date | null,
    expected: { step: number; order: number } | null,
    rule: ConflictRule | (string & {}) | null,
    hint: string | null,
    raw: unknown,
  ) {
    super(message)
    this.name = 'ProtocolConflictError'
    Object.setPrototypeOf(this, ProtocolConflictError.prototype)
    this.reason = reason
    const body = isRecord(raw) ? raw : {}
    this.conflict = {
      reason, expired, goToPosition, earliestAt, expected, rule, hint,
      holder: holderFrom(raw), captureId: str(body.captureId), capturedAt: num(body.capturedAt),
      latestAnalysedAt: num(body.latestAnalysedAt), raw,
    }
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

/** @internal */
export function holderFrom(raw: unknown): PositionHolder | null {
  if (!isRecord(raw) || !isRecord(raw.holder) || Object.keys(raw.holder).length === 0) return null
  const h = raw.holder
  return {
    captureId: str(h.captureId), deferred: bool(h.deferred), finished: bool(h.finished),
    receivingPackets: bool(h.receivingPackets), capturedAt: num(h.capturedAt), recordingEndedAt: num(h.recordingEndedAt),
  }
}

/** @internal */
export function conflictDetail(c: ProtocolConflictError): ConflictDetail {
  return c.conflict
}

function position(v: unknown): { protocolMechanicId: string; order: number } | null {
  if (!isRecord(v)) return null
  const id = v.protocolMechanicId, order = v.order
  return typeof id === 'string' && typeof order === 'number' ? { protocolMechanicId: id, order } : null
}



export function conflictFrom(
  body: unknown,
): { error: ProtocolConflictError; warnings: ConflictWarning[] } | null {
  if (!isRecord(body)) return null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const reason = typeof body.reason === 'string' && body.reason !== ''
    ? body.reason
    : typeof body.reasonCode === 'string' ? body.reasonCode : ''
  if (reason === '') return null

  const warnings: ConflictWarning[] = []
  if (!(CONFLICT_REASONS as readonly string[]).includes(reason)) warnings.push('conflict.unknown-reason')

  const next = position(body.nextPosition)
  const goTo = position(body.goTo)
  if (next && goTo && (next.protocolMechanicId !== goTo.protocolMechanicId || next.order !== goTo.order)) {
    warnings.push('conflict.ambiguous-goto')
  }

  
  
  
  
  
  
  
  
  
  const earliestAtRaw = typeof body.earliestAt === 'string' ? body.earliestAt : null
  const hasTime = earliestAtRaw !== null && /T\d/.test(earliestAtRaw)
  const hasZone = earliestAtRaw !== null && /Z$|[+-]\d{2}:?\d{2}$/i.test(earliestAtRaw)
  const earliestAtAssumedUtc = hasTime && !hasZone
  if (earliestAtAssumedUtc) warnings.push('conflict.earliestAt-assumed-utc')
  const at = earliestAtRaw ? new Date(earliestAtAssumedUtc ? `${earliestAtRaw}Z` : earliestAtRaw) : null
  const exp = isRecord(body.expected) ? body.expected : null
  const kpn = exp && isRecord(exp.kpnfile) ? exp.kpnfile : null

  return {
    error: new ProtocolConflictError(
      reason,
      typeof body.message === 'string' ? body.message : `Engine conflict: ${reason}`,
      typeof body.expired === 'boolean' ? body.expired : null,
      next ?? goTo,
      at && !Number.isNaN(at.getTime()) ? at : null,
      exp && typeof exp.step === 'number' && kpn && typeof kpn.order === 'number'
        ? { step: exp.step, order: kpn.order }
        : null,
      typeof body.rule === 'string' ? body.rule : null,
      typeof body.hint === 'string' ? body.hint : null,
      body,
    ),
    warnings,
  }
}
