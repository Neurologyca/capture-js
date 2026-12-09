/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame } from '../types'
import type { ResolvedQualityConfig } from './config'
import { QUALITY_FLAGS, type FaceLumaReading, type FrameQualityFlag, type QualityFlag, type QualityValues } from './flags'
import type { FrameShape } from '../engine2/frameShape'
import { measureFrame, PITCH_POSITIVE_IS_UP } from './measure'

/** A change in the set of raised or unevaluated quality flags. Every list follows the order of `QUALITY_FLAGS`. */
export interface QualityFlagsEvent {
  /** The flags raised now. */
  flags: QualityFlag[]
  /** The flags raised by this change. */
  raised: QualityFlag[]
  /** The flags that went from raised to clear with this change (a raised flag that can no longer be evaluated is in `unevaluated`, not here). */
  cleared: QualityFlag[]
  /** The per-frame flags not evaluated now (no frames, no face, no pose, no data). */
  unevaluated: QualityFlag[]
  /** Wall-clock time of the change, in ms since the epoch. */
  atMs: number
  /** The step of the last frame, or `null` outside a step or before any frame. */
  stepOrder: number | null
  /** The last values measured; `null` is not measured. */
  values: QualityValues
}

/** How long one flag was raised. `ms` and `longestMs` are media time for the per-frame flags, wall time for `no-frames` and `hidden`. */
export interface QualityFlagSummary {
  /** Frames received while the flag was raised. */
  frames: number
  /** Total time raised. */
  ms: number
  /** Longest single stretch raised. */
  longestMs: number
}

/** The quality summary of one step. A flag never evaluated in the step is `null`. */
export interface QualityStepSummary {
  stepOrder: number
  frames: number
  unevaluatedMs: number
  byFlag: Record<QualityFlag, QualityFlagSummary | null>
}

/** The quality summary of a capture. A flag never evaluated in it is `null`; frames outside a step count only in the totals. */
export interface QualitySummary {
  frames: number
  /** Wall time (media time in a replay) the per-frame flags could not be evaluated because frames stopped arriving. */
  unevaluatedMs: number
  byFlag: Record<QualityFlag, QualityFlagSummary | null>
  steps: QualityStepSummary[]
}

/** Stop the capture once a flag has been raised for this many ms. */
export type StopOnConfig = Partial<Record<QualityFlag, number>>

 
export interface QualityStop {
  flag: QualityFlag
  ms: number
}

export interface QualityMonitorOptions {
  mode: 'live' | 'replay'
  now: () => number
  onChange?: (e: QualityFlagsEvent) => void
  stopOn?: StopOnConfig | null
  pitchPositiveIsUp?: boolean
   
  startWall?: number | null
   
  onValues?: (values: QualityValues, shape: FrameShape) => void
}

const FRAME_FLAGS: readonly FrameQualityFlag[] = ['no-face', 'head-pose', 'off-center', 'face-small', 'low-light']

const NO_FRAMES_AFTER_MS = 3000

type FlagState = 'clear' | 'active' | 'unevaluated'
type Obs = boolean | null

interface Track {
  state: FlagState
   
  divergeSince: number | null
   
  runSince: number | null
   
  lastObs: Obs | undefined
   
  raisedAt: number
}

class Acc {
  frames = 0
  ms = 0
  longestMs = 0
  run = 0
  evaluated = false
  add(dt: number): void {
    this.ms += dt
    this.run += dt
    if (this.run > this.longestMs) this.longestMs = this.run
  }
  out(): QualityFlagSummary | null {
    return this.evaluated ? { frames: this.frames, ms: this.ms, longestMs: this.longestMs } : null
  }
}

interface Scope {
  frames: number
  unevaluatedMs: number
  byFlag: Record<QualityFlag, Acc>
}

interface Snapshot { active: QualityFlag[]; unevaluated: QualityFlag[] }

const obsOf = (s: FlagState): Obs => (s === 'active' ? true : s === 'clear' ? false : null)
const isFrameFlag = (f: QualityFlag): f is FrameQualityFlag => (FRAME_FLAGS as readonly string[]).includes(f)
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
const NO_VALUES: QualityValues = { pitchDeg: null, yawDeg: null, rollDeg: null, insideRatio: null, faceHeightRatio: null, faceLuma: null }

function newScope(): Scope {
  const byFlag = {} as Record<QualityFlag, Acc>
  for (const f of QUALITY_FLAGS) byFlag[f] = new Acc()
  return { frames: 0, unevaluatedMs: 0, byFlag }
}

 
export class QualityMonitor {
  private readonly cfg: ResolvedQualityConfig
  private readonly live: boolean
  private readonly now: () => number
  private readonly onChange: ((e: QualityFlagsEvent) => void) | undefined
  private readonly onValues: ((values: QualityValues, shape: FrameShape) => void) | undefined
  private readonly stopOn: StopOnConfig | null
  private readonly pitchUp: boolean

  private readonly tracks = {} as Record<FrameQualityFlag, Track>
  private lastTs: number | null = null
  private lastFrameWall: number | null
  private gapOpen = false
  private gapStart = 0
  private lastValues: QualityValues = { ...NO_VALUES }
  private lastStep: number | null = null

  private hidden = false
  private hiddenRaisedWall = 0
  private ended = false
  private noFrames = false
  
  private noFramesAccum = 0
  private noFramesSegStart = 0

  private lastAccountWall: number
  private readonly total: Scope = newScope()
  private readonly steps = new Map<number, Scope>()

  constructor(cfg: ResolvedQualityConfig, o: QualityMonitorOptions) {
    this.cfg = cfg
    this.live = o.mode === 'live'
    this.now = o.now
    this.onChange = o.onChange
    this.onValues = o.onValues
    this.stopOn = o.stopOn ?? null
    this.pitchUp = o.pitchPositiveIsUp ?? PITCH_POSITIVE_IS_UP
    for (const f of FRAME_FLAGS) this.tracks[f] = { state: 'unevaluated', divergeSince: null, runSince: null, lastObs: undefined, raisedAt: 0 }
    this.lastFrameWall = this.live ? (o.startWall ?? null) : null
    this.lastAccountWall = this.now()
    if (this.live) {
      this.total.byFlag.hidden.evaluated = true
      if (this.lastFrameWall !== null) this.total.byFlag['no-frames'].evaluated = true
    }
  }

   
  frame(f: BackendFrame, faceLuma: FaceLumaReading | null, stepOrder: number | null): QualityStop | null {
    this.account()
    const t = f.clientTsMs
    
    if (!Number.isFinite(t)) return null
    const wall = this.now()
    const gapMs = this.cfg.gapMs

    
    if (!this.gapOpen) {
      const mediaGap = this.lastTs !== null && t - this.lastTs > gapMs
      const wallGap = this.live && this.lastFrameWall !== null && this.lastTs !== null && wall - this.lastFrameWall > gapMs
      if (mediaGap || wallGap) this.openGap(this.live ? (this.lastFrameWall ?? wall) : (this.lastTs as number))
    }

    const before = this.snap()
    let dt = 0
    let gapClosed = false
    if (this.gapOpen) {
      const ue = Math.max(0, (this.live ? wall : t) - this.gapStart)
      for (const s of this.scopes(this.lastStep)) s.unevaluatedMs += ue
      this.gapOpen = false
      gapClosed = true
    }
    if (this.live) {
      if (this.lastFrameWall === null) this.total.byFlag['no-frames'].evaluated = true
      this.lastFrameWall = wall
      if (this.noFrames) this.lowerNoFrames()
    }
    if (this.lastTs !== null && t < this.lastTs) {
      
      for (const flag of FRAME_FLAGS) {
        const tr = this.tracks[flag]
        tr.divergeSince = null
        tr.runSince = t
        if (tr.state === 'active') tr.raisedAt = t
      }
    } else if (!gapClosed && this.lastTs !== null) {
      dt = t - this.lastTs
    }

    if (this.lastStep !== null && stepOrder !== this.lastStep) {
      const prev = this.steps.get(this.lastStep)
      if (prev) for (const flag of QUALITY_FLAGS) prev.byFlag[flag].run = 0
    }
    const m = measureFrame(f, faceLuma, this.cfg.thresholds, this.pitchUp)
    
    try { this.onValues?.({ ...m.values }, m.shape) } catch {   }
    this.lastValues = m.values
    this.lastStep = stepOrder
    const scopes = this.scopes(stepOrder)

    for (const flag of FRAME_FLAGS) {
      const o = m.obs[flag]
      if (o !== null) for (const s of scopes) s.byFlag[flag].evaluated = true
      this.evaluate(flag, o, t)
    }

    for (const s of scopes) {
      s.frames++
      for (const flag of QUALITY_FLAGS) {
        if (!this.isActive(flag)) continue
        s.byFlag[flag].frames++
        if (isFrameFlag(flag)) s.byFlag[flag].add(dt)
      }
    }

    this.emit(before, m.values, stepOrder)
    this.lastTs = t
    return this.checkStop(t)
  }

   
  tick(): QualityStop | null {
    if (!this.live) return null
    this.account()
    if (this.lastFrameWall !== null) {
      const w = this.now()
      if (!this.gapOpen && w - this.lastFrameWall > this.cfg.gapMs) this.openGap(this.lastFrameWall)
      if (!this.noFrames && !this.hidden && !this.ended && w - this.lastFrameWall > NO_FRAMES_AFTER_MS) this.raiseNoFrames()
    }
    return this.checkStop(null)
  }

   
  setHidden(hidden: boolean): QualityStop | null {
    if (!this.live || hidden === this.hidden) return null
    this.account()
    const w = this.now()
    if (hidden) {
      const before = this.snap()
      this.hidden = true
      this.hiddenRaisedWall = w
      if (this.noFrames) this.noFramesAccum += w - this.noFramesSegStart
      this.emit(before, this.lastValues, this.lastStep)
      return null
    }
    
    const limit = this.stopOn?.hidden
    const stop: QualityStop | null = limit !== undefined && w - this.hiddenRaisedWall >= limit ? { flag: 'hidden', ms: limit } : null
    
    if (this.lastFrameWall !== null && !this.gapOpen && w - this.lastFrameWall > this.cfg.gapMs) this.openGap(this.lastFrameWall)
    const before = this.snap()
    this.hidden = false
    this.endRun('hidden')
    if (this.lastFrameWall !== null) this.lastFrameWall = w
    if (this.noFrames) this.noFramesSegStart = w
    this.emit(before, this.lastValues, this.lastStep)
    return stop
  }

   
  codecStalled(cause: unknown): void {
    if (!this.live || cause !== 'no-frames') return
    if (this.lastFrameWall === null || this.hidden || this.ended || this.noFrames) return
    this.account()
    this.raiseNoFrames()
  }

   
  sourceEnded(): void {
    this.ended = true
  }

  summary(): QualitySummary {
    this.account()
    const byFlag = (s: Scope): Record<QualityFlag, QualityFlagSummary | null> => {
      const out = {} as Record<QualityFlag, QualityFlagSummary | null>
      for (const f of QUALITY_FLAGS) out[f] = s.byFlag[f].out()
      return out
    }
    
    
    const open = this.live && this.gapOpen ? Math.max(0, this.now() - this.gapStart) : 0
    return {
      frames: this.total.frames,
      unevaluatedMs: this.total.unevaluatedMs + open,
      byFlag: byFlag(this.total),
      steps: [...this.steps].map(([stepOrder, s]) => ({
        stepOrder,
        frames: s.frames,
        unevaluatedMs: s.unevaluatedMs + (stepOrder === this.lastStep ? open : 0),
        byFlag: byFlag(s),
      })),
    }
  }

  private evaluate(flag: FrameQualityFlag, o: Obs, t: number): void {
    const tr = this.tracks[flag]
    if (o !== tr.lastObs) {
      tr.lastObs = o
      tr.runSince = t
    }
    const run = t - (tr.runSince ?? t)
    if (o === true && tr.state !== 'active' && run >= this.cfg.raiseMs) {
      tr.state = 'active'
      tr.raisedAt = t
      tr.divergeSince = null
      return
    }
    if (o === obsOf(tr.state)) {
      tr.divergeSince = null
      return
    }
    if (tr.divergeSince === null) tr.divergeSince = t
    if (t - tr.divergeSince >= this.cfg.clearMs) {
      
      
      const target: FlagState = o === false ? 'clear' : o === null ? 'unevaluated' : tr.state
      if (target !== tr.state) {
        if (tr.state === 'active') this.endRun(flag)
        tr.state = target
        tr.divergeSince = null
      }
    }
  }

  private openGap(start: number): void {
    const before = this.snap()
    for (const flag of FRAME_FLAGS) {
      const tr = this.tracks[flag]
      if (tr.state === 'active') this.endRun(flag)
      tr.state = 'unevaluated'
      tr.divergeSince = null
      tr.runSince = null
      tr.lastObs = undefined
    }
    this.gapOpen = true
    this.gapStart = start
    this.emit(before, this.lastValues, this.lastStep)
  }

  private raiseNoFrames(): void {
    const before = this.snap()
    this.noFrames = true
    this.noFramesAccum = 0
    this.noFramesSegStart = this.now()
    this.emit(before, this.lastValues, this.lastStep)
  }

  private lowerNoFrames(): void {
    this.noFrames = false
    this.endRun('no-frames')
  }

  private checkStop(t: number | null): QualityStop | null {
    if (this.stopOn === null) return null
    const w = this.now()
    for (const flag of QUALITY_FLAGS) {
      const limit = this.stopOn[flag]
      if (limit === undefined || !this.isActive(flag)) continue
      let held: number | null
      if (isFrameFlag(flag)) held = t === null ? null : t - this.tracks[flag].raisedAt
      else if (flag === 'hidden') held = w - this.hiddenRaisedWall
      else held = this.noFramesAccum + (this.hidden ? 0 : w - this.noFramesSegStart)
      if (held !== null && held >= limit) return { flag, ms: limit }
    }
    return null
  }

  
  private account(): void {
    const w = this.now()
    const d = Math.max(0, w - this.lastAccountWall)
    this.lastAccountWall = w
    if (!this.live || d === 0) return
    for (const flag of ['no-frames', 'hidden'] as const) {
      if (!this.isActive(flag)) continue
      for (const s of this.scopes(this.lastStep)) s.byFlag[flag].add(d)
    }
  }

  private scopes(stepOrder: number | null): Scope[] {
    if (stepOrder === null) return [this.total]
    let s = this.steps.get(stepOrder)
    if (!s) {
      s = newScope()
      if (this.live) {
        s.byFlag.hidden.evaluated = true
        s.byFlag['no-frames'].evaluated = this.lastFrameWall !== null
      }
      this.steps.set(stepOrder, s)
    }
    return [this.total, s]
  }

  private endRun(flag: QualityFlag): void {
    this.total.byFlag[flag].run = 0
    for (const s of this.steps.values()) s.byFlag[flag].run = 0
  }

  private isActive(flag: QualityFlag): boolean {
    if (isFrameFlag(flag)) return this.tracks[flag].state === 'active'
    return flag === 'hidden' ? this.hidden : this.noFrames
  }

  private snap(): Snapshot {
    return {
      active: QUALITY_FLAGS.filter(f => this.isActive(f)),
      unevaluated: FRAME_FLAGS.filter(f => this.tracks[f].state === 'unevaluated'),
    }
  }

  private emit(before: Snapshot, values: QualityValues, stepOrder: number | null): void {
    const after = this.snap()
    if (sameList(before.active, after.active) && sameList(before.unevaluated, after.unevaluated)) return
    const e: QualityFlagsEvent = {
      flags: after.active,
      raised: after.active.filter(f => !before.active.includes(f)),
      cleared: before.active.filter(f => !after.active.includes(f) && !after.unevaluated.includes(f)),
      unevaluated: after.unevaluated,
      atMs: this.now(),
      stepOrder,
      values: { ...values },
    }
    try { this.onChange?.(e) } catch {   }
  }
}
