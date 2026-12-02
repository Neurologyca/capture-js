/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame, ChannelSelection } from '../types'
import type { FrameExtras } from '../quality/faceLuma'
import { classifyFrameShape } from './frameShape'
import {
  KodecFrameSource, readVideoTrackSettings, SOURCE_ENDED_AT_START, WEBCAM_ENDED_AT_START, isKodecReloadStall, readVideoTrackState, type CaptureSource, type FrameSource, type FrameSourceCallbacks,
  type KodecTuning, type ModelSelection, type SourceOpts,
} from '../frameSource'
import { FrameClockMeter } from '../frameClockMeter'
import { buildSessionReport, type SessionReport } from '../sessionReport'
import { deviceForSource } from '../device'
import { CodecFacts } from '../codecFacts'
import { StepBatcher, type SendOutcome } from './stepBatcher'
import { BaselineIncompleteError, BaselineRequestError, CaptureAbortedError, CaptureLostError, CaptureQualityError, CaptureStartError } from './errors'
import { trackKind } from './trackKind'
import { assertVideoPlaying, isStallOfEndedVideo } from './videoGuard'
import { raceAbort } from '../startup/race'
import {
  beginStartup, CAMERA_STAGES, failAborted, failCameraStart, failStartup, stageInFlight, visionStart,
  type StartupRun, type StartupSeams,
} from '../startup/run'
import type { ResolvedStartup, StartupStage, StartupStageEvent } from '../startup/types'
import { VERSION as KODEC_VERSION } from '@neurologyca/kodec'
import { makeKodecProbe } from './startupKodecProbe'
import type { KeptReturn, PreparedLoan } from './preparedSlot'
import type { SessionKeeper } from './preparer'
import { SessionLoan, faceContextLostWarning, isFaceReloadFailure, preparedFaceLostWarning, preparedNoticeFields, preparedNoticeWarning } from './sessionLoan'
import type { Engine2Transport } from './transport'
import type { ProtocolWarningEvent } from './types'
import { resolveQualityConfig, resolveStopOn, type QualityFlagsOption, type ResolvedQualityConfig } from '../quality/config'
import { QualityMonitor, type QualityFlagsEvent, type QualityStop, type QualitySummary, type StopOnConfig } from '../quality/monitor'
import { watchVisibility, type VisibilityDocument, type VisibilityWatch } from '../quality/visibility'
import type { QualityFlag } from '../quality/flags'



export const DEFAULT_BASELINE_MS = 30_000




export const MIN_BASELINE_MS = 1_000
export const MAX_BASELINE_MS = 60_000

export interface BaselineProgress { fraction: number; elapsedMs: number; totalMs: number }

export interface BaselineCaptureResult {
  
  
  
  
  
  /** Frames of the packets the Engine confirmed with a 202. A packet that exhausted its retries does
   *  not count. */
  framesSent: number
  /** What the SERVER said it received, summed over every 202. `null` when no packet reported it —
   *  absent is not zero. Kept apart from `framesSent` on purpose: if they disagree, that IS the
   *  finding (see the `baseline.framesLost` warning). */
  framesReceived: number | null
  /** Summed from the SERVER's own 202s, same as `framesReceived` — null under the same rule. See
   *  `framesSentWithoutFeaturesMeta` for the CLIENT's own count of the same thing, and why both
   *  exist. */
  framesReceivedWithoutFeaturesMeta: number | null
  /** What the SERVER said it received without a face, summed over every 202. `null` when no packet reported it —
   *  absent is not zero. See `framesSentWithoutFace` for the client's own count. */
  framesReceivedWithoutFace: number | null
  
  
  /** Counted by THIS client, among the frames it decided to send (never null: every sent frame is
   *  inspected). Kept apart from `framesReceivedWithoutFeaturesMeta` on purpose: the two measure
   *  different things, and the client's own count catches a client that stopped sending
   *  `featuresMeta` without depending on the server choosing to report it. If the server never
   *  reports (`framesReceivedWithoutFeaturesMeta: null`), this field is still real. */
  framesSentWithoutFeaturesMeta: number
  /** Frames SENT with a face and without a head pose (the Engine stores them and does not score them). */
  framesWithoutPose: number
  /** Frames SENT with no face: empty landmarks and blendshapes, `headPose` `null`, no `rppg`. They keep the
   *  baseline's clock honest through a stretch where the face was lost. Also counted in `framesSent`. */
  framesSentWithoutFace: number
  /** Frames NOT sent because landmarks and blendshapes disagreed (one empty, the other not, or a wrong count). */
  framesMalformedDropped: number
  
  /** Did the Engine confirm it computed the baseline? `true` when it reported the packet sequence
   *  whole; `null` when it reported nothing at all (an older Engine that does not report it).
   *  NEVER `false`: an incomplete capture rejects with `BaselineIncompleteError` instead of
   *  resolving, because a resolved result reads as success and this one is the opposite. */
  complete: true | null
  /** The `kpnfile.order` values the Engine never received. `[]` on a confirmed-whole capture,
   *  `null` when it did not report. A non-empty value never reaches here — it throws. */
  missingOrders: number[] | null
  /** The server's own packet count, from the Final's 202. `null` = not reported, never 0. */
  packetsReceived: number | null
  /** What the server BELIEVES was expected — inferred from the highest `order` it saw, so it
   *  cannot see a packet lost after the Final. Compare against `packets` for that case. */
  packetsExpected: number | null
  packets: number
  /** The Engine's id for this baseline attempt, from the last 202 that carried one (the Final's). Absent (the key is
   *  not there) when no 202 carried it. */
  baselineAttemptId?: string
  /** The quality flags over the watched span (from the frame after the first one with a face and a pose until the
   *  window closes), with `steps: []`. `null` with `qualityFlags: false`. */
  qualityFlags: QualitySummary | null
}

export interface BaselineCaptureOpts {
  /** `external_id` — the SAME value sent as `user` in POST /user-protocols, never an internal id. */
  userId: string
  source: CaptureSource
  durationMs?: number
  onStarted?: (v: HTMLVideoElement) => void
  onProgress?: (p: BaselineProgress) => void
  /** Cancels the capture at any moment before its last packet is handed to the Engine: the camera stops, the last
   *  packet is never sent, and the promise rejects with `CaptureAbortedError` naming the stage in flight. A packet
   *  already on its way when the abort lands is not cut short. Once the last packet is on its way, an abort is
   *  ignored and the promise settles with the Engine's answer. */
  signal?: AbortSignal
  /** The quality flags of this baseline; overrides the client's, key by key. `false` turns them off. */
  qualityFlags?: QualityFlagsOption
  /** Fired when the set of raised or unevaluated quality flags changes during the watched span; `stepOrder` is
   *  always `null`. If it throws, it is ignored. */
  onQualityFlags?: (e: QualityFlagsEvent) => void
  /** Cuts the baseline, without the Final, once a quality flag has stayed raised this many ms (counted from when it is
   *  raised, after `raiseMs`): the promise rejects with `CaptureQualityError`. Only within the watched span; a flag
   *  that cannot be evaluated never cuts. Absent: nothing is cut. Needs the quality flags on. */
  stopOn?: Partial<Record<QualityFlag, number>>
}

export interface BaselineDeps {
  transport: Engine2Transport
  batchMs?: number
  fps?: number
  models?: ModelSelection
  channels?: ChannelSelection
  kodec?: KodecTuning
  onWarning?: (w: ProtocolWarningEvent) => void
  onReport?: (r: SessionReport) => void
  onCodecEvent?: (name: string, detail: unknown) => void
  
  startup?: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  
  
  /** @internal */ prepared?: PreparedLoan
  
  /** @internal */ keeper?: SessionKeeper
  
  /** @internal */ _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
  /** @internal */ _startup?: StartupSeams
  /** @internal */ makeSource?: (cb: FrameSourceCallbacks, opts?: SourceOpts) => FrameSource
  /** @internal */ _now?: () => number
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _firstFrameTimeoutMs?: number
  /** @internal */ _maxBuffered?: number
  
  qualityFlags?: QualityFlagsOption
  
  /** @internal */ _qualityTimer?: (fn: () => void, ms: number) => () => void
  
  /** @internal */ _document?: VisibilityDocument | null
}

const FIRST_FRAME_TIMEOUT_MS = 15_000

const QUALITY_TICK_MS = 250

const TRACK_POLL_MS = 250

const LOAN_SETTLE_CAP_MS = 1_000

const BASELINE_STAGES: readonly StartupStage[] = [...CAMERA_STAGES, 'engine-session']

function resolveDuration(ms: number | undefined): number {
  if (ms === undefined) return DEFAULT_BASELINE_MS
  
  
  
  if (!Number.isInteger(ms) || ms < MIN_BASELINE_MS || ms > MAX_BASELINE_MS) {
    throw new BaselineRequestError(
      `durationMs must be a whole number of milliseconds between ${MIN_BASELINE_MS} and ${MAX_BASELINE_MS} (got ${ms}). ` +
      'If you meant seconds, multiply by 1000.',
    )
  }
  return ms
}

export async function captureBaseline(
  deps: BaselineDeps,
  opts: BaselineCaptureOpts,
): Promise<BaselineCaptureResult> {
  
  let totalMs: number
  let quality: ResolvedQualityConfig | null
  let stopOn: StopOnConfig | null
  try {
    totalMs = resolveDuration(opts.durationMs)
    quality = resolveQualityConfig(deps.qualityFlags, opts.qualityFlags, 'captureBaseline', (m) => new BaselineRequestError(m))
    stopOn = resolveStopOn(opts.stopOn, quality, (m) => new BaselineRequestError(`captureBaseline.${m}`), 'captureBaseline')
    if (!opts.userId) throw new BaselineRequestError('userId is required: the external_id of the user')
  } catch (e) {
    try { deps.prepared?.giveBack({ faceConsumed: false }) } catch {   }
    throw e
  }

  const now = () => (deps._now ?? Date.now)()

  
  
  let run: StartupRun | null
  let lease: SessionLoan | null
  try {
    run = deps.startup ? beginStartup({
      kind: 'baseline', mode: 'live', level: null, startup: deps.startup, onStartupStage: deps.onStartupStage, onWarning: deps.onWarning,
      now, wallNow: () => Date.now(), speechRequested: false, kodecVersion: KODEC_VERSION, seams: deps._startup,
      device: { kodec: makeKodecProbe({ capture: deps.kodec?.capture, models: deps.models, transcribe: null }) },
    }) : null
    
    lease = deps.prepared ? new SessionLoan({ loan: deps.prepared, run, speechAdoptable: false, faceOnly: true }) : null
  } catch (e) {
    
    try { deps.prepared?.giveBack({ faceConsumed: false }) } catch {   }
    throw e
  }
  
  
  
  
  const unguarded: { fail: ((e: unknown) => void) | null } = { fail: null }
  try {
    return await runBaseline(deps, opts, totalMs, quality, stopOn, now, run, unguarded, lease)
  } catch (e) {
    try { unguarded.fail?.(e) } catch {   }
    
    try { lease?.failed() } catch {   }
    if (run) failStartup(run, e)
    throw e
  }
}

async function runBaseline(
  deps: BaselineDeps, opts: BaselineCaptureOpts, totalMs: number, quality: ResolvedQualityConfig | null, stopOn: StopOnConfig | null,
  now: () => number, run: StartupRun | null,
  unguarded: { fail: ((e: unknown) => void) | null }, lease: SessionLoan | null,
): Promise<BaselineCaptureResult> {
  const sleep = (ms: number) => (deps._sleep ? deps._sleep(ms) : new Promise<void>((r) => { const t = setTimeout(r, ms); (t as unknown as { unref?: () => void }).unref?.() }))
  
  const armTimer = deps._qualityTimer ?? ((fn: () => void, ms: number) => {
    const id = setInterval(fn, ms)
    ;(id as unknown as { unref?: () => void }).unref?.()
    return () => clearInterval(id)
  })
  run?.tracker.running('engine-setup')
  if (opts.signal?.aborted) {   
    const e = new CaptureAbortedError('engine-setup')
    if (run) failAborted(run, e)
    throw e
  }
  
  run?.tracker.done('engine-setup')

  
  
  
  let finalHandedOver = false
  const cut = opts.signal ? new AbortController() : null
  const forwardAbort = () => {
    if (finalHandedOver) return   
    cut?.abort()
  }
  opts.signal?.addEventListener('abort', forwardAbort, { once: true })
  const releaseSignal = () => opts.signal?.removeEventListener('abort', forwardAbort)
  
  let phase: StartupStage = 'camera'
  const stageNow = (): StartupStage => (run ? stageInFlight(run, BASELINE_STAGES) : undefined) ?? phase
  const untilAbort = <T>(p: Promise<T>): Promise<T> => raceAbort(p, cut?.signal, () => new CaptureAbortedError(stageNow(), { midCapture: batcher != null }))
  const vision = visionStart(run, deps.startup?.timeouts.vision ?? null)

  let framesSent = 0
  let framesWithoutPose = 0
  let framesSentWithoutFace = 0
  let framesMalformedDropped = 0
  let framesSentWithoutFeaturesMeta = 0
  
  
  
  
  
  
  const serverFinal: { packetsReceived: number | null; packetsExpected: number | null; missingOrders: number[] | null } =
    { packetsReceived: null, packetsExpected: null, missingOrders: null }
  let baselineAttemptId: string | undefined
  let receivedTotal: number | null = null
  let noMetaTotal: number | null = null
  let noFaceTotal: number | null = null
  let packets = 0
  let torn = false

  const clock = new FrameClockMeter()
  const codecFacts = new CodecFacts()
  const codecErrorCounts: Record<string, number> = {}
  let firstFrameSeen = false
  let firstFrameWaiters: (() => void)[] = []
  let batcher: StepBatcher | null = null
  
  
  let monitor: QualityMonitor | null = null
  let visibility: VisibilityWatch | null = null
  let disarmTick: (() => void) | null = null
  let qualitySummary: QualitySummary | null = null
  let hiddenMs: number | null = null
  const closeWatch = () => {
    try { disarmTick?.() } catch {   }
    disarmTick = null
    try { visibility?.stop() } catch {   }
    if (visibility) hiddenMs = visibility.hiddenMs()
    visibility = null
    if (monitor) qualitySummary = monitor.summary()
    monitor = null
  }

  
  
  
  const device = deviceForSource(opts.source)
  let trackRead = false
  const cbs: FrameSourceCallbacks = {
    onCameraReady: vision.onCameraReady,
    onFrame: (f: BackendFrame, extras?: FrameExtras) => {
      if (!trackRead) {
        trackRead = true
        if (device) device.track = readVideoTrackSettings(source, opts.source)
      }
      clock.push(now(), f.clientTsMs)
      
      qualityCut(monitor?.frame(f, extras?.faceLuma ?? null, null) ?? null)
      const shape = classifyFrameShape(f)
      if (shape === 'face' && f.headPose != null && !firstFrameSeen) {
        firstFrameSeen = true
        for (const w of firstFrameWaiters) w()
        firstFrameWaiters = []
      }
      if (batcher == null) return
      
      
      
      
      if (shape === 'malformed') { framesMalformedDropped++; return }
      if (shape === 'no-face') {
        framesSentWithoutFace++
        
        
        if (f.featuresMeta == null) framesSentWithoutFeaturesMeta++
        const { rppg: _rppg, ...rest } = f
        batcher.push({ ...rest, landmarks: [], blendshapes: [], headPose: null })
        return
      }
      if (f.headPose == null) framesWithoutPose++
      
      
      
      
      if (f.featuresMeta == null) framesSentWithoutFeaturesMeta++
      batcher.push(f)
    },
    onStarted: opts.onStarted,
    onCodecEvent: (name, detail) => {
      
      if (name === 'load-stage' && run) { try { run.tracker.loadStage(detail) } catch {   } }
      codecFacts.note(name, detail); deps.onCodecEvent?.(name, detail)
    },
    onCodecError: (detail) => {
      const code = (detail as { code?: string })?.code ?? 'unknown'
      
      
      
      if (lease && (code === 'prepared-stale' || code === 'prepared-already-adopted')) {
        lease.notice(code, 'face')
        try { deps.onWarning?.(preparedNoticeWarning(code, 'face', preparedNoticeFields(detail))) } catch {   }
        return
      }
      
      
      if (code === 'prepared-face-lost') {
        lease?.noteFaceReloaded()
        rearmFirstFrame(deps.startup?.timeouts.vision.totalMs ?? (deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { deps.onWarning?.(preparedFaceLostWarning(detail)) } catch {   }
        return
      }
      
      
      if (code === 'face-context-lost') {
        rearmFirstFrame(deps.startup?.timeouts.vision.totalMs ?? (deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { deps.onWarning?.(faceContextLostWarning()) } catch {   }
        return
      }
      
      if (isKodecReloadStall(detail)) return
      
      if (isFaceReloadFailure(detail) && failFirstFrame(new CaptureStartError(
        'the face models stopped working as the capture started and could not be loaded again',
        { stage: 'first-frame', reason: 'error', faceReloadFailed: true },
      ))) {
        codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
        return
      }
      
      if (isStallOfEndedVideo(code, opts.source)) return
      
      if (opts.source.type === 'video' && code === 'track-ended') { noteSourceEnded(); return }
      
      
      if (code === 'track-ended' && trackKind(detail) === 'video') {
        codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
        cameraDied('track-ended')
        return
      }
      
      if (code === 'capture-stalled') monitor?.codecStalled((detail as { cause?: unknown }).cause)
      codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
    },
  }

  
  
  let firstFrameRearmed = false
  let pendingRearmMs: number | null = null
  let firstFrameFailure: Error | null = null
  let activeFirstFrame: { rearm: (ms: number) => void; fail: (e: Error) => void } | null = null
  const rearmFirstFrame = (ms: number) => {
    if (firstFrameSeen || firstFrameRearmed) return
    firstFrameRearmed = true
    if (activeFirstFrame) activeFirstFrame.rearm(ms)
    else pendingRearmMs = ms
  }
  const failFirstFrame = (e: Error): boolean => {
    if (firstFrameSeen) return false
    if (activeFirstFrame) activeFirstFrame.fail(e)
    else if (firstFrameFailure === null) firstFrameFailure = e
    return true
  }

  
  
  let sourceEnded = false
  let wakeOnEnd: (() => void) | null = null
  const noteSourceEnded = () => { sourceEnded = true; wakeOnEnd?.() }
  let unwatchVideoEnd: (() => void) | null = null

  
  
  
  
  
  let cutError: Error | null = null
  let windowClosed = false
  const throwIfCut = (): void => { if (cutError) throw cutError }
  const cutCapture = (e: Error): void => {
    if (cutError || torn || windowClosed || finalHandedOver || cut?.signal.aborted) return
    cutError = e
    wakeOnEnd?.()
  }
  
  const cameraDied = (detectedBy: 'track-ended' | 'track-state'): void => {
    
    const atStart = opts.source.type === 'webcam' ? WEBCAM_ENDED_AT_START : SOURCE_ENDED_AT_START
    if (failFirstFrame(new CaptureStartError(atStart, { stage: 'source', reason: 'error' }))) return
    cutCapture(new CaptureLostError(
      detectedBy === 'track-ended'
        ? "the camera's video track ended during the baseline: it cannot be completed. Capture it again."
        : "the camera's video track was found ended during the baseline: it cannot be completed. Capture it again.",
      { detectedBy },
    ))
  }
  
  
  
  let disarmPoll: (() => void) | null = null
  const pollTrack = (): void => {
    if (opts.source.type === 'video' || torn || windowClosed) return
    let state: 'live' | 'muted' | 'ended' | null
    try { state = readVideoTrackState(source, opts.source) } catch { return }
    
    if (state === 'ended') cameraDied('track-state')
  }
  
  
  const qualityCut = (stop: QualityStop | null): void => {
    if (stop === null) return
    cutCapture(new CaptureQualityError(
      `the quality flag "${stop.flag}" stayed raised for ${stop.ms}ms, as asked with stopOn: the baseline was cut. Capture it again.`,
      { flag: stop.flag, ms: stop.ms },
    ))
  }
  const stopPoll = (): void => {
    try { disarmPoll?.() } catch {   }
    disarmPoll = null
  }

  
  const sourceOpts: SourceOpts = {
    audio: false, models: deps.models, channels: deps.channels, kodec: deps.kodec,
    ...(deps._KodecCtor ? { _KodecCtor: deps._KodecCtor } : {}),
    ...(lease ? { prepared: lease.loan } : {}),
    ...(deps.keeper ? {
      keepAtStop: () => deps.keeper!.keepAtStop(lease?.loan ?? null),
      returnKept: (r: KeptReturn) => deps.keeper!.returnKept(r),
    } : {}),
  }
  let source: FrameSource
  try {
    source = deps.makeSource
      ? deps.makeSource(cbs, sourceOpts)
      : new KodecFrameSource(cbs, deps.fps && deps.fps > 0 ? deps.fps : undefined, sourceOpts)
  } catch (e) {
    
    releaseSignal()
    run?.finish('rejected', e)
    throw e
  }

  const emitReport = (endedBy: SessionReport['endedBy']) => {
    if (torn) return
    torn = true
    const counters = source as unknown as { alignmentMisses?: number; framesBeforeFirstPacket?: number } | null
    const report = buildSessionReport({
      endedBy, clock: clock.stats(),
      
      cancel: null,
      
      captureId: null,
      
      
      triggerAnalysis: null,
      
      
      finalGapWaitMs: null,
      hiddenMs,   
      startup: run?.report() ?? null,   
      transcriptionLoad: null,   
      stepWindows: null,   
      sttAttached: false, sttDiagnostics: null, flushTimedOut: null, flushMs: null,
      speech: null, stepsTranscription: [],
      codecErrors: Object.keys(codecErrorCounts).length > 0 ? { ...codecErrorCounts } : null,
      transcriptionSetup: codecFacts.transcriptionSetup(),
      captureQuality: codecFacts.captureQuality(),
      modelDownload: codecFacts.modelDownload(),
      speechDiscarded: codecFacts.speechDiscarded(),   
      alignmentMisses: counters?.alignmentMisses ?? null,
      framesBeforeFirstPacket: counters?.framesBeforeFirstPacket ?? null,
      kodecSessionId: source?.kodecSessionId ?? null,
      correlationId: `baseline-${opts.userId}`,
      qualityFlags: qualitySummary,
      device,
    })
    
    
    
    try {
      try { unwatchVideoEnd?.(); unwatchVideoEnd = null } catch {   }
      try { source.stop() } catch {   }
      
      try { lease?.teardown() } catch {   }
    } finally {
      
      
      
      if (framesWithoutPose > 0) {
        deps.onWarning?.({
          code: 'frames.noPose',
          message: `${framesWithoutPose} frame(s) sent without a headPose`,
        })
      }
      if (framesMalformedDropped > 0) {
        deps.onWarning?.({
          code: 'frames.malformed',
          message: `${framesMalformedDropped} frame(s) not sent: their landmarks and blendshapes are neither a face (478 landmarks and 52 blendshapes) nor no face (both empty)`,
        })
      }
      if (framesSentWithoutFeaturesMeta > 0) {
        deps.onWarning?.({
          code: 'frames.noFeaturesMeta',
          message: `${framesSentWithoutFeaturesMeta} frame(s) sent with no featuresMeta — the Engine cannot compute arousal for them`,
        })
      }
      try { deps.onReport?.(report) } catch {   }
    }
  }

  
  
  
  const fail = (e: unknown): void => {
    releaseSignal()
    stopPoll()
    closeWatch()
    const aborted = e instanceof CaptureAbortedError
    if (run) {
      if (aborted) failAborted(run, e)
      else if (stageInFlight(run, ['engine-session'])) { run.tracker.failed('engine-session', 'error'); run.finish('rejected', e) }
      else failCameraStart(run, e)
    }
    
    if (aborted || e instanceof CaptureLostError || e instanceof CaptureQualityError) batcher?.cancel()
    emitReport(aborted ? 'abort' : 'error')
  }
  
  unguarded.fail = (e) => { if (!torn) fail(e) }

  try {
    
    
    await vision.start(opts.source.type, (limits) => lease
      ? lease.track(source, source.start(opts.source, limits))
      : source.start(opts.source, limits), untilAbort,
      { ownsLoadClock: source.ownsLoadClock === true, signal: cut?.signal ?? undefined })
    
    
    lease?.noSpeech()
    phase = 'first-frame'
    if (opts.source.type !== 'video') disarmPoll = armTimer(pollTrack, TRACK_POLL_MS)
    if (opts.source.type === 'video') {
      const el = opts.source.el
      el.addEventListener('ended', noteSourceEnded)
      unwatchVideoEnd = () => el.removeEventListener('ended', noteSourceEnded)
    }
    
    run?.tracker.running('first-frame')
    
    
    await untilAbort(assertVideoPlaying(opts.source, { sleep }))
    
    
    
    
    
    if (!firstFrameSeen && firstFrameFailure) throw firstFrameFailure
    if (!firstFrameSeen) {
      await untilAbort(new Promise<void>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        
        let deadline = 0
        
        const drop = () => {
          clearTimeout(timer)
          firstFrameWaiters = firstFrameWaiters.filter((w) => w !== waiter)
          cut?.signal.removeEventListener('abort', drop)
          if (activeFirstFrame === ctl) activeFirstFrame = null
        }
        const waiter = () => { drop(); resolve() }
        cut?.signal.addEventListener('abort', drop, { once: true })
        
        
        
        const arm = (ms: number, rearmed = false) => {
          clearTimeout(timer)
          deadline = Date.now() + ms
          timer = setTimeout(() => {
            drop()
            reject(new CaptureStartError(
              `no usable frame within ${ms}ms ${rearmed ? 'of the face analysis starting to load again' : 'of starting the source'}: ` +
              'kodec produced nothing (model failed to load, WASM/GPU path unavailable, no face detected, ' +
              'or a <video> source that stopped playing)',
              { stage: 'first-frame', reason: 'timeout', source: opts.source.type === 'webcam' ? 'webcam' : 'media' },
            ))
          }, Math.min(ms, 2_147_483_647))
          ;(timer as unknown as { unref?: () => void }).unref?.()
        }
        
        const ctl = { rearm: (ms: number) => arm(Math.max(deadline - Date.now(), ms), true), fail: (e: Error) => { drop(); reject(e) } }
        const base = deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS
        
        arm(pendingRearmMs !== null ? Math.max(base, pendingRearmMs) : base)
        pendingRearmMs = null
        activeFirstFrame = ctl
        firstFrameWaiters.push(waiter)
      }))
    }
    run?.tracker.done('first-frame')
  } catch (caught) {
    
    const e = cutError ?? caught
    
    if (e instanceof CaptureAbortedError) lease?.noteAbort()
    
    fail(e)
    
    
    if (lease) await lease.afterTeardown(LOAN_SETTLE_CAP_MS)
    throw e
  }
  run?.tracker.skipped('speech', 'not-requested')
  
  phase = 'engine-session'
  run?.tracker.running('engine-session')

  batcher = new StepBatcher(async (frames, meta) => {
    const out = await deps.transport.postBaseline(opts.userId, frames, { order: meta.order, final: meta.final, framesJson: meta.framesJson })
    
    if (torn) return out.ok ? { ok: true } : out
    if (out.ok) {
      
      
      
      
      packets++
      framesSent += frames.length
      if (out.received != null) {
        receivedTotal = (receivedTotal ?? 0) + out.received
        
        
        
        
        if (out.received < frames.length) {
          deps.onWarning?.({
            code: 'baseline.framesLost',
            message: `packet ${meta.order}: sent ${frames.length} frames, the server acknowledged ${out.received}. ` +
              'Those frames are not in the baseline and nothing will retry them.',
          })
        }
      }
      if (out.withoutFeaturesMeta != null) noMetaTotal = (noMetaTotal ?? 0) + out.withoutFeaturesMeta
      if (out.withoutFace != null) noFaceTotal = (noFaceTotal ?? 0) + out.withoutFace
      
      
      
      
      if (out.packetsReceived != null) serverFinal.packetsReceived = out.packetsReceived
      if (out.packetsExpected != null) serverFinal.packetsExpected = out.packetsExpected
      if (out.missingOrders != null) serverFinal.missingOrders = out.missingOrders
      
      if (out.baselineAttemptId !== undefined) baselineAttemptId = out.baselineAttemptId
    }
    return out.ok ? { ok: true } : out
  }, {
    maxBuffered: deps._maxBuffered,
    
    
    
    
    onDrop: (n) => deps.onWarning?.({ code: 'backpressure', message: `dropped ${n} buffered frames` }),
    
    onFinalSending: () => { finalHandedOver = true },
  })
  if (quality) {
    monitor = new QualityMonitor(quality, { mode: 'live', now, onChange: opts.onQualityFlags, startWall: now(), stopOn })
    const m = monitor
    disarmTick = armTimer(() => { qualityCut(m.tick()) }, QUALITY_TICK_MS)
  }
  const doc = deps._document !== undefined ? deps._document : (typeof document !== 'undefined' ? document : null)
  visibility = watchVisibility(doc, now, (hidden) => { qualityCut(monitor?.setHidden(hidden) ?? null) })

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const batchMs = deps.batchMs && deps.batchMs > 0 ? deps.batchMs : 5_000
  let elapsed = 0
  try {
    while (elapsed < totalMs) {
      
      throwIfCut()
      const chunk = Math.min(batchMs, totalMs - elapsed)
      
      const ended = new Promise<void>((r) => { if (sourceEnded) r(); else wakeOnEnd = r })
      if (!sourceEnded) await untilAbort(Promise.race([ended, sleep(chunk)]))
      wakeOnEnd = null
      throwIfCut()
      
      
      if (sourceEnded) break
      elapsed += chunk
      opts.onProgress?.({ fraction: Math.min(1, elapsed / totalMs), elapsedMs: elapsed, totalMs })
      throwIfCut()
      
      
      
      
      
      if (batcher.failed) break
      
      
      
      
      
      
      
      
      
      
      
      if (elapsed < totalMs) void batcher.flushPartial()
    }

    
    
    
    
    throwIfCut()
    
    pollTrack()
    throwIfCut()
    windowClosed = true
    stopPoll()
    closeWatch()
    source.stop()
  } catch (caught) {
    
    const e = cutError ?? caught
    
    
    
    
    
    
    fail(e)
    throw e
  }

  let outcome: SendOutcome
  try {
    
    throwIfCut()
    if (cut?.signal.aborted) throw new CaptureAbortedError('engine-session', { midCapture: true })
    outcome = await untilAbort(batcher.flushFinal())
  } catch (caught) {
    const e = cutError ?? caught
    
    
    
    
    fail(e)
    throw e
  }
  releaseSignal()
  const failure = verdict(outcome)
  
  if (run) {
    if (failure) { run.tracker.failed('engine-session', 'error'); run.finish('rejected', failure) }
    else { run.tracker.done('engine-session'); await run.deviceSettled(); run.finish('resolved') }
  }
  emitReport(outcome.ok ? 'stop' : 'error')
  if (failure) throw failure
  return {
    
    
    
    complete: serverFinal.missingOrders != null ? true : null,
    missingOrders: serverFinal.missingOrders,
    packetsReceived: serverFinal.packetsReceived,
    packetsExpected: serverFinal.packetsExpected,
    framesSent, framesReceived: receivedTotal, framesReceivedWithoutFeaturesMeta: noMetaTotal,
    framesReceivedWithoutFace: noFaceTotal,
    framesSentWithoutFeaturesMeta, framesWithoutPose, framesSentWithoutFace, framesMalformedDropped, packets,
    ...(baselineAttemptId !== undefined ? { baselineAttemptId } : {}),
    qualityFlags: qualitySummary,
  }

  function verdict(outcome: SendOutcome): Error | null {
    
    
    
    
    
    if (!outcome.ok) return new BaselineRequestError(`the baseline capture failed (${outcome.kind}): ${outcome.message}`)

    
    
    if (serverFinal.missingOrders != null && serverFinal.missingOrders.length > 0) {
      return new BaselineIncompleteError(
        `the Engine received ${serverFinal.packetsReceived ?? '?'} of ${serverFinal.packetsExpected ?? '?'} packets and ` +
        `did NOT compute the baseline: packet(s) ${serverFinal.missingOrders.join(', ')} never arrived. The user has ` +
        'no baseline — capture it again.',
        serverFinal.missingOrders,
        baselineAttemptId,
      )
    }
    
    
    
    if (serverFinal.packetsExpected != null && serverFinal.packetsExpected < packets) {
      return new BaselineIncompleteError(
        `this client sent ${packets} packets and the Engine only accounted for ${serverFinal.packetsExpected}. The ` +
        'baseline was computed without the rest, or not at all — capture it again.',
        null,
        baselineAttemptId,
      )
    }
    return null
  }
}
