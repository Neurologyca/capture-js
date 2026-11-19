/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { CadenceError } from './errors'
import { computeAvailability, resolveCadenceAnchor } from './protocolState'
import type { Engine2Transport } from './transport'
import type { PositionState, ProtocolPlan } from './types'











export async function assertCadenceDue(
  t: Pick<Engine2Transport, 'getProtocol' | 'getSessions' | 'lastServerDate'>,
  up: string,
  pm: string,
  plan: Pick<ProtocolPlan, 'timeBetweenSessionsSeconds' | 'position'>,
  opts: { dangerouslyIgnoreCadence?: boolean },
): Promise<void> {
  if (!opts.dangerouslyIgnoreCadence && plan.timeBetweenSessionsSeconds) {
    let lastCompletedAt: Date | null
    try {
      
      
      
      
      
      const protocol = await t.getProtocol(up)
      const positions: PositionState[] = protocol.mechanics.map((m) => ({
        protocolMechanicId: m.protocolMechanicId,
        position: m.order,
        mechanicName: m.mechanicName,
        completed: m.completed,
      }))
      const anchor = await resolveCadenceAnchor(t, up, positions, plan.position)
      if (anchor.unknown) {
        
        
        
        
        
        throw new CadenceError(
          'E_CADENCE_UNKNOWN',
          `could not determine when the previous position last completed, so the cadence for ${pm} ` +
          'cannot be verified: the checklist or session data for the previous position is missing or contradictory',
          null,
        )
      }
      lastCompletedAt = anchor.lastCompletedAt
    } catch (e) {
      
      
      if (e instanceof CadenceError) throw e
      
      
      
      throw new CadenceError(
        'E_CADENCE_UNKNOWN',
        `could not determine when the previous position last completed, so the cadence for ${pm} ` +
        `cannot be verified: ${String(e)}`,
        null,
      )
    }
    const availability = computeAvailability({
      cadenceSeconds: plan.timeBetweenSessionsSeconds,
      lastCompletedAt,
      
      
      
      openAttemptSince: null,
      allPositionsDone: false,
      now: t.lastServerDate,
    })
    if (!availability.canCapture) {
      if (availability.reason === 'cadence') {
        throw new CadenceError(
          'E_CADENCE_BLOCKED',
          `position ${pm} is not due yet — available at ${availability.availableAt.toISOString()}`,
          availability.availableAt,
        )
      }
      
      
      throw new CadenceError(
        'E_CADENCE_UNKNOWN',
        `the server clock is unavailable, so the cadence for ${pm} cannot be verified`,
        null,
      )
    }
  }
}
