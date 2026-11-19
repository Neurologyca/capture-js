/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




import { conflictFrom, ProtocolConflictError } from '../engine2/conflict'
import { HttpError } from '../engine2/transport'
import {
  CaptureDiscardedError, CaptureOutOfOrderError, PositionBusyError, ReplayPipelineError, UserBlockedError, UserGoneError,
} from '../engine2/errors'
import type { SendOutcome } from '../engine2/stepBatcher'
import type { ProtocolError } from '../engine2/types'


export const ENGINE_P3_REASONS = ['POSITION_RESERVED', 'CAPTURE_DISCARDED', 'CAPTURE_OUT_OF_ORDER'] as const

export function mapConflict(c: ProtocolConflictError, engineP3: boolean): Error {
  if (!engineP3) return c
  switch (c.reason) {
    case 'POSITION_RESERVED':
      return new PositionBusyError(`the Engine answered 409 POSITION_RESERVED: ${c.message}. The processor never sends discardPending.`, c.conflict.holder)
    case 'CAPTURE_DISCARDED':
      return new CaptureDiscardedError(`the recording was discarded (409 CAPTURE_DISCARDED): ${c.message}. Do not retry; the video can be deleted.`, c.conflict.captureId)
    case 'CAPTURE_OUT_OF_ORDER':
      return new CaptureOutOfOrderError(`a later session is already computed (409 CAPTURE_OUT_OF_ORDER): ${c.message}. Do not retry.`, c.conflict.capturedAt, c.conflict.latestAnalysedAt)
    default:
      return c
  }
}








export function cancelRefusal(c: { reason: string | null; status?: number | null }): Error | null {
  if (c.status === 403) return byStatus(403)
  if (c.status === 404) return byStatus(404)
  if (c.reason === 'http_403' || c.reason === 'USER_BLOCKED') return byStatus(403)
  if (c.reason === 'http_404') return byStatus(404)
  return null
}

function byStatus(status: number | undefined): Error | null {
  if (status === 403) return new UserBlockedError('the Engine answered 403 (USER_BLOCKED, told by status only): do not retry.')
  
  if (status === 404) return new UserGoneError('the Engine answered 404 (told by status only): the user or the protocol position was not found, for example a deleted user or a mistyped id.')
  return null
}


export function mapSetupError(e: unknown, engineP3: boolean): unknown {
  if (e instanceof ProtocolConflictError) return mapConflict(e, engineP3)
  if (e instanceof HttpError) return byStatus(e.status) ?? e
  return e
}



export function mapPipelineError(err: ProtocolError, last: SendOutcome | null, engineP3: boolean): Error {
  if (err.code === 'E_CONFLICT') {
    
    
    
    const own = conflictFrom(err.conflict?.raw)?.error ?? null
    const c = own ?? (last && !last.ok && last.kind === 'conflict' ? last.conflict : null)
    if (c) return mapConflict(c, engineP3)
  }
  if (err.code === 'E_UPLOAD_FAILED' && last && !last.ok && last.kind === 'terminal') {
    const user = byStatus(last.status)
    if (user) return user
  }
  return new ReplayPipelineError(err)
}
