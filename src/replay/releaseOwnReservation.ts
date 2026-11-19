/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





import { assertNoCredentialsInBaseUrl, buildTransport } from '../engine2/clientBasics'
import { releaseIfOwnSending, type OwnReleaseError, type OwnReleaseReason } from '../engine2/ownRelease'
import { CAPTURE_ID_SHAPE, normalizeCaptureId } from '../engine2/captureId'
import { UnknownOptionError } from '../engine2/errors'
import type { Engine2Transport } from '../engine2/transport'
import type { TokenProvider } from '../types'

export interface ReleaseOwnReservationConfig {
  engineBaseUrl: string
  getToken: TokenProvider
  
  
  /** @internal */ _transport?: Engine2Transport
}
export interface ReleaseOwnReservationTarget { userProtocolId: string; protocolMechanicId: string; captureId: string }
export type { OwnReleaseReason, OwnReleaseError }


export interface ReleaseOwnReservationResult { released: boolean; reason: OwnReleaseReason; error: OwnReleaseError | null }

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== ''
export async function releaseOwnReservation(c: ReleaseOwnReservationConfig, t: ReleaseOwnReservationTarget): Promise<ReleaseOwnReservationResult> {
  if (!c || !nonEmpty(c.engineBaseUrl) || typeof c.getToken !== 'function') throw new UnknownOptionError('releaseOwnReservation: engineBaseUrl and getToken are required')
  
  assertNoCredentialsInBaseUrl(c.engineBaseUrl, 'releaseOwnReservation', 'engineBaseUrl')
  if (!t || !nonEmpty(t.userProtocolId) || !nonEmpty(t.protocolMechanicId) || !nonEmpty(t.captureId)) {
    throw new UnknownOptionError('releaseOwnReservation: userProtocolId, protocolMechanicId and captureId are required')
  }
  
  if (!CAPTURE_ID_SHAPE.test(t.captureId)) {
    throw new UnknownOptionError(`releaseOwnReservation: captureId must be a uuid (8-4-4-4-12 hex); got ${JSON.stringify(t.captureId)}.`)
  }
  const transport = buildTransport({ _transport: c._transport, getToken: c.getToken }, c.engineBaseUrl)
  const r = await releaseIfOwnSending(transport, t.userProtocolId, t.protocolMechanicId, normalizeCaptureId(t.captureId))
  return { released: r.released, reason: r.reason, error: r.error }
}
