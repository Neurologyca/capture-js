/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { mintCaptureId } from '../engine2/captureId'
import type { ProtocolWarningEvent } from '../engine2/types'
import { messageKeyFor, startupText } from './messages'
import {
  STARTUP_STAGES, STARTUP_STAGE_PENDINGS, STARTUP_STAGE_STATUSES, STARTUP_SUB_STAGES,
  type StartupFailReason, type StartupLocale, type StartupMessageKey, type StartupStage, type StartupStageEvent,
  type StartupStagePending, type StartupStageRecord, type StartupStageStatus, type StartupSubStage,
} from './types'

type Source = 'cache' | 'network' | 'unknown'
type Sample = { t: number; bytes: number }
type Aggregate = { bytes: number | null; total: number | null; source: Source }

interface StageState {
  status: StartupStageStatus
  reason: StartupFailReason | null
  blocker: string | null
  startedAt: number | null
  endedMs: number | null
  samples: Sample[]
}


interface SubState {
  status: StartupStageStatus
  reason: StartupFailReason | null
  blocker: string | null
  pending: StartupStagePending | null
  ms: number | null
  bytes: number | null
  total: number | null
  source: Source
  samples: Sample[]
}

type ParentStage = 'face-model' | 'speech'

const TERMINAL: ReadonlySet<StartupStageStatus> = new Set(['done', 'failed', 'skipped'])
const OPEN: ReadonlySet<StartupStageStatus> = new Set(['pending', 'running', 'stalled'])

const SIGNS_OF_LIFE: ReadonlySet<string> = new Set(['running', 'pending', 'stalled', 'done'])
const toMb = (bytes: number | null): number | null => (bytes === null ? null : Math.round(bytes / 1_000_000))



const PARENT_OF: Readonly<Record<StartupSubStage, ParentStage>> = {
  'vision-runtime': 'face-model', 'face-asset': 'face-model', 'vision-create': 'face-model',
  'stt-library': 'speech', 'stt-weights': 'speech', 'stt-runtime': 'speech', 'stt-session': 'speech', vad: 'speech',
}


const BYTE_CHILDREN: Readonly<Record<ParentStage, readonly StartupSubStage[]>> = {
  'face-model': ['face-asset'],
  speech: ['stt-weights', 'stt-runtime'],
}
const FAIL_REASONS: ReadonlySet<string> = new Set(['timeout', 'aborted', 'network', 'integrity', 'error'])
const SOURCES: ReadonlySet<string> = new Set(['cache', 'network', 'unknown'])

const RATE_WINDOW_MS = 2_000
const MAX_TIMEOUT_MS = 2_147_483_647


export const KODEC_DEFAULT_STALL_MS = 20_000

const isParent = (s: StartupStage): s is ParentStage => s === 'face-model' || s === 'speech'
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export interface StartupTrackerDeps {
  startupId?: string
  
  kind: StartupStageEvent['kind']
  now: () => number
  locale: StartupLocale
  messages: Partial<Record<StartupMessageKey, string>>
  onStartupStage?: (e: StartupStageEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  
  
  stallMs: { speech: number | null; vision: number | null }
  
  
  
  synthesizeSpeech?: boolean
}




export class StartupTracker {
  readonly startupId: string
  private readonly states = new Map<StartupStage, StageState>()
  private readonly subs = new Map<StartupSubStage, SubState>()
  
  private readonly stalledBy = new Map<ParentStage, StartupSubStage>()
  
  
  private readonly stallInForce: { speech: number | null; vision: number | null } = { speech: null, vision: null }
  
  private stallWarningsMuted = false
  
  
  private readonly quiet = new Set<StartupStage>()
  
  private readonly failKey = new Map<StartupStage, StartupMessageKey>()

  constructor(private readonly deps: StartupTrackerDeps) {
    this.startupId = deps.startupId ?? mintCaptureId()
    for (const s of STARTUP_STAGES) {
      this.states.set(s, { status: 'pending', reason: null, blocker: null, startedAt: null, endedMs: null, samples: [] })
    }
  }

  running(stage: StartupStage): void {
    const st = this.states.get(stage)!
    if (st.status !== 'pending') return
    st.status = 'running'
    st.startedAt = this.deps.now()
    this.emit(stage)
    
    if (isParent(stage)) this.restall(stage, null)
  }

  done(stage: StartupStage): void { this.end(stage, 'done', null, null) }
  
  
  
  failed(stage: StartupStage, reason: StartupFailReason, opts: { quiet?: boolean; key?: StartupMessageKey } = {}): void {
    const terminal = TERMINAL.has(this.states.get(stage)!.status)
    if (opts.quiet === true && !terminal) this.quiet.add(stage)
    if (opts.key !== undefined && !terminal) this.failKey.set(stage, opts.key)
    this.end(stage, 'failed', reason, null)
  }
  skipped(stage: StartupStage, blocker: string): void { this.end(stage, 'skipped', null, blocker) }

  status(stage: StartupStage): StartupStageStatus { return this.states.get(stage)!.status }

  
  
  noteStallInForce(phase: 'speech' | 'vision', ms: number | null): void { this.stallInForce[phase] = ms }

  
  muteStallWarnings(on: boolean): void { this.stallWarningsMuted = on }

  
  
  loadStage(detail: unknown): void {
    if (detail === null || typeof detail !== 'object') return
    const d = detail as Record<string, unknown>
    const status = d.status
    if (typeof status !== 'string' || !(STARTUP_STAGE_STATUSES as readonly string[]).includes(status)) return
    
    
    if (d.stage === 'face-model') {
      if (status === 'running') this.running('face-model')
      return
    }
    const stage = d.stage as StartupSubStage
    if (typeof stage !== 'string' || !(STARTUP_SUB_STAGES as readonly string[]).includes(stage)) return
    const parent = PARENT_OF[stage]
    if (TERMINAL.has(this.states.get(parent)!.status)) return   
    if (parent === 'speech' && this.deps.synthesizeSpeech === true && SIGNS_OF_LIFE.has(status)) this.running('speech')
    const now = this.deps.now()
    const before = this.aggregate(parent)
    const prev = this.subs.get(stage)
    const reason = strOrNull(d.reason)
    const pending = strOrNull(d.pending)
    const sub: SubState = {
      status: status as StartupStageStatus,
      reason: status === 'failed' && reason !== null && FAIL_REASONS.has(reason) ? reason as StartupFailReason : status === 'failed' ? 'error' : null,
      blocker: status === 'skipped' ? strOrNull(d.blocker) ?? 'unknown' : null,
      pending: status === 'pending' && pending !== null && (STARTUP_STAGE_PENDINGS as readonly string[]).includes(pending)
        ? pending as StartupStagePending : null,
      ms: numOrNull(d.ms),
      bytes: numOrNull(d.bytes),
      total: numOrNull(d.total),
      source: typeof d.source === 'string' && SOURCES.has(d.source) ? d.source as Source : 'unknown',
      samples: prev?.samples ?? [],
    }
    
    
    
    
    if (prev && TERMINAL.has(prev.status) && prev.status === sub.status && prev.reason === sub.reason && prev.blocker === sub.blocker) return
    if (sub.bytes !== null) this.sample(sub.samples, now, sub.bytes)
    this.subs.set(stage, sub)
    this.emitSub(stage)
    this.rollUp(parent, stage, before)
  }

  records(): StartupStageRecord[] {
    const out: StartupStageRecord[] = []
    for (const stage of STARTUP_STAGES) {
      const st = this.states.get(stage)!
      const agg = this.aggregate(stage)
      out.push({
        stage, parent: null, status: st.status, reason: st.reason, blocker: st.blocker, pending: null,
        ms: this.elapsed(st), bytes: agg.bytes, total: agg.total, source: agg.source,
      })
      for (const s of STARTUP_SUB_STAGES) {
        const sub = this.subs.get(s)
        if (!sub || PARENT_OF[s] !== stage) continue
        out.push({
          stage: s, parent: stage, status: sub.status, reason: sub.reason, blocker: sub.blocker, pending: sub.pending,
          ms: sub.ms, bytes: sub.bytes, total: sub.total, source: sub.source,
        })
      }
    }
    return out
  }

  text(key: StartupMessageKey): string { return this.textFor(key, 'speech') }

  
  private sourceKind: 'webcam' | 'media' = 'webcam'
  noteSource(kind: 'webcam' | 'media'): void { this.sourceKind = kind }

  
  private textFor(key: StartupMessageKey, stage: ParentStage): string {
    const { bytes, total } = this.aggregate(stage)
    return startupText(key, this.deps.locale, this.deps.messages, { loadedMb: toMb(bytes), totalMb: toMb(total) })
  }

  
  close(): void {}

  private end(stage: StartupStage, status: StartupStageStatus, reason: StartupFailReason | null, blocker: string | null): void {
    const st = this.states.get(stage)!
    if (TERMINAL.has(st.status)) return
    
    st.endedMs = this.elapsed(st)
    st.status = status
    st.reason = reason
    st.blocker = blocker
    if (isParent(stage)) {
      this.stalledBy.delete(stage)
      
      
      for (const s of STARTUP_SUB_STAGES) {
        const sub = this.subs.get(s)
        if (!sub || PARENT_OF[s] !== stage || !OPEN.has(sub.status)) continue
        sub.status = status; sub.reason = reason; sub.blocker = blocker; sub.pending = null
        this.emitSub(s)
      }
    }
    this.emit(stage)
  }

  
  
  private rollUp(parent: ParentStage, trigger: StartupSubStage, before: Aggregate): void {
    const st = this.states.get(parent)!
    const after = this.aggregate(parent)
    if (after.bytes !== null && after.bytes !== before.bytes) this.sample(st.samples, this.deps.now(), after.bytes)
    const changed = after.bytes !== before.bytes || after.total !== before.total || after.source !== before.source
    if (st.status !== 'running' && st.status !== 'stalled') return
    if (!this.restall(parent, trigger) && changed) this.emit(parent)
  }

  
  private restall(parent: ParentStage, trigger: StartupSubStage | null): boolean {
    const st = this.states.get(parent)!
    if (st.status !== 'running' && st.status !== 'stalled') return false
    const stalled = STARTUP_SUB_STAGES.filter((s) => PARENT_OF[s] === parent && this.isStalled(s))
    if (stalled.length > 0 && st.status === 'running') {
      st.status = 'stalled'
      const opener = trigger !== null && stalled.includes(trigger) ? trigger : stalled[0]
      this.stalledBy.set(parent, opener)
      this.emit(parent)
      this.warnStalled(parent, opener)
      return true
    }
    if (stalled.length === 0 && st.status === 'stalled') {
      
      
      if (trigger !== null && this.subs.get(trigger)?.status === 'failed') return false
      st.status = 'running'
      this.stalledBy.delete(parent)
      this.emit(parent)
      return true
    }
    return false
  }

  
  
  private isStalled(s: StartupSubStage): boolean {
    const sub = this.subs.get(s)
    if (!sub || sub.status !== 'stalled') return false
    return !(sub.bytes !== null && sub.total !== null && sub.bytes === sub.total)
  }

  private warnStalled(parent: ParentStage, subStage: StartupSubStage): void {
    const phase = parent === 'speech' ? 'speech' : 'vision'
    const ms = this.deps.stallMs[phase]
    const cb = this.deps.onWarning
    if (ms === null || !cb || this.stallWarningsMuted) return
    const sub = this.subs.get(subStage)
    const key: StartupMessageKey = parent === 'speech' ? 'speech.stalled' : 'face-model.stalled'
    
    const quoted = Math.min(this.stallInForce[phase] ?? ms, MAX_TIMEOUT_MS)
    const warning: ProtocolWarningEvent = {
      code: 'startup.stalled', stage: parent, subStage,
      message: `kodec marked ${subStage} stalled: no progress for ${quoted} ms `
        + `(${sub?.bytes ?? 'unknown'} of ${sub?.total ?? 'unknown'} bytes loaded)`,
      messageKey: key, userMessage: this.textFor(key, parent),
    }
    try { cb(warning) } catch {   }
  }

  private elapsed(st: StageState): number | null {
    if (st.endedMs !== null) return st.endedMs
    return st.startedAt === null ? null : Math.max(0, this.deps.now() - st.startedAt)
  }

  
  
  private aggregate(stage: StartupStage): Aggregate {
    if (!isParent(stage)) return { bytes: null, total: null, source: 'unknown' }
    let bytes: number | null = null
    let total: number | null = 0
    const seen: SubState[] = []
    for (const s of BYTE_CHILDREN[stage]) {
      const sub = this.subs.get(s)
      if (!sub || (sub.bytes === null && sub.total === null && sub.source === 'unknown')) continue
      seen.push(sub)
      if (sub.bytes !== null) bytes = (bytes ?? 0) + sub.bytes
      total = total !== null && sub.total !== null ? total + sub.total : null
    }
    const source: Source = seen.some((s) => s.source === 'network') ? 'network'
      : seen.length > 0 && seen.every((s) => s.source === 'cache') ? 'cache' : 'unknown'
    return { bytes, total: seen.length === 0 ? null : total, source }
  }

  private sample(samples: Sample[], t: number, bytes: number): void {
    samples.push({ t, bytes })
    while (samples.length > 0 && samples[0].t < t - RATE_WINDOW_MS) samples.shift()
  }

  
  private rate(samples: Sample[]): number | null {
    const from = this.deps.now() - RATE_WINDOW_MS
    const inWindow = samples.filter((s) => s.t >= from)
    if (inWindow.length < 2) return null
    const first = inWindow[0]
    const last = inWindow[inWindow.length - 1]
    const secs = (last.t - first.t) / 1000
    const delta = last.bytes - first.bytes
    return secs > 0 && delta >= 0 ? delta / secs : null
  }

  private emit(stage: StartupStage): void {
    const cb = this.deps.onStartupStage
    if (!cb) return
    const st = this.states.get(stage)!
    const { bytes, total, source } = this.aggregate(stage)
    const key = this.quiet.has(stage) ? null
      : (st.status === 'failed' ? this.failKey.get(stage) : undefined) ?? messageKeyFor(stage, st.status, st.reason, st.blocker, source, this.deps.kind, this.sourceKind)
    const event: StartupStageEvent = {
      startupId: this.startupId, kind: this.deps.kind, stage, parent: null, status: st.status, reason: st.reason, blocker: st.blocker, pending: null,
      ms: this.elapsed(st) ?? 0, bytes, total, bytesPerSec: this.rate(st.samples), source,
      messageKey: key,
      userMessage: key === null ? null : startupText(key, this.deps.locale, this.deps.messages, { loadedMb: toMb(bytes), totalMb: toMb(total) }),
    }
    try { cb(event) } catch {   }
  }

  private emitSub(stage: StartupSubStage): void {
    const cb = this.deps.onStartupStage
    const sub = this.subs.get(stage)
    if (!cb || !sub) return
    const event: StartupStageEvent = {
      startupId: this.startupId, kind: this.deps.kind, stage, parent: PARENT_OF[stage], status: sub.status, reason: sub.reason, blocker: sub.blocker,
      pending: sub.pending, ms: sub.ms, bytes: sub.bytes, total: sub.total, bytesPerSec: this.rate(sub.samples), source: sub.source,
      messageKey: null, userMessage: null,
    }
    try { cb(event) } catch {   }
  }
}
