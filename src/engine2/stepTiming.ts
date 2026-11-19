/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { StepDurationError, UnknownOptionError } from './errors'
import type { PlanStep, ProtocolWarningEvent } from './types'









export type StepDurationsMode = 'warn' | 'enforce' | 'off'
export const STEP_DURATION_MODES: readonly StepDurationsMode[] = ['warn', 'enforce', 'off']
 
export type StepDurationsSetting = StepDurationsMode



export const STEP_DURATION_TOLERANCE_MS = 250

export interface StepTiming {
  order: number
  elapsedMs: number
  minMs: number | null           
  maxMs: number | null
  minReached: boolean | null
  maxReached: boolean | null
  remainingMs: number | null     
}




const msOf = (s: unknown): number | null => (typeof s === 'number' && Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : null)

export function stepBounds(step: Pick<PlanStep, 'minTimeSeconds' | 'maxTimeSeconds'>): { minMs: number | null; maxMs: number | null } {
  const minMs = msOf(step.minTimeSeconds), maxMs = msOf(step.maxTimeSeconds)
  if (minMs !== null && maxMs !== null && minMs > maxMs) return { minMs: null, maxMs: null }
  return { minMs, maxMs }
}

export function timingOf(step: PlanStep, elapsedMs: number): StepTiming {
  const { minMs, maxMs } = stepBounds(step)
  const e = Math.max(0, Math.round(elapsedMs))
  return {
    order: step.order, elapsedMs: e, minMs, maxMs,
    minReached: minMs === null ? null : e + STEP_DURATION_TOLERANCE_MS >= minMs,
    maxReached: maxMs === null ? null : e >= maxMs,
    remainingMs: maxMs === null ? null : Math.max(0, maxMs - e),
  }
}


export function emitStepWarning(on: ((w: ProtocolWarningEvent) => void) | undefined, w: ProtocolWarningEvent | null): void {
  if (!w) return
  try { on?.(w) } catch {   }
}
const belowMsg = (where: string, gotMs: number, minMs: number) =>
  `${where}: ${gotMs} ms is below the Engine's minimum of ${minMs} ms for this step (minTimeSeconds)`
const aboveMsg = (where: string, gotMs: number, maxMs: number) =>
  `${where}: ${gotMs} ms is above the Engine's maximum of ${maxMs} ms for this step (maxTimeSeconds)`







export function checkRunDuration(step: PlanStep, durationMs: number, mode: StepDurationsSetting): ProtocolWarningEvent | null {
  if (mode === 'off') return null
  const { minMs, maxMs } = stepBounds(step)
  const where = `step ${step.order}.run()`
  if (minMs !== null && durationMs + STEP_DURATION_TOLERANCE_MS < minMs) {
    if (mode === 'enforce') throw new StepDurationError(belowMsg(where, durationMs, minMs))
    return { code: 'step.duration-below-min', message: belowMsg(where, durationMs, minMs), stepOrder: step.order }
  }
  if (maxMs !== null && durationMs > maxMs + STEP_DURATION_TOLERANCE_MS) {
    if (mode === 'enforce') throw new StepDurationError(aboveMsg(where, durationMs, maxMs))
    return { code: 'step.duration-above-max', message: aboveMsg(where, durationMs, maxMs), stepOrder: step.order }
  }
  return null
}



export function checkEnd(step: PlanStep, elapsedMs: number, mode: StepDurationsSetting): ProtocolWarningEvent | null {
  if (mode === 'off') return null
  const { minMs, maxMs } = stepBounds(step)
  const where = `step ${step.order}.end()`
  const got = Math.max(0, Math.round(elapsedMs))
  if (minMs !== null && got + STEP_DURATION_TOLERANCE_MS < minMs) {
    if (mode === 'enforce') throw new StepDurationError(`${belowMsg(where, got, minMs)}; the step stays open, call end() again later`)
    return { code: 'step.duration-below-min', message: belowMsg(where, got, minMs), stepOrder: step.order }
  }
  if (maxMs !== null && got > maxMs + STEP_DURATION_TOLERANCE_MS) {
    return { code: 'step.duration-above-max', message: aboveMsg(where, got, maxMs), stepOrder: step.order }
  }
  return null
}

export function assertStepDurationsOption(v: unknown, factory: string): void {
  if (v === undefined || (STEP_DURATION_MODES as readonly unknown[]).includes(v)) return
  throw new UnknownOptionError(`${factory}: stepDurations must be 'warn', 'enforce' or 'off'; got ${JSON.stringify(v)}.`)
}
