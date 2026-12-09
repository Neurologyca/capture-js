/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import {
  CadenceError, CaptureAbortedError, CaptureIdInUseError, CaptureStartError, FlowUnsupportedError, OwnAttemptProcessingError,
  PositionBusyError, SessionDirtyError,
} from '../engine2/errors'
import type { ProtocolWarningEvent } from '../engine2/types'
import { startDiagnosis, type DeviceDiagnosis, type diagnoseDevice, type KodecProbe } from './device'
import { estimateSpeechMs } from './estimate'
import { raceDeadline } from './race'
import { buildStartupReport, startupOutcome } from './report'
import { createStartupReportSender } from './sender'
import { KODEC_DEFAULT_STALL_MS, StartupTracker } from './tracker'
import type {
  CacheState, PartialReason, PreparedBlock, PrepareLevel, ResolvedStartup, StartupFailReason, StartupOutcome, StartupReport, StartupStage,
  StartupRunKind, StartupStageEvent,
} from './types'

/** @internal */
export interface StartupSeams {
  sendBeacon?: (url: string, body: string) => boolean
  fetch?: typeof fetch
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  userAgent?: string | null
  navigatorLanguage?: string | null
  randomId?: () => string
  
  diagnose?: (opts: Parameters<typeof diagnoseDevice>[0]) => ReturnType<typeof diagnoseDevice>
  
  kodecProbe?: KodecProbe
}

export interface StartupRunDeps {
  kind: StartupRunKind
  
  mode: StartupReport['mode']
  
  level?: PrepareLevel | null
  startup: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  now: () => number
  wallNow: () => number
  speechRequested: boolean
  kodecVersion: string | null
  
  
  stages?: readonly StartupStage[]
  
  
  device?: { kodec?: KodecProbe; canRecordMp4?: () => boolean; recordingStorage?: boolean }
  seams?: StartupSeams
}


function deepFreeze<T>(v: T): T {
  if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k])
  }
  return v
}

export interface StartupRun {
  tracker: StartupTracker
  
  finish(settled: 'resolved' | 'rejected', error?: unknown): StartupReport | null
  
  refused(): void
  report(): StartupReport | null
  
  noteTranscriptionGate(gate: NonNullable<StartupReport['transcriptionGate']>): void
  
  noteGateRefused(blocker: string): void
  
  
  noteCutBy(): void
  
  
  notePrepared(block: PreparedBlock): void
  
  
  noteEstimatedSpeechMs(ms: number | null): void
  
  
  
  
  
  
  estimateSpeechAtFreeze(speechWeights: CacheState | null): void
  
  
  noteTranscription(t: StartupReport['transcription']): void
  
  
  noteOutcome(outcome: Exclude<StartupOutcome, 'unfinished'>, partialReason: PartialReason | null): void
  
  
  noteKept(): void
  
  
  
  diagnosisSettled(): Promise<DeviceDiagnosis | null>
  
  
  
  abandon(): StartupReport | null
  
  
  
  
  deviceSettled(): Promise<void>
  
  localize<E extends CaptureStartError | CaptureAbortedError>(e: E): E
}


const MAX_TIMEOUT_MS = 2_147_483_647

function browserUserAgent(): string | null {
  return typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : null
}

export function beginStartup(deps: StartupRunDeps): StartupRun {
  const { startup, seams } = deps
  const startedAt = deps.now()
  const startedAtWall = deps.wallNow()
  const tracker = new StartupTracker({
    startupId: seams?.randomId?.(),
    kind: deps.kind,
    now: deps.now,
    locale: startup.locale,
    messages: startup.messages,
    onStartupStage: deps.onStartupStage,
    onWarning: deps.onWarning,
    
    stallMs: { speech: startup.timeouts.speech.stallMs, vision: startup.timeouts.vision.stallMs },
    synthesizeSpeech: deps.kind === 'prepare',
  })
  let closed = false
  let partials = 0   
  let frozen: StartupReport | null = null
  let gate: StartupReport['transcriptionGate'] = null
  
  const level: PrepareLevel | null = deps.kind === 'prepare' ? deps.level ?? null : null
  let cutBy: StartupReport['cutBy'] = null
  let prepared: PreparedBlock | null = null
  let estimatedSpeechMs: number | null = null
  
  let estimateFrom: { speechWeights: CacheState | null } | null = null
  let transcription: StartupReport['transcription'] | undefined
  let ownOutcome: { outcome: Exclude<StartupOutcome, 'unfinished'>; partialReason: PartialReason | null } | null = null
  let kept = false
  
  let lastPartial: StartupReport | null = null
  
  
  const onlyFor = (kinds: StartupRunKind | readonly StartupRunKind[], note: string): void => {
    const ok: readonly StartupRunKind[] = typeof kinds === 'string' ? [kinds] : kinds
    if (!ok.includes(deps.kind)) throw new Error(`internal: ${note}() on a ${deps.kind} startup (only on ${ok.join(' or ')})`)
  }

  
  
  if (deps.kind !== 'prepare') tracker.running('engine-setup')
  tracker.running('device')
  const gateMs = startup.timeouts.gateMs
  const diagnoseOpts = {
    gateMs, kodec: deps.device?.kodec ? (seams?.kodecProbe ?? deps.device.kodec) : undefined, canRecordMp4: deps.device?.canRecordMp4, transcriptionRequested: deps.speechRequested,
    ...(deps.device?.recordingStorage ? { recordingStorage: true } : {}),
  }
  let diagnosis: DeviceDiagnosis | null = null
  let snapshot: () => DeviceDiagnosis | null = () => null
  let running: Promise<DeviceDiagnosis>
  try {
    if (seams?.diagnose) running = Promise.resolve(seams.diagnose(diagnoseOpts))
    else { const d = startDiagnosis(diagnoseOpts); running = d.done; snapshot = d.snapshot }
  } catch (e) {
    running = Promise.reject(e)
  }
  
  let timer: ReturnType<typeof setTimeout> | undefined
  const cut = gateMs === null ? null : new Promise<void>((r) => { timer = setTimeout(r, Math.min(gateMs, MAX_TIMEOUT_MS)) })
  const answered = running.then((d) => { diagnosis = d }, () => {})
  const settled: Promise<void> = (cut ? Promise.race([answered, cut]) : answered).then(() => {
    if (timer !== undefined) clearTimeout(timer)
    if (!closed) tracker.done('device')
  })
  const deviceNow = (): DeviceDiagnosis | null => diagnosis ?? snapshot()
  
  
  const speechEstimate = (device: DeviceDiagnosis | null): number | null => {
    if (estimateFrom === null) return estimatedSpeechMs
    if (deps.kind === 'capture' && !deps.speechRequested) return null
    
    
    const asset = tracker.records().find((r) => r.stage === 'face-asset' && r.status === 'done')
    return estimateSpeechMs({
      faceAsset: asset ? { bytes: asset.bytes, ms: asset.ms } : null,
      weightsMb: device?.weightsMb ?? null,
      speechWeights: estimateFrom.speechWeights,
    })
  }

  const build = (seq: number, outcome: StartupReport['outcome'], partialReason: StartupReport['partialReason'],
    transcriptionGate: StartupReport['transcriptionGate'], device: DeviceDiagnosis | null): StartupReport => {
    if (deps.kind === 'calibration' || deps.kind === 'quality-watch') throw new Error(`internal: a ${deps.kind} startup freezes no report`)
    return buildStartupReport({
      tracker, kind: deps.kind, mode: deps.mode, seq, outcome, partialReason, startedAtWall, only: deps.stages,
      level, cutBy, prepared, kept, estimatedSpeechMs: speechEstimate(device), transcription,
      totalMs: Math.max(0, deps.now() - startedAt),
      kodecVersion: deps.kodecVersion, speechRequested: deps.speechRequested,
      device: device ? device.checks : [], capture: device ? device.capture : null, learned: device ? device.learned : null,
      transcriptionGate,
      userAgent: seams && 'userAgent' in seams ? seams.userAgent ?? null : browserUserAgent(),
      includeUserAgent: startup.includeUserAgent,
      context: startup.report?.context ?? null,
    })
  }

  
  
  
  const sender = startup.report && deps.kind !== 'calibration' && deps.kind !== 'quality-watch' ? createStartupReportSender({ url: startup.report.url, on: startup.report.on, seams }) : null
  const doc = seams?.doc ?? (typeof document !== 'undefined' ? document : undefined)
  const win = seams?.win ?? (typeof window !== 'undefined' ? window : undefined)
  let sentThisHiddenEpisode = false
  const sendPartial = (): void => {
    if (closed || !sender) return
    const stages = tracker.records()
    const { outcome, partialReason } = startupOutcome({ settled: 'unfinished', speechRequested: deps.speechRequested, stages })
    const device = deviceNow()
    const transcriptionGate = gate ?? (device?.gate ? { ...device.gate, pending: false } : null)
    partials += 1
    lastPartial = build(partials, outcome, partialReason, transcriptionGate, device)
    sender.send(lastPartial)
  }
  const onVisibility = (): void => {
    if (doc?.visibilityState === 'hidden') {
      if (sentThisHiddenEpisode) return
      sentThisHiddenEpisode = true
      sendPartial()
    } else sentThisHiddenEpisode = false
  }
  const onPageHide = (): void => {
    if (sentThisHiddenEpisode) return
    sentThisHiddenEpisode = true
    sendPartial()
  }
  
  const onPageShow = (): void => { sentThisHiddenEpisode = false }
  const stopPartials = (): void => {
    win?.removeEventListener('pageshow', onPageShow)
    doc?.removeEventListener('visibilitychange', onVisibility)
    win?.removeEventListener('pagehide', onPageHide)
  }
  if (sender) {
    doc?.addEventListener('visibilitychange', onVisibility)
    win?.addEventListener('pagehide', onPageHide)
    win?.addEventListener('pageshow', onPageShow)
  }

  return {
    tracker,
    finish(settled, error) {
      if (closed) return frozen
      closed = true
      if (timer !== undefined) clearTimeout(timer)
      
      
      
      if (settled === 'rejected') tracker.done('device')
      tracker.close()
      const stages = tracker.records()
      const device = deviceNow()
      
      const transcriptionGate = gate ?? (device?.gate ? { ...device.gate, pending: false } : null)
      const { outcome, partialReason } = ownOutcome ?? startupOutcome({ settled, error, speechRequested: deps.speechRequested, stages })
      stopPartials()
      if (deps.kind === 'calibration' || deps.kind === 'quality-watch') return null
      frozen = deepFreeze(build(partials + 1, outcome, partialReason, transcriptionGate, device))
      sender?.send(frozen)
      return frozen
    },
    refused() {
      if (closed) return
      closed = true
      stopPartials()
      if (timer !== undefined) clearTimeout(timer)
      tracker.done('device')   
      tracker.failed('engine-setup', 'refused')
      tracker.close()
    },
    report: () => frozen,
    noteTranscriptionGate(g) { if (!closed) gate = { ...g } },
    noteGateRefused(blocker) {
      if (!closed && gate?.pending) gate = { possible: false, pending: false, blocker, effectiveExecutor: null, expectedArtifact: null, vetoProvisional: null }
    },
    noteCutBy() { onlyFor('prepare', 'noteCutBy'); if (!closed) cutBy = 'capture' },
    
    notePrepared(block) { onlyFor(['capture', 'baseline', 'calibration', 'quality-watch'], 'notePrepared'); if (!closed) prepared = { ...block } },
    noteEstimatedSpeechMs(ms) {
      if (deps.kind === 'baseline' || deps.kind === 'calibration' || deps.kind === 'quality-watch') throw new Error(`internal: noteEstimatedSpeechMs() on a ${deps.kind} startup (no speech)`)
      if (!closed) { estimatedSpeechMs = ms; estimateFrom = null }
    },
    estimateSpeechAtFreeze(speechWeights) {
      if (deps.kind === 'baseline' || deps.kind === 'calibration' || deps.kind === 'quality-watch') throw new Error(`internal: estimateSpeechAtFreeze() on a ${deps.kind} startup (no speech)`)
      if (!closed) estimateFrom = { speechWeights }
    },
    noteTranscription(t) { onlyFor('prepare', 'noteTranscription'); if (!closed) transcription = t },
    noteOutcome(outcome, partialReason) { onlyFor('prepare', 'noteOutcome'); if (!closed) ownOutcome = { outcome, partialReason } },
    noteKept() { onlyFor('prepare', 'noteKept'); if (!closed) kept = true },
    diagnosisSettled: () => settled.then(() => deviceNow()),
    abandon() {
      if (closed) return frozen
      if (deps.kind === 'calibration' || deps.kind === 'quality-watch') {
        closed = true
        if (timer !== undefined) clearTimeout(timer)
        stopPartials()
        return null
      }
      if (!sentThisHiddenEpisode || lastPartial === null) { sentThisHiddenEpisode = true; sendPartial() }
      let last = lastPartial
      if (last === null) {
        const device = deviceNow()
        last = build(partials + 1, 'unfinished', null, gate ?? (device?.gate ? { ...device.gate, pending: false } : null), device)
      }
      closed = true
      if (timer !== undefined) clearTimeout(timer)
      stopPartials()
      frozen = deepFreeze(last)
      return frozen
    },
    deviceSettled: () => (gateMs === null ? Promise.resolve() : settled),
    localize(e) {
      if (e.messageKey !== null) e.userMessage = tracker.text(e.messageKey)
      return e
    },
  }
}


export const isStartupRefusal = (e: unknown): boolean =>
  e instanceof SessionDirtyError || e instanceof FlowUnsupportedError || e instanceof CadenceError ||
  e instanceof OwnAttemptProcessingError || e instanceof PositionBusyError || e instanceof CaptureIdInUseError



export function failStartup(run: StartupRun, e: unknown): void {
  if (run.tracker.status('engine-setup') === 'running') {
    if (isStartupRefusal(e)) run.refused()
    else if (e instanceof CaptureAbortedError) failAborted(run, e)
    else { run.tracker.failed('engine-setup', 'error'); run.finish('rejected', e) }
  } else {
    run.finish('rejected', e)
  }
}


export const CAMERA_STAGES: readonly StartupStage[] = ['camera', 'face-model', 'first-frame']


export function stageInFlight(run: StartupRun, stages: readonly StartupStage[]): StartupStage | undefined {
  return stages.find((st) => {
    const status = run.tracker.status(st)
    return status === 'running' || status === 'stalled'
  })
}





export function failCameraStart(run: StartupRun, e: unknown): void {
  
  const stage = stageInFlight(run, CAMERA_STAGES)
  const reason: StartupFailReason = !(e instanceof CaptureStartError) ? 'error'
    : e.stage === 'source' ? 'unsupported'
    : e.reason === 'timeout' || e.reason === 'error' || e.reason === 'integrity' ? e.reason : 'error'
  
  const key = e instanceof CaptureStartError && e.messageKey === 'first-frame.face-reload-failed' ? e.messageKey : undefined
  if (stage) run.tracker.failed(stage, reason, key !== undefined && stage === 'first-frame' ? { key } : {})
  run.finish('rejected', e)
  if (e instanceof CaptureStartError || e instanceof CaptureAbortedError) run.localize(e)
}


export function failAborted(run: StartupRun, e: CaptureAbortedError): void {
  run.tracker.failed(e.stage, 'aborted')
  run.finish('rejected', e)
  run.localize(e)
}











export function visionStart(run: StartupRun | null, vision: { totalMs: number | null; stallMs: number | null } | null): {
  onCameraReady: (() => void) | undefined
  start(sourceType: string, start: (limits?: VisionLoadLimits) => Promise<void>, until: <T>(p: Promise<T>) => Promise<T>,
    clock?: { ownsLoadClock?: boolean; signal?: AbortSignal }): Promise<void>
} {
  const visionTotalMs = vision?.totalMs ?? null
  let cameraReady: () => void = () => {}
  const cameraReadyP = new Promise<void>((r) => { cameraReady = r })
  return {
    
    onCameraReady: run ? () => {
      try { run.tracker.done('camera'); run.tracker.running('face-model') } catch {   }
      cameraReady()
    } : undefined,
    async start(sourceType, start, until, clock) {
      if (!run) { await until(start()); return }
      run.tracker.noteSource(sourceType === 'webcam' ? 'webcam' : 'media')
      
      if (sourceType === 'webcam') run.tracker.running('camera')
      else run.tracker.skipped('camera', 'not-requested')   
      if (clock?.ownsLoadClock === true) {
        
        const limits: VisionLoadLimits = {}
        if (clock.signal) limits.signal = clock.signal
        if (visionTotalMs !== null) limits.timeoutMs = visionTotalMs
        
        if (vision?.stallMs != null) limits.stallMs = vision.stallMs
        await until(start(limits))
      } else {
        
        run.tracker.noteStallInForce('vision', KODEC_DEFAULT_STALL_MS)
        const starting = start()
        
        starting.then(() => cameraReady(), () => cameraReady())
        
        const capped = raceDeadline(cameraReadyP, visionTotalMs, () => new CaptureStartError(
          `the source neither signalled the camera nor loaded within ${visionTotalMs} ms of being started`,
          { stage: sourceType === 'webcam' ? 'camera' : 'face-model', reason: 'timeout' },
        )).then(() => raceDeadline(starting, visionTotalMs, () => new CaptureStartError(
          `the face model did not load within ${visionTotalMs} ms of the camera starting`,
          { stage: 'face-model', reason: 'timeout' },
        )))
        capped.catch(() => {})   
        await until(Promise.race([starting, capped]))
      }
      
      run.tracker.done('camera'); run.tracker.running('face-model'); run.tracker.done('face-model')
    },
  }
}



export interface VisionLoadLimits { signal?: AbortSignal; timeoutMs?: number; stallMs?: number }
