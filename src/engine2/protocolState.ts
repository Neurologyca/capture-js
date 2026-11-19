/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { Availability, PositionState, SessionAttempt } from './types'























export const TERMINAL_ATTEMPT_STATUSES = new Set(['completed', 'abandoned', 'incomplete', 'invalid', 'superseded'])

















export function computeAvailability(input: {
  cadenceSeconds: number | null
  lastCompletedAt: Date | null
  openAttemptSince: Date | null
  allPositionsDone: boolean
  now: Date | null
}): Availability {
  if (input.allPositionsDone) return { canCapture: false, reason: 'complete' }
  if (input.openAttemptSince) return { canCapture: false, reason: 'dirty', since: input.openAttemptSince }
  if (!input.cadenceSeconds) return { canCapture: true }
  if (!input.lastCompletedAt) return { canCapture: true }
  if (!input.now) return { canCapture: false, reason: 'cadence-unknown' }
  const availableAt = new Date(input.lastCompletedAt.getTime() + input.cadenceSeconds * 1000)
  return input.now >= availableAt ? { canCapture: true } : { canCapture: false, reason: 'cadence', availableAt }
}





















export async function resolveCadenceAnchor(
  transport: { getSessions(up: string, pm: string): Promise<SessionAttempt[]> },
  up: string,
  positions: PositionState[],
  targetPosition: number | null,
): Promise<{ lastCompletedAt: Date | null; openAttemptSince: Date | null; unknown: boolean }> {
  
  
  
  if (targetPosition === 1) return { lastCompletedAt: null, openAttemptSince: null, unknown: false }

  
  
  
  if (targetPosition == null) return { lastCompletedAt: null, openAttemptSince: null, unknown: true }

  const previous = positions.find((p) => p.position === targetPosition - 1)
  
  
  
  
  if (!previous) return { lastCompletedAt: null, openAttemptSince: null, unknown: true }
  
  
  if (!previous.completed) return { lastCompletedAt: null, openAttemptSince: null, unknown: false }

  const attempts = await transport.getSessions(up, previous.protocolMechanicId)

  let lastCompletedAt: Date | null = null
  const completedAttempts = attempts.filter((a) => a.status === 'completed')
  if (completedAttempts.length > 0) {
    const latest = completedAttempts.reduce((m, a) => (a.createdAt > m.createdAt ? a : m))
    const d = new Date(latest.createdAt)
    if (!Number.isNaN(d.getTime())) lastCompletedAt = d
  }
  
  
  if (lastCompletedAt == null) return { lastCompletedAt: null, openAttemptSince: null, unknown: true }

  
  
  
  let openAttemptSince: Date | null = null
  const open = attempts.find((a) => !TERMINAL_ATTEMPT_STATUSES.has(a.status))
  if (open) {
    const d = new Date(open.createdAt)
    if (!Number.isNaN(d.getTime())) openAttemptSince = d
  }

  return { lastCompletedAt, openAttemptSince, unknown: false }
}
