/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { Engine2Transport } from './transport'
import { openStreamConnection } from './streamConnection'
import type { ProtocolWarningEvent } from './types'

export interface StreamProcessingError {
  category: string; message: string; stepOrder?: number
  
  protocolMechanicId?: string
}
export interface StreamInterpretation {
  interpretation: string
  structured?: unknown
  metadata?: Record<string, unknown>
  stepOrder?: number
  
  
  protocolMechanicId?: string
  raw: unknown
}

/** The state of a user's stored baseline, as `baseline.status` reports it. */
export type BaselineState = 'valid' | 'invalid' | 'expired' | 'missing'

/** `baseline.status`: the state of the stored baseline of the enrolment's user. It comes after every connection of the
 *  stream, reconnections included. It describes the stored baseline, not the last attempt: only with the id of an
 *  attempt is it that attempt's result. */


export interface BaselineStatusEvent {
  /** `null` when it is missing or not one of `BaselineState`. */
  status: BaselineState | null
  /** The id of the attempt that stored this baseline; `null` when there is none or the Engine did not send one. */
  baselineAttemptId: string | null
  /** When the stored baseline was last updated, as the Engine sent it; `null` when absent. Not comparable with the
   *  browser's clock. */
  lastUpdatedAt: string | null
  /** The event's data, untouched. */
  raw: unknown
}

/** `baseline.computed`: a baseline attempt of the user finished computing. It can arrive twice for the same attempt, or
 *  not at all (one published while the stream reconnects is lost): match it by `baselineAttemptId`. */



export interface BaselineComputedEvent {
  /** `null` when it is missing or not `'valid'` / `'invalid'`. */
  status: 'valid' | 'invalid' | null
  /** The attempt's id; `null` when the Engine did not send one. Compare it ignoring case. */
  baselineAttemptId: string | null
  /** When it was computed, as the Engine sent it; `null` when absent. Not comparable with the browser's clock. */
  timestamp: string | null
  /** The event's data, untouched. */
  raw: unknown
}

export interface ProtocolStreamHandlers {
  onConnected: () => void
  onWarning: (w: ProtocolWarningEvent) => void
  onProcessingError: (e: StreamProcessingError) => void
  onInterpretation: (i: StreamInterpretation) => void
  
  
  
  onReconcile: () => void
  onBaselineStatus?: (e: BaselineStatusEvent) => void
  onBaselineComputed?: (e: BaselineComputedEvent) => void
}


export { decodeBaselineStatus, decodeBaselineComputed } from './streamConnection'


export function openProtocolStream(
  transport: Pick<Engine2Transport, 'openRawStream'>,
  up: string,
  h: ProtocolStreamHandlers,
  opts: { _sleep?: (ms: number) => Promise<void> } = {},
): () => void {
  const conn = openStreamConnection(transport, up, opts)
  const detach = conn.attach({ ...h, kind: 'session' })
  return () => { detach(); conn.close() }
}
