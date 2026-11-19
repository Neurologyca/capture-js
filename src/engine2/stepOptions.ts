/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { MediaUnknownError, UnknownOptionError } from './errors'
import type { PlanStep } from './types'
import type { StepRunOpts, StepStartOpts } from './protocolSession'









export const START_OPTIONS: Record<keyof StepStartOpts, true> = { mediaPid: true }
export const RUN_OPTIONS: Record<keyof StepRunOpts, true> = { mediaPid: true, durationMs: true }

export function assertKnownStepOptions(opts: unknown, known: Record<string, true>, where: string): void {
  if (opts === undefined) return
  
  
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new UnknownOptionError(`step ${where}: options must be an object, e.g. { mediaPid }; got ${opts === null ? 'null' : Array.isArray(opts) ? 'an array' : typeof opts}.`)
  }
  for (const [key, value] of Object.entries(opts)) {
    if (value === undefined || Object.prototype.hasOwnProperty.call(known, key)) continue
    
    const hint = key === 'mediaId'
      ? ' It is called `mediaPid` here: the `pid` from plan.steps[].media[] (the SDK sends it as `mediaId`).'
      : ` Accepted: ${Object.keys(known).join(', ')}.`
    throw new UnknownOptionError(`step ${where}: unknown option \`${key}\`.${hint}`)
  }
}



export function assertRunDuration(opts: StepRunOpts | undefined, order: number): void {
  if (opts === undefined || typeof opts.durationMs !== 'number' || !Number.isFinite(opts.durationMs) || opts.durationMs <= 0) {
    throw new UnknownOptionError(`step ${order}.run(): durationMs is required, a positive number of milliseconds.`)
  }
}




export function resolveMediaPid(step: PlanStep, declared: unknown): string | null {
  if (declared === undefined || declared === null) return null
  const accepted = [...new Set([
    ...step.media.map((m) => m.pid),
    ...step.phases.map((p) => p.mediaPid).filter((p): p is string => typeof p === 'string'),
  ])]
  if (typeof declared === 'string' && declared !== '' && accepted.includes(declared)) return declared
  const shown = typeof declared === 'string' ? `"${declared}"` : `a ${typeof declared}`
  throw new MediaUnknownError(
    accepted.length === 0
      ? `step ${step.order} (${step.type}) has no media, so it cannot declare mediaPid ${shown}. ` +
        'Declare it on the step that owns the media.'
      : `mediaPid ${shown} is not one of step ${step.order} (${step.type})'s media. Accepted: ${accepted.join(', ')}.`,
  )
}
