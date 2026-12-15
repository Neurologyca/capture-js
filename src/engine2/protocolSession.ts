/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { deviceForSource, type SessionDevice } from '../device'
import { readVideoTrackSettings, KodecFrameSource, WEBCAM_ENDED_AT_START, isKodecReloadStall, isSdkRaisedCodecError, sttCutReason, type CaptureSource, type FrameSource, type FrameSourceCallbacks, type KodecTuning, type ModelSelection, type SourceOpts } from '../frameSource'
import { trackKind } from './trackKind'
import type { FrameExtras } from '../quality/faceLuma'
import { resolveQualityConfig, type QualityFlagsOption, type ResolvedQualityConfig } from '../quality/config'
import { QualityMonitor, type QualityFlagsEvent, type QualitySummary } from '../quality/monitor'
import { canTranscribe, learnedState, tolerableStallMs, VERSION as KODEC_VERSION } from '@neurologyca/kodec'
import { FrameClockMeter } from '../frameClockMeter'











/** @internal */
export const wantsMicrophone = (t: TranscribeConfig | false | null | undefined): boolean => !!t

import { KodecSttRefused, makeKodecStt, SpeechTimeout, sttBlockerOf, sttIntegrityFailed, sttRuntimeMissingOf, sttStallMsInForce } from '../kodecStt'
import { makeAwaitVideoProof } from '../videoProof'
import type { KodecSttHost, KodecSttTarget } from '../kodecStt'
import { NO_STT_PROVIDER } from '../stt'
import type { SttDiagnostics, SttProvider, SttResult, TranscribeConfig } from '../stt'
import { SpeechAccumulator, type SpeechSlice, type StepWindow } from '../speechAccumulator'
import { buildSessionReport, type SessionReport, type InterpretationSource } from '../sessionReport'
import { mintCaptureId, normalizeCaptureId, sameCaptureId, assertCaptureIdOption } from './captureId'
import { assertDiscardPendingOption } from './positionOptions'
import { START_OPTIONS, RUN_OPTIONS, assertKnownStepOptions, assertRunDuration, resolveMediaPid } from './stepOptions'
import { checkEnd, checkRunDuration, emitStepWarning, timingOf, type StepDurationsMode, type StepTiming } from './stepTiming'
import { CodecFacts } from '../codecFacts'
import { StepDiscards, composeStepsTranscription } from '../stepTranscription'
import type { BackendFrame, ChannelSelection, HciMeans, LiveLandmarks, LiveSignal, LiveSignals } from '../types'
import type { GazeTracker } from '../gaze/gazeTracker'
import { watchGazeWindow, type GazeWindowLike } from '../gaze/windowWatch'
import { StepBatcher, MIN_FINAL_GAP_MS, FINAL_FLUSH_LEAD_MS, type SendOutcome } from './stepBatcher'
import { assertVideoPlaying, isStallOfEndedVideo } from './videoGuard'
import { Engine2Transport } from './transport'
import { openProtocolStream, type ProtocolStreamHandlers } from './protocolStream'
import type { CaptureStreams } from './streamRegistry'
import { validateTaxonomy } from './taxonomy'
import { parseResults } from './results'
import { recognizedForbidden } from './forbidden'
import { HttpError } from './transport'
import { inspectMetadata } from './metadata'
import { readAnalysisInProgress, DEFAULT_IN_PROGRESS_RETRY_MS, IN_PROGRESS_MIN_WAIT_MS, IN_PROGRESS_MIN_ASK_MS } from './analysisInProgress'
import { TERMINAL_ATTEMPT_STATUSES } from './protocolState'
import { assertCadenceDue } from './cadenceGuard'
import { OUTCOME_DEADLINE_MS } from './clientBasics'
import {
  CadenceError, CaptureStartError, EmptyStepError, FlowUnsupportedError, PlanIncompleteError,
  SessionDirtyError, StepSequenceError, MediaUnknownError, SessionInvalidError, protocolError, PositionBusyError,
  OwnAttemptProcessingError, CaptureAbortedError, UnknownOptionError,
} from './errors'
import { boundTranscriptionGate } from '../startup/gate'
import { makeKodecProbe } from './startupKodecProbe'
import type { KeptReturn, PreparedLoan } from './preparedSlot'
import type { SessionKeeper } from './preparer'
import { SessionLoan, faceContextLostWarning, isFaceReloadFailure, preparedFaceLostWarning, preparedNoticeFields, preparedNoticeWarning, type PreparedNoticeCode } from './sessionLoan'
import { raceAbort, raceDeadline } from '../startup/race'
import {
  beginStartup, CAMERA_STAGES, failAborted, failCameraStart, failStartup, stageInFlight, visionStart,
  type StartupRun, type StartupSeams,
} from '../startup/run'
import type { ResolvedStartup, StartupStage, StartupStageEvent } from '../startup/types'
import { conflictDetail, conflictFrom, ProtocolConflictError } from './conflict'
import { ThrottleWatch } from './throttleWatch'
import { num } from '../codecFacts'
import type {
  PositionState, ProtocolPlan, ProtocolStatusEvent, ProtocolWarningEvent, ProtocolError, ProtocolErrorCode,
  ProtocolResultEvent, ProtocolInterpretationEvent, ProtocolInterpretationDetailsEvent, SessionAttempt,
  InterpretationMode, ProtocolProgressEvent,
  Taxonomy2, TranscriptEvent, PlanStep,
} from './types'



















export function stepShouldTranscribe(transcribeSteps: string[] | undefined, stepType: string): boolean {
  if (transcribeSteps == null || !Array.isArray(transcribeSteps)) return true
  return transcribeSteps.includes(stepType)
}




















export function warnUnknownTranscribeSteps(
  transcribeSteps: string[] | undefined,
  plan: ProtocolPlan,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  if (transcribeSteps == null) return
  if (!Array.isArray(transcribeSteps)) {
    onWarning?.({
      code: 'transcribeSteps.malformed',
      message: `transcribeSteps must be an array of step-type strings; got ${typeof transcribeSteps}. ` +
        'Treated as absent for this session — every step transcribes — rather than silencing it or ' +
        'crashing on a value this SDK cannot read as a list.',
    })
    return
  }
  if (transcribeSteps.length === 0) {
    onWarning?.({
      code: 'transcribeSteps.empty',
      message: 'transcribeSteps was declared as an empty array: NO step in this session will ' +
        'transcribe — every step is gated shut, on purpose or not. If that is not what you meant, ' +
        'either drop it (absent means every step transcribes) or name the step types that should.',
    })
    return
  }
  const known = new Set(plan.steps.map((s) => s.type))
  const unknown = transcribeSteps.filter((t) => !known.has(t))
  if (unknown.length === 0) return
  const types = [...known].join(', ') || '(none)'
  
  
  
  const matching = transcribeSteps.filter((t) => known.has(t))
  if (matching.length === 0) {
    onWarning?.({
      code: 'transcribeSteps.noMatch',
      message: `none of the types in transcribeSteps (${unknown.join(', ')}) exists in this plan, so NO step of this ` +
        `session will transcribe. This plan's step types are: ${types}. Fix the names, or drop the option ` +
        '(absent means every step transcribes).',
    })
    return
  }
  onWarning?.({
    code: 'transcribeSteps.unknownType',
    message: `transcribeSteps names step type(s) this plan does not have: ${unknown.join(', ')} — they do nothing. ` +
      `The steps whose type does match (${[...new Set(matching)].join(', ')}) are still transcribed. This plan's step ` +
      `types are: ${types}.`,
  })
}




export function warnVoiceStepsWithoutTranscription(
  plan: ProtocolPlan,
  transcribe: TranscribeConfig | false | null | undefined,
  transcribeSteps: string[] | undefined,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  const voice = plan.steps.filter((s) => s.expectsSpeech === 'yes')
  if (voice.length === 0) return
  const typesOf = (steps: typeof voice) => [...new Set(steps.map((s) => s.type))].join(', ')
  if (!transcribe) {
    onWarning?.({
      code: 'transcription.off-on-voice-step',
      message: `this plan has ${voice.length} step(s) that expect the person to speak (${typesOf(voice)}) and transcribe ` +
        'is off: their speech will not reach the interpretation. Pass transcribe to transcribe them, or ignore this ' +
        'if the capture is silent on purpose.',
    })
    return
  }
  if (!Array.isArray(transcribeSteps)) return
  const shut = voice.filter((s) => !stepShouldTranscribe(transcribeSteps, s.type))
  if (shut.length === 0) return
  onWarning?.({
    code: 'transcribeSteps.excludes-voice-step',
    message: `transcribeSteps leaves out ${shut.length} step(s) that expect the person to speak (${typesOf(shut)}): ` +
      'their speech will not reach the interpretation. Add their type to transcribeSteps, or ignore this if it is ' +
      'on purpose.',
  })
}






export function warnTranscribeStepsWithoutTranscribe(
  transcribeSteps: string[] | undefined,
  transcribe: TranscribeConfig | false | null | undefined,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  if (transcribeSteps == null || transcribe) return
  onWarning?.({
    code: 'transcribeSteps.noTranscribe',
    message: 'transcribeSteps was declared but transcribe is off, so there is no recognizer for it to ' +
      'gate: this option does nothing until transcribe is also turned on.',
  })
}

export interface StepStartOpts {
  
  
  
  
  
  
  mediaPid?: string | null
}
export interface StepRunOpts extends StepStartOpts {
  durationMs: number
}
export interface ProtocolStepHandle {
  start(opts?: StepStartOpts): Promise<void>
  end(): Promise<void>
  run(opts: StepRunOpts): Promise<void>
}







export interface CaptureOutcome {
  status: 'complete' | 'timeout' | 'invalidated' | 'cancelled'
  hcis: HciMeans | null
  hcisByStep: Record<string, HciMeans> | null
  frameCount: number | null
  interpretation: string | null
  /** The interpretation's structured data, the same `structured` `onInterpretation` carries; `null` when none had
   *  arrived. With `interpretation: 'stream'` it is `null` (it arrives later, in `onInterpretationDetails`) unless the
   *  `/analyze` fallback delivered. An index inside it: `readScoreIndex(outcome.structured)`. */
  structured: unknown
  /** The quality flags of the whole capture, with one entry in `steps` per step that received frames; the same summary
   *  the `SessionReport` carries. `null` with `qualityFlags: false`. */
  qualityFlags: QualitySummary | null
}

export interface ProtocolSessionHandle {
  readonly plan: ProtocolPlan
  
  
  
  readonly correlationId: string
  
  
  readonly captureId: string
  step(order: number): ProtocolStepHandle
  
  
  stepTiming(): StepTiming | null
  
  
  
  stop(): Promise<CaptureOutcome>
  abort(): Promise<void>
}
export interface CaptureProtocolOpts {
  
  
  
  captureId?: string
  userProtocolId: string
  protocolMechanicId: string
  source: CaptureSource
  taxonomy?: Partial<Taxonomy2>
  
  
  
  onStarted?: (v: HTMLVideoElement) => void
  
  
  
  dangerouslyIgnoreCadence?: boolean
  
  
  
  
  
  sleepBand?: boolean
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  triggerAnalysis?: boolean
  
  
  
  
  
  
  
  
  
  interpretation?: InterpretationMode
  
  
  
  /**
   * `'skip'` (experimental): the capture ends `complete` once the Engine reports the session completed, without reading
   * `/results`; `stop()` returns `hcis`, `hcisByStep` and `frameCount` as `null`, and neither `onResult` nor
   * `results-ready` happen. Requires `triggerAnalysis: false`. Live only.
   */
  results?: 'fetch' | 'skip'
  
  
  /**
   * `'any'` (experimental, not recommended yet): open the plan's steps in any order and finish without the `optional`
   * ones not shown; live only.
   */
  stepOrder?: 'strict' | 'any'
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  discardPending?: boolean
  mediaClock?: () => number | null
  gaze?: GazeTracker
  /**
   * Cancels the start. Aborted before `captureProtocol()` resolves, it rejects with `E_CAPTURE_ABORTED`
   * (`stage` says where the start was) after releasing what was opened: the camera and the microphone, and
   * the Engine session when `/context` had already been called (the SDK waits for that call to finish, then
   * cancels it). Aborted after `captureProtocol()` resolved, it does nothing: end the capture with the
   * handle's `abort()` or `stop()`.
   */
  signal?: AbortSignal
  /**
   * Runs THIS capture without the microphone and without transcription, in a client that transcribes. Only `false` is
   * accepted: the transcription itself is configured on the client (`createProtocolClient({ transcribe })`), and any
   * other value rejects with `UnknownOptionError` (`E_UNKNOWN_OPTION`) before anything is opened. Absent means the
   * client's configuration. With `false` the microphone is not requested, nothing is transcribed, the startup report
   * says `transcription: 'not-requested'`, and neither the client's `transcribeSteps` warnings nor
   * `transcription.off-on-voice-step` are emitted for this capture; the steps that expect speech reach the Engine
   * without a transcript. A prepared face is adopted as usual, and a prepared speech is released as soon as the
   * capture's start has adopted the face (the report's `prepared.speech` is `'unused'`). Live captures only: a
   * recording rejects it.
   */
  transcribe?: false
  /** The quality flags of this capture; overrides the client's, key by key. `false` turns them off. They never cut the
   *  capture and never travel to the Engine. Live captures only: a recording rejects it. */
  qualityFlags?: QualityFlagsOption
  /** Fired when the set of raised or unevaluated quality flags changes; `stepOrder` is the step open at that moment, or
   *  `null` outside steps. If it throws, it is ignored. Live captures only: a recording rejects it. */
  onQualityFlags?: (e: QualityFlagsEvent) => void
}


export interface SessionDeps {
  transport: Engine2Transport
  taxonomy: Taxonomy2
  
  
  
  stepDurations?: StepDurationsMode
  
  
  subcontextByMechanic?: Record<string, string>
  query?: string
  batchMs?: number
  fps?: number
  
  
  
  
  
  
  correlationId?: string
  
  
  transcribe?: TranscribeConfig | false | null
  
  
  
  
  
  transcribeSteps?: string[]
  analyzeTimeoutMs?: number
  
  
  
  outcomeDeadlineMs?: number
  
  
  
  
  
  
  
  
  
  sleepBand?: boolean
  onStatus?: (s: ProtocolStatusEvent) => void
  onResult?: (r: ProtocolResultEvent) => void
  onInterpretation?: (i: ProtocolInterpretationEvent) => void
  
  
  onInterpretationDetails?: (d: ProtocolInterpretationDetailsEvent) => void
  onProgress?: (p: ProtocolProgressEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  onError?: (e: ProtocolError) => void
  onTranscript?: (d: TranscriptEvent) => void
  onLive?: (s: LiveSignal) => void
  onSignals?: (s: LiveSignals) => void
  onLandmarks?: (l: LiveLandmarks) => void
  
  
  
  
  
  onCodecEvent?: (name: string, detail: unknown) => void
  
  
  
  
  onReport?: (r: SessionReport) => void
  
  models?: ModelSelection
  
  
  channels?: ChannelSelection
  
  
  kodec?: KodecTuning
  
  
  
  
  /** @internal */ makeSource?: (cb: FrameSourceCallbacks, opts?: SourceOpts) => FrameSource
  /** @internal */ makeStt?: ((cfg: TranscribeConfig) => SttProvider) | null
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _now?: () => number
  
  
  
  
  /** @internal */ _windowsNow?: () => number
  /** @internal */ _firstFrameTimeoutMs?: number
  
  qualityFlags?: QualityFlagsOption
  
  
  /** @internal */ _qualityMode?: 'live' | 'replay'
  
  /** @internal */ _qualityTimer?: (fn: () => void, ms: number) => () => void
  
  
  
  
  
  /** @internal */ _firstFrameSignal?: AbortSignal
  
  
  /** @internal */ _streams?: CaptureStreams
  
  
  
  /** @internal */ _replayBatching?: { maxBuffered: number }
  
  
  /** @internal */ _stepDeadlineMs?: number
  /** @internal */ _sttFlushDeadlineMs?: number
  
  
  
  
  
  
  
  /** @internal */ _refuseSending?: boolean
  
  
  
  
  
  
  
  
  
  
  
  /** @internal */ _foreignSendingToEngine?: boolean
  
  
  
  
  /** @internal */ _processorContext?: { capturedAt: number; recordingEndedAt?: number }
  /** @internal */
  _notInterpreted?: boolean
  /** @internal */
  _skipProtocolRead?: boolean
  /** @internal */
  _noAnalyzeAtStop?: boolean
  
  /** @internal */ _sliceExtras?: { sttModel: string; language: string }
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  /** @internal */ _matchCaptureId?: string
  
  
  startup?: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  /** @internal */ _startup?: StartupSeams
  
  
  /** @internal */ _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
  
  
  /** @internal */ prepared?: PreparedLoan
  
  
  /** @internal */ keeper?: SessionKeeper
  
  /** @internal */ _gazeWindow?: GazeWindowLike | null
}


const LIVE_STAGES: readonly StartupStage[] = [...CAMERA_STAGES, 'speech', 'engine-session']



export { OUTCOME_DEADLINE_MS }
const ATTEMPT_POLL_MS = 3_000






function maxPolls(deadlineMs: number): number { return Math.ceil(deadlineMs / ATTEMPT_POLL_MS) }
/** @internal */ export const STEP_DEADLINE_MS = 90_000







const DEFAULT_ANALYZE_TIMEOUT_MS = 280_000



const BLIND_INTERPRETATION_WAIT_MS = 120_000



const FIRST_FRAME_TIMEOUT_MS = 15_000

const QUALITY_TICK_MS = 250



const LOAN_SETTLE_CAP_MS = 1_000


const STEP_PID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i


const NO_CLOSING_FINAL = -1

/** @internal */ export const STT_FLUSH_DEADLINE_MS = 20_000





function mintFallbackCorrelationId(): string {
  return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}



function transcriptionLoadOf(source: FrameSource): SessionReport['transcriptionLoad'] {
  const k = (source as { kodec?: KodecSttTarget | null }).kodec
  const v = k?.transcriptionLoad
  if (!v) return null
  return { outcome: v.outcome ?? null, stage: v.stage ?? null, reason: v.reason ?? null, ms: v.ms ?? null }
}





function captureConfig(deps: SessionDeps, opts: CaptureProtocolOpts): SessionDeps {
  return opts.transcribe === false ? { ...deps, transcribe: false, transcribeSteps: undefined } : deps
}

export async function createProtocolSession(clientDeps: SessionDeps, opts: CaptureProtocolOpts): Promise<ProtocolSessionHandle> {
  const deps = captureConfig(clientDeps, opts)
  let quality: ResolvedQualityConfig | null
  
  
  
  try {
    assertCaptureIdOption(opts.captureId, 'captureProtocol')
    assertDiscardPendingOption(opts.discardPending, 'captureProtocol')
    
    quality = resolveQualityConfig(deps.qualityFlags, opts.qualityFlags, 'captureProtocol', (m) => new UnknownOptionError(m))
  } catch (e) {
    try { deps.prepared?.giveBack({ faceConsumed: false }) } catch {   }
    throw e
  }
  
  const speechRequested = wantsMicrophone(deps.transcribe) && deps.makeStt !== null
  const run = deps.startup ? beginStartup({
    kind: 'capture', mode: 'live', level: null, startup: deps.startup, onStartupStage: deps.onStartupStage, onWarning: deps.onWarning,
    now: () => (deps._now ?? Date.now)(), wallNow: () => Date.now(),
    speechRequested,
    device: { kodec: makeKodecProbe({ capture: deps.kodec?.capture, models: deps.models, transcribe: speechRequested && deps.transcribe ? deps.transcribe : null }) },
    
    kodecVersion: KODEC_VERSION, seams: deps._startup,
  }) : null
  run?.tracker.running('engine-setup')
  
  
  run?.estimateSpeechAtFreeze(null)
  
  
  
  const speechAdoptable = !!deps.transcribe && deps.makeStt === undefined
  const lease = deps.prepared ? new SessionLoan({ loan: deps.prepared, run, speechAdoptable }) : null
  try {
    return await openProtocolSession(deps, opts, run, lease, quality)
  } catch (e) {
    
    lease?.failed()
    
    if (run) failStartup(run, e)
    throw e
  }
}

async function openProtocolSession(
  deps: SessionDeps, opts: CaptureProtocolOpts, run: StartupRun | null, lease: SessionLoan | null, quality: ResolvedQualityConfig | null,
): Promise<ProtocolSessionHandle> {
  const { transport: t } = deps
  const up = opts.userProtocolId
  const pm = opts.protocolMechanicId
  const correlationId = deps.correlationId ?? mintFallbackCorrelationId()
  const ownCaptureId = opts.captureId != null ? normalizeCaptureId(opts.captureId) : undefined
  
  
  const signal = opts.signal
  if (signal?.aborted) throw new CaptureAbortedError('engine-setup')   
  const read = <T>(p: () => Promise<T>): Promise<T> => signal?.aborted
    ? Promise.reject(new CaptureAbortedError('engine-setup'))
    : raceAbort(p(), signal, () => new CaptureAbortedError('engine-setup'))

  deps.onStatus?.({ status: 'authenticating' })

  
  
  
  const snapshot: SessionAttempt[] = await read(() => t.getSessions(up, pm))
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const open = snapshot.find((a) => !TERMINAL_ATTEMPT_STATUSES.has(a.status))
  const dirty = (why: string): never => {
    throw new SessionDirtyError(
      `the pair (${up}, ${pm}) already has an unfinished attempt (${open?.status}, created ${open?.createdAt}). ` +
      `${why} The Engine sweeps stuck sessions to "abandoned" a few minutes after the last activity, ` +
      'and the position can be retried then.',
    )
  }
  if (open) {
    
    
    
    if (open.status !== 'sending' && open.status !== 'processing') {
      deps.onWarning?.({
        code: 'session.unknown-state',
        message: `the pair has an attempt in the unrecognised state "${open.status}". Treating it as open ` +
          'and refusing to capture. If this state is terminal, the SDK needs to learn it.',
      })
      dirty('An unrecognised open state is never waved through.')
    }
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    if (open.status === 'processing') {
      
      
      
      
      if (deps._refuseSending) {
        if (sameCaptureId(open.captureId, ownCaptureId)) {
          throw new OwnAttemptProcessingError(
            `the pair (${up}, ${pm}) has this same capture in "processing": at least one step finished sending. ` +
            'It may be computing, or cut between steps (the Engine paints a cut attempt "abandoned" 300 s after its last ' +
            'packet). Retry in ~6 min; nothing was touched.',
          )
        }
        throw new PositionBusyError(
          `the pair (${up}, ${pm}) has an attempt in "processing" (another capture: ${open.captureId ?? 'no captureId'}). ` +
          'A replay never restarts a session; nothing was touched.',
        )
      }
      
      
      
      
      
      
      
      if (open.captureId == null) throw new SessionDirtyError(
        `the pair (${up}, ${pm}) has an attempt in "processing" (created ${open.createdAt}): at least one step ` +
        'finished sending. It may be complete and being computed, or cut between steps; if it was cut, the Engine ' +
        'treats it as abandoned about 5 min after its last packet, and then a retry can start. If every step was ' +
        'sent and the engines never close it, it stays in "processing" and only the Engine can resolve it.',
      )
      
      
      if (sameCaptureId(open.captureId, ownCaptureId)) {
        throw new SessionDirtyError(
          `the pair (${up}, ${pm}) has an attempt in "processing" (created ${open.createdAt}) with this same captureId: at ` +
          'least one step finished sending, and the Engine would discard what this capture sends again. To start over, use ' +
          'a new captureId on every page load, or wait until the Engine closes the attempt, about 5 min after its last packet.',
        )
      }
      
    }
    
    
  }

  
  const plan = await read(() => t.getPlan(up, pm))
  if (plan.flowMode !== 'fixed') {
    throw new FlowUnsupportedError(`mechanic ${pm} has flowMode="${plan.flowMode}"; only "fixed" is supported`)
  }
  if (plan.steps.length === 0) throw new FlowUnsupportedError(`mechanic ${pm} returned an empty plan`)

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  let restartedOver: 'sending' | 'processing' | null = null
  if (open?.status === 'sending') {
    if (deps._refuseSending) {
      const ours = sameCaptureId(open.captureId, ownCaptureId)
      if (ours || !deps._foreignSendingToEngine) {
        throw new PositionBusyError(
          `the pair (${up}, ${pm}) has an attempt in "sending" (${ours ? 'this same capture, still open' : `another capture: ${open.captureId ?? 'no captureId'}`}). ` +
          'A replay never restarts a session; nothing was touched.',
        )
      }
      
    } else {
      if (plan.steps[0]?.order !== 1) {
        dirty(`This attempt could be restarted, but the plan's first step is order ${plan.steps[0]?.order} ` +
          'and the Engine only recognises a restart on step 1.')
      }
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      restartedOver = 'sending'
      deps.onWarning?.({
        code: 'session.restarted-over-open',
        
        
        
        
        
        
        
        message: 'the pair had an attempt still in "sending". If it is a live capture, the Engine keeps it for this ' +
          "/context and closes it when this capture's first packet arrives: that attempt is lost. If it is a recording " +
          '(a reservation, or a recording being sent) whose reservation has not run out, the Engine protects it: ' +
          '/context answers 409 POSITION_RESERVED and closes nothing, unless the capture is repeated with ' +
          'discardPending: true after the person confirms. An attempt that has already expired, recording or not, ' +
          'the Engine closes at /context.',
      })
    }
  }
  
  
  
  
  if (open?.status === 'processing' && !deps._refuseSending) {
    if (plan.steps[0]?.order !== 1) {
      dirty(`This attempt could be restarted, but the plan's first step is order ${plan.steps[0]?.order} ` +
        'and the Engine only recognises a restart on step 1.')
    }
    deps.onWarning?.({
      code: 'session.restarted-over-open',
      
      
      message: 'the pair had an attempt in "processing" from another capture. If it is a live capture, the ' +
        "Engine closes it when this capture's first packet arrives, and that attempt is lost; if it was already complete and " +
        'still being computed, the Engine keeps it instead: the packet is answered 409 ATTEMPT_COMPLETE and this capture ends ' +
        'with E_CONFLICT. If it is a recording being processed, /context answers 409 POSITION_RESERVED and closes nothing.',
    })
    restartedOver = 'processing'
  }
  
  const cancelScopedToCapture = restartedOver !== null
  
  
  
  warnUnknownTranscribeSteps(deps.transcribeSteps, plan, deps.onWarning)
  
  
  warnTranscribeStepsWithoutTranscribe(deps.transcribeSteps, deps.transcribe, deps.onWarning)
  
  
  if (!deps._refuseSending && opts.transcribe !== false) warnVoiceStepsWithoutTranscription(plan, deps.transcribe, deps.transcribeSteps, deps.onWarning)

  
  
  
  
  
  await read(() => assertCadenceDue(t, up, pm, plan, opts))

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  let interpreted: boolean | null = null
  if (!deps._skipProtocolRead) try {
    const protocol = await read(() => t.getProtocol(up))
    interpreted = protocol.interpreted
    if (protocol.mechanics.find((m) => m.protocolMechanicId === pm)?.completed) {
      deps.onWarning?.({ code: 'position.completed', message: `position ${pm} is already marked completed for this enrolment` })
    }
    
    
    if (protocol.baselineWarning?.missing || protocol.baselineWarning?.expired) {
      deps.onWarning?.({
        code: 'baseline.warning',
        message: protocol.baselineWarning.message ||
          (protocol.baselineWarning.missing ? 'this user has no baseline' : 'this user\'s baseline has expired'),
      })
    }
  } catch (e) {
    if (e instanceof CaptureAbortedError) throw e   
     
  }

  
  
  
  
  
  
  const mapped = deps.subcontextByMechanic?.[plan.mechanicName]
  const taxonomy: Taxonomy2 = {
    ...deps.taxonomy,
    ...(mapped ? { subcontextId: mapped } : {}),
    ...(opts.taxonomy ?? {}),
  }
  validateTaxonomy(taxonomy)

  
  
  
  
  
  
  const sleepBand = opts.sleepBand ?? deps.sleepBand
  
  
  
  
  
  
  
  const notInterpreted = deps._notInterpreted === true || interpreted === false
  
  if (notInterpreted) deps.onWarning?.({ code: 'protocol.not-interpreted', message: 'the Engine says this protocol is not interpreted (interpreted: false): no taxonomy is sent and no analysis asked for, even if triggerAnalysis or a taxonomy were passed; interpretation will be null' })
  const triggerAnalysis = notInterpreted ? false : opts.triggerAnalysis !== false
  const sentTaxonomy = notInterpreted ? null : taxonomy
  
  if (signal?.aborted) throw new CaptureAbortedError('engine-setup')
  const state = new SessionState(deps, plan, up, pm, correlationId, sleepBand, ownCaptureId ?? mintCaptureId(), triggerAnalysis,
    opts.interpretation ?? 'engine', { results: opts.results ?? 'fetch', stepOrder: opts.stepOrder ?? 'strict', cancelScopedToCapture,
      quality, onQualityFlags: opts.onQualityFlags, source: opts.source })
  state.startupRun = run
  if (lease) state.attachLease(lease)
  
  
  let noticePart: 'face' | 'speech' = 'face'
  
  
  const vision = visionStart(run, deps.startup?.timeouts.vision ?? null)
  
  let sttAbandoned = false
  const cbs: FrameSourceCallbacks = {
    onCameraReady: vision.onCameraReady,
    onFrame: (f, x) => state.pushFrame(f, x),
    onLive: deps.onLive, onSignals: deps.onSignals, onLandmarks: deps.onLandmarks,
    onStarted: opts.onStarted,
    
    
    
    
    
    
    
    onTranscriptionCut: (cut) => {
      const reason = sttCutReason(cut)
      deps.onWarning?.({
        code: 'stt.cut',
        message: `kodec cut the transcription mid-session${reason ? `: ${reason}` : ''}`,
        cut,
      })
    },
    
    
    
    
    
    
    
    
    
    onCodecError: (detail) => {
      const code = codecErrorCode(detail)
      
      
      if (code === 'prepared-stale' || code === 'prepared-already-adopted') {
        const fields = preparedNoticeFields(detail)
        lease?.notice(code as PreparedNoticeCode, noticePart)
        try { deps.onWarning?.(preparedNoticeWarning(code as PreparedNoticeCode, noticePart, fields)) } catch {   }
        return
      }
      
      
      
      if (code === 'prepared-face-lost') {
        lease?.noteFaceReloaded()
        state.rearmFirstFrame(deps.startup?.timeouts.vision.totalMs ?? (deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { deps.onWarning?.(preparedFaceLostWarning(detail)) } catch {   }
        return
      }
      
      
      
      if (code === 'face-context-lost') {
        state.rearmFirstFrame(deps.startup?.timeouts.vision.totalMs ?? (deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { deps.onWarning?.(faceContextLostWarning()) } catch {   }
        return
      }
      
      
      if (isKodecReloadStall(detail)) return
      
      
      if (isFaceReloadFailure(detail) && state.failFirstFrame(new CaptureStartError(
        'the face models stopped working as the capture started and could not be loaded again',
        { stage: 'first-frame', reason: 'error', faceReloadFailed: true },
      ))) {
        codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
        state.noteCodecErrors(codecErrorCounts)
        return
      }
      
      
      
      
      if (isStallOfEndedVideo(code, opts.source)) return
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      if (opts.source.type === 'webcam' && code === 'track-ended' && trackKind(detail) === 'video' && state.failStartup(new CaptureStartError(
        WEBCAM_ENDED_AT_START, { stage: 'source', reason: 'error' },
      ))) {
        codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
        state.noteCodecErrors(codecErrorCounts)
        return
      }
      if (opts.source.type !== 'webcam') {
        if (code === 'track-ended' && trackKind(detail) === 'video') { state.noteSourceEnded(); return }
        
        
        if (code === 'track-ended' && opts.source.type === 'video') { state.noteSourceEnded(); return }
        if (code === 'capture-stalled' && state.hasSourceEnded()) return
      }
      
      if (code === 'capture-stalled') state.noteCodecStalled((detail as { cause?: unknown } | null)?.cause)
      
      
      
      codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
      state.noteCodecErrors(codecErrorCounts)
      
      
      
      
      if (code === 'track-ended') state.captureLost(trackKind(detail))
      if (seenCodecErrors.has(code)) return
      seenCodecErrors.add(code)
      deps.onWarning?.({
        code: 'codec.error',
        
        message: `${isSdkRaisedCodecError(detail) ? 'the SDK raised' : 'kodec raised'} "${code}"${codecErrorMessage(detail) ? `: ${codecErrorMessage(detail)}` : ''}. `
          + 'Repeats of this same code are not re-reported.',
        cut: detail,
      })
    },
    
    
    
    
    
    
    
    
    
    
    
    
    onCodecEvent: (name, detail) => {
      
      
      
      if (sttAbandoned && (name.startsWith('transcript') || name === 'local-transcription-enabled')) return
      
      
      
      if (name === 'load-stage' && run) {
        try { run.tracker.loadStage(detail) } catch {   }
      }
      codecFacts.note(name, detail)
      noteCodecEventWarnings(name, detail, warnedCodecFacts, deps.onWarning)
      if (name === 'capture-quality') state.noteCaptureQuality(num(detail, 'fps'))
      
      
      
      if (name === 'transcript-discarded') {
        const placed = state.noteStepDiscard(detail)
        if (placed?.first) noteStepDiscardWarning(placed.step, detail, deps.onWarning)
      }
      deps.onCodecEvent?.(name, detail)
    },
  }
  
  
  
  const seenCodecErrors = new Set<string>()
  const codecErrorCounts: Record<string, number> = {}
  
  
  
  const codecFacts = new CodecFacts()
  const warnedCodecFacts = new Set<string>()
  state.attachCodecFacts(codecFacts)
  
  
  
  const sourceOpts: SourceOpts = {
    audio: wantsMicrophone(deps.transcribe), models: deps.models, channels: deps.channels, kodec: deps.kodec,
    mediaClock: opts.mediaClock, gaze: opts.gaze,
    ...(deps._KodecCtor ? { _KodecCtor: deps._KodecCtor } : {}),
    ...(lease ? { prepared: lease.loan } : {}),
    ...(deps.keeper ? {
      keepAtStop: () => deps.keeper!.keepAtStop(lease?.loan ?? null),
      returnKept: (r: KeptReturn) => deps.keeper!.returnKept(r),
    } : {}),
  }
  run?.tracker.done('engine-setup')
  const source: FrameSource = deps.makeSource
    ? deps.makeSource(cbs, sourceOpts)
    : new KodecFrameSource(cbs, deps.fps && deps.fps > 0 ? deps.fps : undefined, sourceOpts)
  
  
  
  
  state.attachSource(source)
  
  if (opts.gaze) {
    const win = deps._gazeWindow !== undefined ? deps._gazeWindow : (typeof window !== 'undefined' ? window : null)
    state.attachGazeWindowWatch(watchGazeWindow(opts.gaze, (w) => deps.onWarning?.(w), win))
  }
  
  
  
  let phase: StartupStage = 'camera'
  const stageNow = (): StartupStage => (run ? stageInFlight(run, LIVE_STAGES) : undefined) ?? phase
  const untilAbort = <T>(p: Promise<T>): Promise<T> => raceAbort(p, signal, () => new CaptureAbortedError(stageNow()))
  
  const firstFrameAbort = signal ? new AbortController() : null
  
  
  const abortStart = (e: CaptureAbortedError): void => {
    if (run) failAborted(run, e)
    state.teardownAborted()
  }
  try {
    
    await vision.start(opts.source.type, (limits) => lease
      ? lease.track(source, source.start(opts.source, limits))
      : source.start(opts.source, limits), untilAbort,
      { ownsLoadClock: source.ownsLoadClock === true, signal: signal ?? undefined })
    phase = 'first-frame'
    
    
    if (opts.source.type === 'video') state.watchVideoEnd(opts.source.el)
    
    run?.tracker.running('first-frame')
    
    
    await untilAbort(assertVideoPlaying(opts.source, { sleep: deps._sleep }))
    
    
    
    await untilAbort(state.waitForFirstFrame(
      deps._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS, deps._firstFrameSignal ?? firstFrameAbort?.signal,
      opts.source.type === 'webcam' ? 'webcam' : 'media',
    ))
    run?.tracker.done('first-frame')
  } catch (e) {
    if (e instanceof CaptureAbortedError) {
      firstFrameAbort?.abort()
      
      lease?.noteAbort()
      
      abortStart(e)
      
      
      if (lease) await lease.afterTeardown(LOAN_SETTLE_CAP_MS)
      throw e
    }
    
    if (run) failCameraStart(run, e)
    
    
    
    
    
    
    
    
    state.teardownPublic()
    throw e   
  }

  
  if (deps.transcribe && deps.makeStt !== null) {
    
    
    const caps = run && deps.startup ? deps.startup.timeouts : null
    let stt: SttProvider | null = null
    let starting: Promise<void> | null = null
    
    
    
    const abandon = (late: SttProvider, pending: Promise<void>): void => {
      sttAbandoned = true
      pending.then(
        () => { try { void Promise.resolve(late.stop()).catch(() => {}) } catch {   } },
        () => {},
      )
    }
    try {
      
      
      
      
      
      
      
      
      
      
      const make = deps.makeStt
        ?? ('kodec' in source ? makeKodecStt(source as unknown as KodecSttHost, {
          
          canTranscribe: caps ? boundTranscriptionGate(canTranscribe, caps.gateMs, () => run?.noteTranscriptionGate({
            possible: null, pending: true, blocker: null, effectiveExecutor: null, expectedArtifact: null, vetoProvisional: null,
          })) : canTranscribe,
          
          
          awaitVideoProof: makeAwaitVideoProof({ learnedState, tolerableStallMs }),
          
          ...(caps ? { limits: { totalMs: caps.speech.totalMs, stallMs: caps.speech.stallMs, ...(signal ? { signal } : {}) } } : {}),
        }) : null)
      if (!make) throw new Error(NO_STT_PROVIDER)
      stt = make(deps.transcribe)
      
      run?.tracker.noteStallInForce('speech', sttStallMsInForce(stt))
      
      
      
      const audio = (source as { mediaStream?: MediaStream | null }).mediaStream ?? undefined
      phase = 'speech'
      run?.tracker.running('speech')
      noticePart = 'speech'
      lease?.sttStarting()
      starting = stt.start(audio && audio.getAudioTracks().length > 0 ? audio : undefined)
      lease?.sttStartIs(starting)
      
      
      const totalMs = caps && stt.ownsLoadClock !== true ? caps.speech.totalMs : null
      
      await state.untilStartupFails(untilAbort(raceDeadline(starting, totalMs, () => new SpeechTimeout(totalMs ?? 0))))
      state.noteTranscriptionLoad(transcriptionLoadOf(source))
      run?.tracker.done('speech')
      stt.pause?.()     
      state.attachStt(stt)
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      if (deps.transcribeSteps != null && (!stt.pause || !stt.resume)) {
        deps.onWarning?.({
          code: 'transcribeSteps.noGate',
          message: 'transcribeSteps was declared, but this SttProvider is missing pause() and/or ' +
            'resume() (both are optional on SttProvider), so the gate cannot do anything: every step ' +
            'transcribes regardless of its type — or, if pause() exists without resume(), the session ' +
            'transcribes NOTHING at all, on every step, silently.',
        })
      }
      
      
      
      deps.onStatus?.({ status: 'transcribing' })
    } catch (e) {
      
      
      
      
      if (!(e instanceof CaptureAbortedError)) state.noteTranscriptionLoad(transcriptionLoadOf(source))
      if (e instanceof CaptureAbortedError) {
        if (stt && starting) abandon(stt, starting)
        abortStart(e)
        throw e
      }
      if (state.isStartupFailure(e)) {
        
        
        
        
        if (stt && starting) abandon(stt, starting)
        run?.tracker.failed('speech', 'aborted', { quiet: true })
      } else if (e instanceof SpeechTimeout && stt && starting) {
        abandon(stt, starting)
        run?.tracker.failed('speech', 'timeout')
        deps.onWarning?.({
          code: 'stt', reason: 'timeout', stage: 'speech', message: e.message,
          ...(run ? { messageKey: 'speech.timeout' as const, userMessage: run.tracker.text('speech.timeout') } : {}),
        })
      } else {
        
        
        
        
        
        if (e instanceof KodecSttRefused && e.fromPrecheck) lease?.sttRefusedByPrecheck()
        const blocker = sttBlockerOf(e)
        
        
        
        const missing = blocker ? null : sttRuntimeMissingOf(e)
        
        
        
        const integrity = !blocker && !missing && sttIntegrityFailed(e)
        if (run) {
          if (blocker) { run.tracker.skipped('speech', blocker); run.noteGateRefused(blocker) }
          else run.tracker.failed('speech', missing ? 'network' : integrity ? 'integrity' : 'error')
        }
        deps.onWarning?.({ code: 'stt', message: `STT unavailable: ${String(e)}`,
                           ...(blocker ? { blocker } : {}),
                           ...(missing ? { stage: 'speech' as const, subStage: 'stt-runtime' as const, reason: 'network' as const, cut: missing } : {}),
                           ...(integrity ? { stage: 'speech' as const, subStage: 'stt-weights' as const, reason: 'integrity' as const } : {}),
                           ...(blocker && run ? { messageKey: 'speech.unavailable' as const, userMessage: run.tracker.text('speech.unavailable') } : {}) })
      }
    } finally {
      
      lease?.sttSettled()
    }
  } else {
    run?.tracker.skipped('speech', 'not-requested')
    lease?.noSpeech()
  }

  
  
  
  const lostAtStartup = state.closeStartup()
  if (lostAtStartup) {
    if (run) failCameraStart(run, lostAtStartup)
    state.teardownPublic()
    throw lostAtStartup
  }
  phase = 'engine-session'
  run?.tracker.running('engine-session')
  
  if (signal?.aborted) { const e = new CaptureAbortedError('engine-session'); abortStart(e); throw e }

  
  
  const streamHandlers = state.streamHandlers()
  const openOwnStream = () => openProtocolStream(t, up, streamHandlers, { _sleep: deps._sleep })
  state.attachStream(deps._streams ? deps._streams.forCapture(up, streamHandlers, openOwnStream) : openOwnStream())

  
  
  
  
  
  const contextCalls = (async () => {
    if (deps._processorContext) {
      
      await t.postContext(up, pm, sentTaxonomy, { captureId: state.captureId, ...deps._processorContext })
    } else if (opts.discardPending === true) {
      await t.postContext(up, pm, sentTaxonomy, undefined, { discardPending: true })
    } else {
      await t.postContext(up, pm, sentTaxonomy)
    }
    if (deps.query && !signal?.aborted) await t.patchQuery(up, pm, deps.query)
  })()
  try {
    try {
      await raceAbort(contextCalls, signal, () => new CaptureAbortedError('engine-session'))
    } catch (e) {
      if (!(e instanceof CaptureAbortedError)) throw e
      await contextCalls
    }
  } catch (e) {
    
    if (signal?.aborted) {
      const aborted = new CaptureAbortedError('engine-session', { cause: e })
      if (run) failAborted(run, aborted)
      
      
      
      if (e instanceof ProtocolConflictError) state.teardownAborted()
      else await state.abort()
      throw aborted
    }
    
    if (run) { run.tracker.failed('engine-session', 'error'); run.finish('rejected', e) }
    
    
    source.stop()
    state.teardownPublic()
    
    
    
    const reserved = e instanceof ProtocolConflictError && e.reason === 'POSITION_RESERVED'
    
    
    const completed = e instanceof ProtocolConflictError && e.reason === 'POSITION_ALREADY_COMPLETED'
    deps.onWarning?.({
      code: 'context.failed',
      message: reserved
        ? `POST /context was refused with 409 POSITION_RESERVED (${String(e)}): another capture holds the position ` +
          '(see the error\'s holder). The Engine created and closed nothing, so the pair is not dirty and must NOT be ' +
          'invalidated server-side: that would close the holder\'s attempt.'
        
        
        : cancelScopedToCapture && !completed
          ? `POST /context or PATCH /query failed (${String(e)}). The pair has a previous attempt in "${restartedOver}", ` +
            'which this capture was restarting: do not invalidate the pair server-side with a /cancel without a ' +
            'captureId, which would close that attempt even if it is complete. A /cancel with ?captureId= of this capture ' +
            'closes nothing else.'
          : `POST /context or PATCH /query failed (${String(e)}). If the session had already been created, ` +
            'this pair may now be dirty and need to be invalidated server-side.',
    })
    throw e
  }

  
  
  if (run) await raceAbort(run.deviceSettled(), signal, () => new Error('aborted')).catch(() => {})
  if (signal?.aborted) {
    const e = new CaptureAbortedError('engine-session')
    if (run) failAborted(run, e)
    
    await state.abort()
    throw e
  }

  state.setSnapshot(snapshot)
  deps.onStatus?.({ status: 'capturing' })
  
  run?.tracker.done('engine-session')
  run?.finish('resolved')
  return state.handle()
}



const STATES = new WeakMap<ProtocolSessionHandle, SessionState>()
/** @internal */ export function _sessionState(h: ProtocolSessionHandle): SessionState {
  const st = STATES.get(h)
  if (!st) throw new Error('not a session handle')
  return st
}



const reportedCancel = (c: { cancelled: boolean; reason: string | null }): { cancelled: boolean; reason: string | null } =>
  ({ cancelled: c.cancelled, reason: c.reason })


class SessionState {
  
  private torn = false                 
  private invalid = false              
  
  
  private invalidCause: { code: ProtocolErrorCode | 'E_USAGE'; stepOrder: number | null; lastStep: boolean } | null = null
  private invalidatedEmitted = false

  markInvalid(code: ProtocolErrorCode | 'E_USAGE', stepOrder: number | null): void {
    if (this.invalidCause == null) {
      this.invalidCause = { code, stepOrder, lastStep: stepOrder != null && stepOrder === this.lastStepOrder() }
    }
    this.invalid = true
  }
  
  
  private cancelInFlight: Promise<void> | null = null
  
  
  
  
  private cutAnalyzeStream: (() => void) | null = null
  
  private stopPromise: Promise<CaptureOutcome> | null = null
  
  
  private abortPromise: Promise<void> | null = null
  
  
  private terminal: CaptureOutcome['status'] | null = null
  private lastResult: ProtocolResultEvent | null = null
  private lastInterpretation: string | null = null
  private lastStructured: unknown = null
  private completedSeen = false        
  private processingFailed = false     
  private analysisFailed = false       
                                        
  private interpretationDone = false   
  private resultsDelivered = false     
                                        
  
  
  
  
  private detailsDelivered = false
  private finalSentAt = 0              
  
  
  
  
  private streamEverConnected = false
  private interpretationSource: InterpretationSource | null = null
  
  private streamDropsDuringWait: number | null = null
  private waitingForInterpretation = false
  private wakeInterpretationWait: () => void = () => {}
  private interpretationWake = new Promise<void>((r) => { this.wakeInterpretationWait = r })

  
  
  
  
  private endedByOverride: 'abort' | 'error' | null = null
  
  
  private cancelOutcome: { cancelled: boolean; reason: string | null } | null = null
  
  
  
  private lastFinalInFlight = false
  
  
  
  
  private sttDiagnosticsCaptured = false
  private sttDiagnosticsSnapshot: SttDiagnostics | null = null

  
  private activeStep: number | null = null    
  private batcher: StepBatcher | null = null
  private readonly completed = new Set<number>()
  private partialTimer: ReturnType<typeof setInterval> | null = null
  
  
  
  
  
  
  private stepEndsAt: number | null = null
  private leadFlush: ReturnType<typeof setTimeout> | null = null

  private inFinalLead(): boolean {
    return this.stepEndsAt != null && this.now() >= this.stepEndsAt - FINAL_FLUSH_LEAD_MS
  }
  
  private runWake: (() => void) | null = null
  
  
  private finalGapWaitMs = 0
  
  
  
  private closingBatcher: StepBatcher | null = null
  private stepStartedAt = 0
  private poselessDropped = 0
  
  
  
  
  
  
  
  
  
  
  private noFeaturesMetaCount = 0
  private pendingUsage: SendOutcome | null = null   

  
  
  
  
  private readonly stepWindows: StepWindow[] = []
  
  
  private readonly stepMediaPids = new Map<number, string | null>()
  private readonly speechAcc = new SpeechAccumulator()
  
  
  private readonly stepsTranscription: { order: number; type: string; transcribed: boolean }[] = []
  
  
  
  
  private readonly stepDiscards = new StepDiscards()
  
  
  noteStepDiscard(detail: unknown): { step: number; first: boolean } | null {
    let lastEndedTranscribed: number | null = null
    for (let i = this.stepWindows.length - 1; i >= 0; i--) {
      if (this.stepTranscribed(this.stepWindows[i].step)) { lastEndedTranscribed = this.stepWindows[i].step; break }
    }
    
    
    
    
    
    const windows = this.activeStep != null
      ? [...this.stepWindows, { step: this.activeStep, startedMs: this.stepStartedAt, endedMs: Number.POSITIVE_INFINITY }]
      : this.stepWindows
    return this.stepDiscards.note(detail, {
      open: this.activeStep,
      openTranscribed: this.activeStep != null && this.stepTranscribed(this.activeStep),
      lastEndedTranscribed,
      windows,
    })
  }
  
  
  private codecErrors: Record<string, number> | null = null
  noteCodecErrors(counts: Record<string, number>): void { this.codecErrors = { ...counts } }
  
  
  
  
  
  
  private codecFacts: CodecFacts | null = null
  attachCodecFacts(facts: CodecFacts): void { this.codecFacts = facts }
  
  
  private flushTimedOut: boolean | null = null
  private flushMs: number | null = null

  
  private source: FrameSource | null = null
  private stt: SttProvider | null = null
  private closeStreamFn: () => void = () => {}
  private snapshot: SessionAttempt[] = []
  
  readonly abortCtrl = new AbortController()

  private firstFrameSeen = false
  private firstFrameWaiters: (() => void)[] = []
  
  
  private firstFrameRearmed = false
  private pendingRearmMs: number | null = null
  private firstFrameFailure: Error | null = null
  private activeFirstFrame: { rearm: (ms: number) => void; fail: (e: Error) => void } | null = null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private readonly frameClockMeter = new FrameClockMeter()
  
  startupRun: StartupRun | null = null

  constructor(
    private deps: SessionDeps,
    readonly plan: ProtocolPlan,
    private up: string,
    private pm: string,
    
    
    
    
    readonly correlationId: string,
    
    
    
    private sleepBand: boolean | undefined,
    
    
    
    readonly captureId: string,
    
    
    private triggerAnalysis: boolean = true,
    
    private interpretationMode: InterpretationMode = 'engine',
    
    
    
    
    extra: {
      results: 'fetch' | 'skip'; stepOrder: 'strict' | 'any'; cancelScopedToCapture?: boolean
      quality?: ResolvedQualityConfig | null; onQualityFlags?: (e: QualityFlagsEvent) => void
      
      source?: CaptureSource
    } = { results: 'fetch', stepOrder: 'strict' },
  ) {
    this.resultsMode = extra.results
    this.requestedSource = extra.source ?? null
    this.device = deviceForSource(this.requestedSource)
    this.cancelScopedToCapture = extra.cancelScopedToCapture === true
    this.anyOrder = extra.stepOrder === 'any'
    this.startQualityWatch(extra.quality ?? null, extra.onQualityFlags)
    this.watchVisibility()
  }

  
  
  
  
  
  
  private monitor: QualityMonitor | null = null
  private disarmQualityTick: (() => void) | null = null
  
  private armQualityTick: (() => () => void) | null = null
  private qualitySummary: QualitySummary | null = null
  private startQualityWatch(quality: ResolvedQualityConfig | null, onQualityFlags: ((e: QualityFlagsEvent) => void) | undefined): void {
    if (!quality) return
    const live = this.deps._qualityMode !== 'replay'
    const m = new QualityMonitor(quality, { mode: live ? 'live' : 'replay', now: () => this.now(), onChange: live ? onQualityFlags : undefined, startWall: null })
    this.monitor = m
    if (!live) return
    const arm = this.deps._qualityTimer ?? ((fn: () => void, ms: number) => {
      const id = setInterval(fn, ms)
      ;(id as unknown as { unref?: () => void }).unref?.()
      return () => clearInterval(id)
    })
    this.armQualityTick = () => arm(() => { m.tick() }, QUALITY_TICK_MS)
  }
  
  noteCodecStalled(cause: unknown): void { this.monitor?.codecStalled(cause) }
  
  private qualityNow(): QualitySummary | null { return this.monitor ? this.monitor.summary() : this.qualitySummary }
  private closeQualityWatch(): void {
    this.armQualityTick = null
    try { this.disarmQualityTick?.() } catch {   }
    this.disarmQualityTick = null
    if (this.monitor) this.qualitySummary = this.monitor.summary()
    this.monitor = null
  }
  
  private readonly resultsMode: 'fetch' | 'skip'
  
  
  private readonly cancelScopedToCapture: boolean
  
  
  private readonly anyOrder: boolean
  
  
  private held: { order: number; batcher: StepBatcher } | null = null
  
  private closingFinalOrder: number | null = null
  
  
  
  
  
  private finalsQueue: Promise<void> | null = null
  private queuedFinals = new Set<StepBatcher>()
  
  
  private cameraLostWhileHeld = false

  
  
  private get finalAsksEngine(): boolean { return this.triggerAnalysis && this.interpretationMode === 'engine' }

  
  private throttle = new ThrottleWatch()
  noteCaptureQuality(fps: number | null): void {
    if (this.torn) return
    const step = this.activeStep
    if (!this.throttle.onWindow(fps, step != null)) return
    const base = this.throttle.baselineFps
    this.deps.onWarning?.({
      code: 'capture.throttled',
      
      
      
      
      message: `kodec's frame rate collapsed to ${fps} fps from a baseline of ${base} fps in this ` +
        'session, for 3 windows in a row. Typical causes: a hidden tab, or a window that is covered ' +
        'and no longer composited (a visible but covered window can run its rendering loop at ~1 Hz ' +
        'and capture ~1 fps). Frames sent in this stretch are likely sparse.',
      stepOrder: step!,
    })
  }

  
  hiddenMs: number | null = typeof document === 'undefined' ? null : 0
  private hiddenSince: number | null = null
  private onVisibility: (() => void) | null = null
  private watchVisibility(): void {
    if (typeof document === 'undefined') return
    if (document.hidden) { this.hiddenSince = this.now(); this.monitor?.setHidden(true) }
    this.onVisibility = () => {
      if (document.hidden) { if (this.hiddenSince == null) this.hiddenSince = this.now() }
      else this.closeHiddenSpan()
      
      this.monitor?.setHidden(document.hidden)
    }
    document.addEventListener('visibilitychange', this.onVisibility)
  }
  private closeHiddenSpan(): void {
    if (this.hiddenSince == null) return
    this.hiddenMs = (this.hiddenMs ?? 0) + (this.now() - this.hiddenSince)
    this.hiddenSince = null
  }

  
  
  
  private now(): number { return (this.deps._now ?? Date.now)() }
  
  private windowsNow(): number { return this.deps._windowsNow ? this.deps._windowsNow() : this.now() }

  
  private outcomeDeadlineMs(): number { return this.deps.outcomeDeadlineMs ?? OUTCOME_DEADLINE_MS }

  private sleep(ms: number): Promise<void> {
    return this.deps._sleep
      ? this.deps._sleep(ms)
      : new Promise((r) => { const t = setTimeout(r, ms); (t as unknown as { unref?: () => void }).unref?.() })
  }

  private status(s: ProtocolStatusEvent['status'], stepOrder?: number): void {
    if (s === 'invalidated') this.invalidatedEmitted = true
    if (s === 'complete' || s === 'timeout' || s === 'invalidated' || s === 'cancelled') this.terminal = s
    this.deps.onStatus?.(stepOrder == null ? { status: s } : { status: s, stepOrder })
  }

  
  
  
  
  private captureSttDiagnostics(): void {
    if (this.sttDiagnosticsCaptured) return
    this.sttDiagnosticsCaptured = true
    this.sttDiagnosticsSnapshot = this.stt?.diagnostics?.() ?? null
  }

  attachSource(source: FrameSource): void { this.source = source }

  
  private unwatchGazeWindow: (() => void) | null = null
  attachGazeWindowWatch(stop: () => void): void { this.unwatchGazeWindow = stop }
  
  
  private closeGazeWindowWatch(): void {
    try { this.unwatchGazeWindow?.() } catch {   }
    this.unwatchGazeWindow = null
  }

  
  
  
  private readonly requestedSource: CaptureSource | null
  private readonly device: SessionDevice | null
  private trackRead = false
  
  private lease: SessionLoan | null = null
  attachLease(lease: SessionLoan): void { this.lease = lease }
  attachStt(stt: SttProvider): void { this.stt = stt }
  
  private transcriptionLoad: SessionReport['transcriptionLoad'] = null
  noteTranscriptionLoad(v: SessionReport['transcriptionLoad']): void { this.transcriptionLoad = v }
  attachStream(close: () => void): void { this.closeStreamFn = close }
  setSnapshot(snapshot: SessionAttempt[]): void { this.snapshot = snapshot }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private sourceEnded = false
  
  
  
  noteSourceEnded(): void {
    if (this.sourceEnded) return
    this.sourceEnded = true
    this.monitor?.sourceEnded()
    if (this.activeStep != null && !this.torn && !this.invalid) {
      this.deps.onWarning?.({ code: 'source.ended', stepOrder: this.activeStep,
        message: `the capture source ended during step ${this.activeStep}: the step closes with the frames it got, and no later step can be captured` })
    }
    try { this.runWake?.() } catch {   }
  }
  private unwatchVideoEnd: (() => void) | null = null
  watchVideoEnd(el: HTMLVideoElement): void {
    const onEnded = () => this.noteSourceEnded()
    el.addEventListener('ended', onEnded)
    this.unwatchVideoEnd = () => el.removeEventListener('ended', onEnded)
  }
  hasSourceEnded(): boolean { return this.sourceEnded }
  private sourceEndedError(order: number): SessionInvalidError {
    return new SessionInvalidError(
      `step ${order} cannot open: the capture source ended (the file or stream finished), so no ` +
      'further step can be captured in this session. Call abort() or stop() — the position is cancelled.',
    )
  }

  captureLost(kind: string | null): void {
    if (kind !== 'video' || this.torn || this.invalid) return
    if (this.anyOrder && this.activeStep == null && this.held != null) { this.cameraLostWhileHeld = true; return }
    const last = this.lastStepOrder()
    if (this.activeStep == null && this.stepWindows.some((w) => w.step === last)) return
    const stepOrder = this.activeStep
    this.markInvalid('E_CAPTURE_LOST', stepOrder)
    this.deps.onError?.(protocolError('E_CAPTURE_LOST',
      `the camera's video track ended${stepOrder != null ? ` during step ${stepOrder}` : ''}: the capture cannot be completed. Call abort().`,
      stepOrder != null ? { stepOrder } : {}))
    this.status('invalidated', stepOrder ?? undefined)
  }

  
  
  
  
  shouldCancelInvalid(): boolean {
    const c = this.invalidCause
    if (!c) return false
    if (c.code === 'E_CONFLICT') return false
    if (c.code === 'E_STEP_LOST' && c.lastStep) return false
    return true
  }

  
  
  
  
  
  
  
  
  
  closingFlags(isLast: boolean, final: boolean): { triggerAnalysis: boolean; mechanicComplete: boolean } {
    if (this.invalid) return { triggerAnalysis: false, mechanicComplete: false }
    return { triggerAnalysis: final && isLast && this.finalAsksEngine, mechanicComplete: final && isLast }
  }

  
  
  waitForFirstFrame(timeoutMs: number, signal?: AbortSignal, source: 'webcam' | 'media' = 'webcam'): Promise<void> {
    
    
    
    if (this.firstFrameFailure) return Promise.reject(this.firstFrameFailure)
    if (this.firstFrameSeen) return Promise.resolve()
    if (signal?.aborted) return Promise.reject(signal.reason)
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      
      let deadline = 0
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        this.firstFrameWaiters = this.firstFrameWaiters.filter((w) => w !== waiter)
        if (this.activeFirstFrame === ctl) this.activeFirstFrame = null
      }
      const waiter = () => { done(); resolve() }
      const onAbort = () => { done(); reject(signal!.reason) }
      
      
      
      const arm = (ms: number, rearmed = false) => {
        clearTimeout(timer)
        deadline = Date.now() + ms
        timer = setTimeout(() => {
          done()
          reject(new CaptureStartError(
            `no usable frame within ${ms}ms ${rearmed ? 'of the face analysis starting to load again' : 'of starting the source'}: kodec produced nothing ` +
            '(model failed to load, WASM/GPU path unavailable, no face detected, or a <video> source ' +
            'that stopped playing)',
            { stage: 'first-frame', reason: 'timeout', source },
          ))
        }, Math.min(ms, 2_147_483_647))
        ;(timer as unknown as { unref?: () => void }).unref?.()
      }
      
      const ctl = { rearm: (ms: number) => arm(Math.max(deadline - Date.now(), ms), true), fail: (e: Error) => { done(); reject(e) } }
      
      arm(this.pendingRearmMs !== null ? Math.max(timeoutMs, this.pendingRearmMs) : timeoutMs)
      this.pendingRearmMs = null
      this.activeFirstFrame = ctl
      signal?.addEventListener('abort', onAbort, { once: true })
      this.firstFrameWaiters.push(waiter)
    })
  }

  
  
  rearmFirstFrame(ms: number): void {
    if (this.firstFrameSeen || this.firstFrameRearmed) return
    this.firstFrameRearmed = true
    if (this.activeFirstFrame) this.activeFirstFrame.rearm(ms)
    else this.pendingRearmMs = ms
  }

  
  failFirstFrame(e: Error): boolean {
    if (this.firstFrameSeen) return false
    if (this.activeFirstFrame) this.activeFirstFrame.fail(e)
    else if (this.firstFrameFailure === null) this.firstFrameFailure = e
    return true
  }

  
  
  
  failStartup(e: Error): boolean {
    if (!this.startupOpen) return false
    if (this.failFirstFrame(e)) return true
    if (this.firstFrameFailure === null) this.firstFrameFailure = e
    for (const cut of [...this.startupCuts]) cut(this.firstFrameFailure)
    return true
  }

  
  
  untilStartupFails<T>(p: Promise<T>): Promise<T> {
    if (this.firstFrameFailure) { p.catch(() => {}); return Promise.reject(this.firstFrameFailure) }
    return new Promise<T>((resolve, reject) => {
      const off = () => { this.startupCuts = this.startupCuts.filter((c) => c !== cut) }
      const cut = (e: Error) => { off(); reject(e) }
      this.startupCuts.push(cut)
      p.then((v) => { off(); resolve(v) }, (err: unknown) => { off(); reject(err) })
    })
  }

  
  isStartupFailure(e: unknown): boolean { return e !== null && e === this.firstFrameFailure }
  private startupCuts: Array<(e: Error) => void> = []

  
  closeStartup(): Error | null {
    this.startupOpen = false
    return this.firstFrameFailure
  }
  private startupOpen = true

  
  handle(): ProtocolSessionHandle {
    const h: ProtocolSessionHandle = {
      plan: this.plan,
      correlationId: this.correlationId,
      captureId: this.captureId,
      step: (order: number) => this.step(order),
      stepTiming: () => this.stepTiming(),
      stop: () => this.stop(),
      abort: () => this.abort(),
    }
    STATES.set(h, this)
    return h
  }

  
  
  
  
  /** @internal */ waitForCapacity(): Promise<void> { return this.batcher?.waitForCapacity() ?? Promise.resolve() }

  pushFrame(frame: BackendFrame, extras?: FrameExtras): void {
    
    
    
    if (!this.trackRead) {
      this.trackRead = true
      if (this.device && this.requestedSource) this.device.track = readVideoTrackSettings(this.source, this.requestedSource)
    }
    
    if (this.monitor && this.armQualityTick) {
      const arm = this.armQualityTick
      this.armQualityTick = null
      this.disarmQualityTick = arm()
    }
    
    this.monitor?.frame(frame, extras?.faceLuma ?? null, this.activeStep)
    
    
    this.frameClockMeter.push(Date.now(), frame.clientTsMs)
    
    
    if (frame.headPose != null && !this.firstFrameSeen) {
      this.firstFrameSeen = true
      for (const w of this.firstFrameWaiters) w()
      this.firstFrameWaiters = []
    }
    if (this.activeStep == null) return
    
    
    
    
    
    
    
    if (frame.headPose == null) { this.poselessDropped++; return }
    
    
    
    
    
    if (frame.featuresMeta == null) this.noFeaturesMetaCount++
    this.batcher?.push(frame)
  }

  
  step(order: number): ProtocolStepHandle {
    return {
      
      
      
      start: (opts) => {
        assertKnownStepOptions(opts, START_OPTIONS, `${order}.start()`)
        if (this.anyOrder) this.anyBeforeOpen(order, opts?.mediaPid)
        this.startStep(order, opts?.mediaPid)
        return Promise.resolve()
      },
      end: () => this.endStep(order),
      run: async (opts) => {
        assertKnownStepOptions(opts, RUN_OPTIONS, `${order}.run()`)
        assertRunDuration(opts, order)
        const { durationMs } = opts
        if (this.anyOrder) this.anyBeforeOpen(order, opts.mediaPid, (st) => checkRunDuration(st, durationMs, this.deps.stepDurations ?? 'warn'))
        
        
        
        
        const durationWarning = this.startStep(order, opts.mediaPid, (st) => checkRunDuration(st, durationMs, this.deps.stepDurations ?? 'warn'))
        emitStepWarning(this.deps.onWarning, durationWarning)
        this.stepEndsAt = this.now() + durationMs
        
        this.leadFlush = setTimeout(() => { this.leadFlush = null; void this.batcher?.flushPartial() },
          Math.max(0, durationMs - FINAL_FLUSH_LEAD_MS))
        ;(this.leadFlush as unknown as { unref?: () => void }).unref?.()
        
        
        
        
        
        await new Promise<void>((r) => {
          const t = setTimeout(() => { this.runWake = null; r() }, durationMs)
          ;(t as unknown as { unref?: () => void }).unref?.()
          this.runWake = () => { clearTimeout(t); this.runWake = null; r() }
        })
        await this.endStep(order, true)
      },
    }
  }

  
  
  stepTiming(): StepTiming | null {
    if (this.activeStep == null || this.invalid || this.torn || this.sourceEnded) return null
    const planned = this.plan.steps.find((s) => s.order === this.activeStep)
    return planned ? timingOf(planned, this.windowsNow() - this.stepStartedAt) : null
  }

  
  
  private startStep(order: number, declaredMediaPid?: string | null,
    precheck?: (step: PlanStep) => ProtocolWarningEvent | null): ProtocolWarningEvent | null {
    if (this.torn) throw new StepSequenceError('the session is already closed')
    if (this.invalid) {
      const c = this.invalidCause
      
      if (this.sourceEnded && c?.code === 'E_CAPTURE_LOST') throw this.sourceEndedError(order)
      throw new SessionInvalidError(
        `step ${order} cannot open: this session already failed` +
        (c ? ` (${c.code === 'E_USAGE' ? 'a 400 the Engine rejected' : c.code}${c.stepOrder != null ? ` on step ${c.stepOrder}` : ''})` : '') +
        '. Call abort() — until then this pair stays locked in this page.',
      )
    }
    if (this.activeStep != null) throw new StepSequenceError(`step ${this.activeStep} is still open`)
    
    
    
    
    const expectedStep = this.anyOrder ? this.anyStep(order) : this.plan.steps.find((s) => !this.completed.has(s.order))
    if (order !== expectedStep?.order) {
      
      
      throw new StepSequenceError(
        this.completed.has(order) ? `step ${order} already ran`
          : this.plan.steps.some((s) => s.order === order)
            ? `step ${order} out of order (expected ${expectedStep?.order})`
            : `step ${order} is not in this mechanic's plan`,
      )
    }
    
    
    
    
    if (this.sourceEnded) {
      this.markInvalid('E_CAPTURE_LOST', order)
      throw this.sourceEndedError(order)
    }
    
    
    const mediaPid = resolveMediaPid(expectedStep, declaredMediaPid)
    const durationWarning = precheck ? precheck(expectedStep) : null
    const isLast = order === this.lastStepOrder()
    
    this.batcher = new StepBatcher(
      (frames, meta) => {
        
        
        
        
        
        
        
        
        const extra = meta.final && (!this.anyOrder || order === this.closingFinalOrder) ? this.takeSpeech(order) : {}
        return this.deps.transport.sendKpnEmo(this.up, this.pm, frames, {
          order: meta.order, final: meta.final, framesJson: meta.framesJson,
          
          
          ...this.closingFlags(this.anyOrder ? order === this.closingFinalOrder : isLast, meta.final),
          
          
          sleepBand: this.sleepBand,
          
          
          
          captureId: this.captureId,
          
          
          mediaId: mediaPid ?? undefined,
          
          
          stepPid: this.anyOrder && STEP_PID.test(expectedStep.pid ?? '') ? expectedStep.pid! : undefined,
          step: order,
          speech: extra.speech,
          sttCutBy: extra.sttCutBy,
          sttByStep: extra.sttByStep,
          signal: this.abortCtrl.signal,
        })
      },
      {
        onDrop: (n) => this.deps.onWarning?.({ code: 'backpressure', message: `dropped ${n} buffered frames`, stepOrder: order }),
        onFailure: (o) => this.reportSendFailure(o, order),
        
        
        
        minFinalGapMs: MIN_FINAL_GAP_MS,
        now: () => this.now(),
        sleep: (ms) => this.sleep(ms),
        
        onGapWait: (ms) => { this.finalGapWaitMs += ms },
        
        onFinalSending: () => { if (order === this.lastStepOrder()) this.lastFinalInFlight = true },
        ...(this.finalsQueue ? { after: this.finalsQueue } : {}),
        
        
        ...(this.deps._replayBatching
          ? { maxBuffered: this.deps._replayBatching.maxBuffered, noDrop: true, maxBytesPerPartial: Infinity }
          : {}),
      },
    )
    this.activeStep = order
    this.throttle.resetForStep()
    this.stepMediaPids.set(order, mediaPid)
    this.stepStartedAt = this.windowsNow()
    this.poselessDropped = 0
    this.noFeaturesMetaCount = 0
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    if (!this.stt?.pause) this.stt?.takeDelta?.()
    
    
    
    
    
    
    
    
    
    
    
    const stepType = expectedStep!.type
    const shouldTranscribe = stepShouldTranscribe(this.deps.transcribeSteps, stepType)
    if (shouldTranscribe) this.stt?.resume?.()
    
    
    
    
    
    
    
    
    
    
    
    
    
    this.stepsTranscription.push({ order, type: stepType, transcribed: shouldTranscribe })
    const batchMs = this.deps.batchMs && this.deps.batchMs > 0 ? this.deps.batchMs : 5_000
    this.stepEndsAt = null   
    this.partialTimer = setInterval(() => {
      
      
      
      if (this.inFinalLead()) return
      void this.batcher?.flushPartial()
    }, batchMs)
    ;(this.partialTimer as unknown as { unref?: () => void }).unref?.()
    this.status('step-started', order)
    
    
    
    
    if (mediaPid === null && expectedStep.media.length > 1 && expectedStep.phases.length === 0) {
      this.deps.onWarning?.({
        code: 'step.media-undeclared',
        message: `step ${order} has ${expectedStep.media.length} media and none was declared, so the Engine will not know ` +
          `which one was shown. Pass step(${order}).start({ mediaPid }) with one of: ${expectedStep.media.map((m) => m.pid).join(', ')}.`,
        stepOrder: order,
      })
    }
    return durationWarning
  }

  private async endStep(order: number, fromRun = false): Promise<void> {
    if (this.activeStep !== order) throw new StepSequenceError(`step ${order} is not the open step`)
    
    
    
    
    
    
    
    
    
    
    let durationWarning: ProtocolWarningEvent | null = null
    if (!fromRun && !this.invalid && !this.torn) {
      const planned = this.plan.steps.find((s) => s.order === order)
      const mode = this.deps.stepDurations ?? 'warn'
      if (planned) durationWarning = checkEnd(planned, this.windowsNow() - this.stepStartedAt, this.sourceEnded && mode === 'enforce' ? 'warn' : mode)
    }
    
    
    this.activeStep = null
    
    
    
    this.stepWindows.push({ step: order, startedMs: this.stepStartedAt, endedMs: this.windowsNow() })
    
    emitStepWarning(this.deps.onWarning, durationWarning)
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    if (order !== this.lastStepOrder() && this.stt?.flush && this.stepTranscribed(order)) {
      try { void this.stt.flush().catch(() => {   }) }
      catch {   }
    }
    this.stt?.pause?.()
    if (this.partialTimer) { clearInterval(this.partialTimer); this.partialTimer = null }
    if (this.leadFlush) { clearTimeout(this.leadFlush); this.leadFlush = null }
    if (this.poselessDropped > 0) {
      this.deps.onWarning?.({
        code: 'frames.noPose',
        message: `${this.poselessDropped} frame(s) dropped for a missing headPose`,
        stepOrder: order,
      })
    }
    
    
    if (this.noFeaturesMetaCount > 0) {
      this.deps.onWarning?.({
        code: 'frames.noFeaturesMeta',
        message: `${this.noFeaturesMetaCount} frame(s) sent with no featuresMeta — the Engine cannot compute arousal for them`,
        stepOrder: order,
      })
    }
    
    
    
    
    
    
    if (order === this.lastStepOrder() && this.stt?.flush) await this.awaitLastFlush()
    if (this.anyOrder) {
      
      
      
      const b = this.batcher!
      this.batcher = null
      this.stepEndsAt = null
      
      
      if (!this.invalid && b.empty) throw new EmptyStepError('step produced no sendable frame')
      this.completed.add(order)
      if (this.invalid) { b.cancel(); this.raiseIfUsage(order); return }
      this.held = { order, batcher: b }
      return
    }
    const b = this.batcher!
    this.batcher = null
    
    
    
    
    
    const isLastStep = order === this.lastStepOrder()
    this.stepEndsAt = null
    this.closingBatcher = b
    const outcome = await this.withStepDeadline(b, order)
    this.closingBatcher = null
    if (isLastStep) this.lastFinalInFlight = false
    
    
    
    
    this.completed.add(order)
    if (!outcome.ok) this.reportSendFailure(outcome, order)
    this.raiseIfUsage(order)     
    
    if (!outcome.ok || this.invalid) return
    this.status('step-complete', order)
    if (order === this.lastStepOrder()) {
      this.finalSentAt = this.now()     
      this.status('processing')
    }
  }

  
  
  private anyStep(order: number): PlanStep {
    const st = this.plan.steps.find((s) => s.order === order)
    if (!st) throw new StepSequenceError(`step ${order} is not in this mechanic's plan`)
    if (this.completed.has(order)) throw new StepSequenceError(`step ${order} already ran`)
    return st
  }

  
  
  private anyStartChecks(order: number, mediaPid?: string | null, precheck?: (step: PlanStep) => ProtocolWarningEvent | null): void {
    if (this.torn) throw new StepSequenceError('the session is already closed')
    if (this.invalid) {
      const c = this.invalidCause
      if (this.sourceEnded && c?.code === 'E_CAPTURE_LOST') throw this.sourceEndedError(order)
      throw new SessionInvalidError(
        `step ${order} cannot open: this session already failed` +
        (c ? ` (${c.code === 'E_USAGE' ? 'a 400 the Engine rejected' : c.code}${c.stepOrder != null ? ` on step ${c.stepOrder}` : ''})` : '') +
        '. Call abort() — until then this pair stays locked in this page.',
      )
    }
    if (this.activeStep != null) throw new StepSequenceError(`step ${this.activeStep} is still open`)
    
    if (this.stopPromise) throw new StepSequenceError('stop() is running')
    const st = this.anyStep(order)
    resolveMediaPid(st, mediaPid)
    precheck?.(st)
  }

  
  
  private anyBeforeOpen(order: number, mediaPid?: string | null, precheck?: (step: PlanStep) => ProtocolWarningEvent | null): void {
    this.anyStartChecks(order, mediaPid, precheck)
    if (this.cameraLostWhileHeld) {
      
      this.cancelPending()
      this.held = null
      this.markInvalid('E_CAPTURE_LOST', order)
      this.deps.onError?.(protocolError('E_CAPTURE_LOST',
        `the camera's video track ended before step ${order} opened: the capture cannot be completed. Call abort().`,
        { stepOrder: order }))
      this.status('invalidated', order)
      throw new SessionInvalidError(
        `step ${order} cannot open: the camera's video track ended. Call abort() or stop() — the position is cancelled.`,
      )
    }
    this.queueHeld()
  }

  
  
  private queueHeld(): void {
    const h = this.held
    if (!h) return
    this.held = null
    this.queuedFinals.add(h.batcher)
    
    const q: Promise<void> = (this.finalsQueue ?? Promise.resolve()).then(() => this.sendQueuedFinal(h)).catch(() => {})
      .then(() => { if (this.finalsQueue === q) this.finalsQueue = null })
    this.finalsQueue = q
    
    
    this.takeSpeech(h.order)
  }

  
  
  private async sendQueuedFinal(h: { order: number; batcher: StepBatcher }): Promise<void> {
    try {
      if (this.torn || this.invalid || this.abortPromise) return
      const outcome = await this.withStepDeadline(h.batcher, h.order)   
      if (!outcome.ok) this.reportSendFailure(outcome, h.order)
      if (!outcome.ok || this.invalid || this.torn || this.abortPromise) return
      this.status('step-complete', h.order)
    } finally {
      if (this.torn || this.invalid || this.abortPromise) this.cancelPending()
      this.queuedFinals.delete(h.batcher)
    }
  }

  
  private cancelPending(): void {
    this.batcher?.cancel()
    this.closingBatcher?.cancel()
    this.held?.batcher.cancel()
    for (const b of this.queuedFinals) b.cancel()
  }

  
  
  private async sendClosingFinal(): Promise<void> {
    const h = this.held
    if (!h || this.torn) return
    this.held = null
    
    this.closingBatcher = h.batcher
    this.closingFinalOrder = h.order
    const outcome = await this.withStepDeadline(h.batcher, h.order)
    this.closingBatcher = null
    this.lastFinalInFlight = false
    if (!outcome.ok) this.reportSendFailure(outcome, h.order)
    this.raiseIfUsage(h.order)
    if (!outcome.ok || this.invalid || this.torn) return
    this.status('step-complete', h.order)
    this.finalSentAt = this.now()     
    this.status('processing')
  }

  
  
  
  
  private async stopAny(): Promise<CaptureOutcome> {
    let usage: unknown = null
    if (!this.invalid && (this.held || this.finalsQueue)) {
      if (this.held && this.stt?.flush) await this.awaitLastFlush()
      if (this.finalsQueue) await this.finalsQueue
      if (!this.invalid && !this.abortPromise) {
        try { await this.sendClosingFinal() } catch (e) { usage = e }
      }
    }
    
    
    
    if (!this.torn && !this.abortPromise) await this.runStop()
    await this.abortPromise?.catch(() => {})
    
    if (usage && !this.abortPromise) throw usage
    return this.outcome()
  }

  
  
  private async awaitLastFlush(): Promise<void> {
    if (!this.stt?.flush) return
    
    
    
    
    
    
    const flushStarted = this.now()
    let timedOut = false
    try {
      await Promise.race([
        this.stt.flush(),
        new Promise<void>((r) => {
          const t = setTimeout(() => { timedOut = true; r() }, this.deps._sttFlushDeadlineMs ?? STT_FLUSH_DEADLINE_MS)
          ;(t as unknown as { unref?: () => void }).unref?.()
        }),
      ])
    } catch {   }
    finally { this.flushMs = this.now() - flushStarted }
    this.flushTimedOut = timedOut
  }

  
  private lastStepOrder(): number { return this.anyOrder ? (this.closingFinalOrder ?? NO_CLOSING_FINAL) : this.plan.steps[this.plan.steps.length - 1].order }
  
  
  private stepTranscribed(order: number): boolean {
    return this.stepsTranscription.some((s) => s.order === order && s.transcribed)
  }

  
  
  
  
  
  
  
  
  
  
  
  private async withStepDeadline(b: StepBatcher, order: number): Promise<SendOutcome> {
    const left = this.deps._stepDeadlineMs ?? STEP_DEADLINE_MS
    let timer: ReturnType<typeof setTimeout> | null = null
    let expired = false
    const flush = b.flushFinal()
    const expiry = new Promise<SendOutcome>((resolve) => {
      timer = setTimeout(() => {
        expired = true
        resolve({ ok: false, kind: 'exhausted', message: `step ${order} exceeded ${left / 1000}s while sending` })
      }, left)
      ;(timer as unknown as { unref?: () => void }).unref?.()
    })
    try {
      const outcome = await Promise.race([flush, expiry])
      if (expired) {
        b.cancel()
        void flush.catch(() => {   })
      }
      return outcome
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  
  
  
  
  
  
  
  
  
  
  
  private drainForReport(): void {
    try {
      const d = this.stt?.takeDelta?.()
      if (d && d.text) this.speechAcc.push(d, this.stepWindows, Date.now())
    } catch {   }
  }

  
  
  
  
  
  private takeSpeech(stepOrder: number): { speech?: SttResult; sttCutBy?: unknown; sttByStep?: SpeechSlice[] } {
    const d = this.stt?.takeDelta?.()
    if (d && d.text) {
      
      
      
      
      
      
      
      
      const window = d.startMs != null && d.endMs != null
        ? { startMs: d.startMs, endMs: d.endMs }
        : null
      
      
      this.deps.onTranscript?.({
        ...d, startMs: window?.startMs ?? null, endMs: window?.endMs ?? null, stepOrder,
      })
      
      
      
      
      
      
      
      
      
      this.speechAcc.push(d, this.stepWindows, Date.now())
    }
    if (stepOrder !== this.lastStepOrder()) return {}

    
    
    
    const cutBy = this.stt?.diagnostics?.()?.cutBy
    const acc = this.speechAcc.take()
    const extras: { sttCutBy?: unknown; sttByStep?: SpeechSlice[] } = {}
    if (cutBy !== undefined) extras.sttCutBy = cutBy
    if (acc) {
      const sliceExtras = this.deps._sliceExtras
      extras.sttByStep = sliceExtras ? acc.byStep.map((s) => ({ ...s, ...sliceExtras })) : acc.byStep
    }
    if (!acc) return extras
    return {
      
      
      speech: {
        
        language: (this.deps.transcribe || null)?.language ?? null,
        accuracy: null,
        text: acc.text,
        list: [],
        
        
        ...(acc.startMs != null ? { startMs: acc.startMs } : {}),
        ...(acc.endMs != null ? { endMs: acc.endMs } : {}),
        spokenMs: acc.spokenMs,
      },
      ...extras,
    }
  }

  
  
  
  private reportSendFailure(outcome: SendOutcome, stepOrder: number): void {
    if (outcome.ok) return
    
    
    
    if (outcome.kind === 'cancelled' || this.torn) return
    
    
    
    if (outcome.kind === 'usage') {
      
      
      if (this.anyOrder && stepOrder !== this.activeStep && stepOrder !== this.closingFinalOrder) {
        if (this.invalid) return
        const e = this.usageError(outcome, stepOrder)
        this.markInvalid('E_USAGE', stepOrder)
        this.deps.onError?.(protocolError(e.code, e.message, { stepOrder }))
        this.status('invalidated', stepOrder)
        return
      }
      this.markInvalid('E_USAGE', stepOrder)
      this.pendingUsage ??= outcome
      this.status('invalidated', stepOrder)
      return
    }
    if (this.invalid) return    
    
    
    
    
    
    
    
    
    
    if (outcome.kind === 'conflict') {
      const c = outcome.conflict
      this.markInvalid('E_CONFLICT', stepOrder)
      this.deps.onError?.({
        code: 'E_CONFLICT',
        message: c.message,
        recoverable: false,
        stepOrder,
        reason: c.reason,
        conflict: conflictDetail(c),
      })
      this.status('invalidated', stepOrder)
      return
    }
    const code = outcome.kind === 'step-lost' ? 'E_STEP_LOST' : 'E_UPLOAD_FAILED'
    this.markInvalid(code, stepOrder)
    this.deps.onError?.(protocolError(code, outcome.message, { stepOrder }))
    this.status('invalidated', stepOrder)
  }

  
  private raiseIfUsage(stepOrder: number): void {
    const u = this.pendingUsage
    if (!u || u.ok) return
    this.pendingUsage = null
    throw this.usageError(u, stepOrder)
  }

  private usageError(u: SendOutcome & { ok: false }, stepOrder: number): MediaUnknownError | StepSequenceError {
    if (u.kind === 'usage' && u.usage === 'media') {
      return new MediaUnknownError(
        `step ${stepOrder}: the Engine rejected the declared mediaPid (${this.stepMediaPids.get(stepOrder) ?? 'none'}): ` +
        `${u.message}. The plan and the Engine's catalogue disagree about this media.`,
      )
    }
    return new StepSequenceError(
      `step ${stepOrder} was rejected by the Engine as not part of this mechanic's plan: ${u.message}`,
    )
  }

  
  streamHandlers(): ProtocolStreamHandlers {
    return {
      onConnected: () => { this.streamEverConnected = true; this.status('streaming-open') },
      onWarning: (w) => { if (!this.torn) this.deps.onWarning?.(w) },
      onProcessingError: (e) => {
        if (this.torn) return
        
        if (this.isOtherMechanic(e.protocolMechanicId)) return
        
        
        
        this.processingFailed = true
        this.wakeInterpretationWait()   
        this.deps.onError?.(protocolError('E_PROCESSING', `${e.category}: ${e.message}`, { stepOrder: e.stepOrder }))
      },
      onInterpretation: (i) => {
        
        
        
        
        if (this.isOtherMechanic(i.protocolMechanicId)) return
        
        
        if (!this.finalAsksEngine) return
        if (!this.torn) this.deliverInterpretation(i.interpretation, i.structured, i.metadata, i.raw, 'sse')
      },
      
      
      
      onReconcile: () => {
        
        if (this.streamDropsDuringWait !== null && this.waitingForInterpretation) this.streamDropsDuringWait++
        void this.reconcile()
      },
    }
  }

  
  private isOtherMechanic(id: string | undefined): boolean {
    return id !== undefined && id.toLowerCase() !== this.pm.toLowerCase()
  }

  private deliverInterpretation(
    interpretation: string,
    structured: unknown,
    metadata: Record<string, unknown> | undefined,
    raw: unknown,
    source: InterpretationSource,
    fromCache?: boolean,
  ): void {
    
    
    
    
    if (this.interpretationDone || this.invalid || !interpretation) return
    this.interpretationDone = true
    this.wakeInterpretationWait()
    const { errors, warnings } = inspectMetadata(metadata)
    for (const w of warnings) this.deps.onWarning?.(w)
    for (const e of errors) this.deps.onError?.(e)
    if (errors.some((e) => e.code === 'E_ANALYSIS_FAILED')) {
      
      
      
      
      
      this.analysisFailed = true
      this.status('invalidated')
      return
    }
    this.lastInterpretation = interpretation
    this.lastStructured = structured ?? null
    this.interpretationSource = source   
    this.deps.onInterpretation?.({
      userProtocolId: this.up, protocolMechanicId: this.pm,
      interpretation, structured, metadata, ...(fromCache !== undefined ? { fromCache } : {}), raw,
    })
    
    
    
    
    this.status('interpretation-ready')
    if (source !== 'stream') this.deliverInterpretationDetails({ structured_data: structured, metadata }, raw)
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private deliverInterpretationDetails(payload: Record<string, unknown>, raw: unknown): void {
    if (!this.interpretationDone || this.analysisFailed || this.detailsDelivered) return
    this.detailsDelivered = true
    this.deps.onInterpretationDetails?.({
      userProtocolId: this.up, protocolMechanicId: this.pm,
      structured: payload.structured_data,
      metadata: payload.metadata as Record<string, unknown> | undefined,
      raw,
    })
  }

  private async reconcile(): Promise<void> {
    if (this.torn || this.finalSentAt === 0) return
    try { if (await this.findNewCompleted()) this.completedSeen = true }
    catch {   }
  }

  
  
  
  
  private async findNewCompleted(): Promise<boolean> {
    const maxBefore = this.snapshot.reduce((m, a) => (a.createdAt > m ? a.createdAt : m), '')
    const now = await this.deps.transport.getSessions(this.up, this.pm)
    const mine = this.deps._matchCaptureId
    if (mine != null && now.some((a) => a.captureId != null)) {
      return now.some((a) => a.status === 'completed' && sameCaptureId(a.captureId, mine))
    }
    return now.some((a) => a.status === 'completed' && a.createdAt > maxBefore)
  }

  
  
  
  
  
  
  stop(): Promise<CaptureOutcome> {
    if (this.stopPromise) return this.stopPromise
    if (this.torn) return (this.stopPromise = Promise.resolve(this.outcome()))
    if (this.abortPromise) return (this.stopPromise = this.abortPromise.then(() => this.outcome()))
    if (!this.invalid) {
      if (this.anyOrder) {
        if (this.activeStep != null) return Promise.reject(new PlanIncompleteError(`step ${this.activeStep} is still open: end() it first`))
        if (this.completed.size === 0) return Promise.reject(new PlanIncompleteError('no step has run'))
      }
      const pending = this.plan.steps.filter((s) => !this.completed.has(s.order) && !(this.anyOrder && s.optional === true))
      if (pending.length > 0) {
        
        
        return Promise.reject(new PlanIncompleteError(`${pending.length} step(s) still pending: ${pending.map((s) => s.order).join(', ')}`))
      }
    }
    if (this.anyOrder) return (this.stopPromise = this.stopAny())
    
    
    this.stopPromise = this.runStop()
      .then(() => this.abortPromise?.catch(() => {}))
      .then(() => this.outcome())
    return this.stopPromise
  }

  
  private outcome(): CaptureOutcome {
    const r = this.lastResult
    return {
      status: this.terminal ?? 'cancelled',
      hcis: r?.hcis ?? null, hcisByStep: r?.hcisByStep ?? null, frameCount: r?.frameCount ?? null,
      interpretation: this.lastInterpretation,
      structured: this.lastStructured,
      qualityFlags: this.qualityNow(),
    }
  }

  private async runStop(): Promise<void> {
    if (this.invalid) {
      
      
      try {
        
        
        this.activeStep = null
        this.cancelPending(); this.held = null
        
        
        
        this.abortCtrl.abort()
        this.drainForReport()        
        try { this.source?.stop() } catch {   }
        this.closeQualityWatch()      
        this.closeGazeWindowWatch()
        this.captureSttDiagnostics()
        if (this.stt) { try { await this.stt.stop() } catch {   } }
        if (this.shouldCancelInvalid()) await this.cancelOnce()
        if (!this.invalidatedEmitted && !this.torn) this.status('invalidated')
      } finally {
        this.teardown()
      }
      return
    }
    
    
    try {
      
      
      
      
      
      
      try { this.source?.stop() } catch {   }
      
      this.closeQualityWatch()
      this.closeGazeWindowWatch()
      this.captureSttDiagnostics()   
      if (this.stt) { try { await this.stt.stop() } catch {   } }

      
      const deadline = this.finalSentAt + this.outcomeDeadlineMs()
      let polls = 0
      
      
      
      while (!this.completedSeen && !this.torn && this.now() < deadline
             && !this.processingFailed && polls++ < maxPolls(this.outcomeDeadlineMs())) {
        try { if (await this.findNewCompleted()) { this.completedSeen = true; break } }
        catch {   }
        await this.sleep(ATTEMPT_POLL_MS)
      }
      if (this.torn) return

      
      
      
      
      if (this.resultsMode !== 'skip' && (this.completedSeen || this.processingFailed)) await this.emitResults(deadline)
      if (this.torn) return

      if (this.processingFailed) { this.status('invalidated'); return }
      if (!this.completedSeen) {
        
        
        
        
        
        
        
        this.deps.onError?.(protocolError(
          'E_RESULTS_TIMEOUT',
          `no new completed attempt within ${this.outcomeDeadlineMs() / 1000}s of the last Final. The ` +
          'Engine accepted the capture, so this is most likely NOT a loss: a long capture closes minutes ' +
          'after its Final. This SDK cannot tell that apart from a session the Engine never closes, or a ' +
          'proxy that failed every poll — so check before re-capturing: fetch it later with ' +
          'client.retrieveResults(userProtocolId, protocolMechanicId), keeping those two ids outside this ' +
          'page, or wait longer with createProtocolClient({ outcomeDeadlineMs }).',
        ))
        this.status('timeout')
        return
      }
      
      if (this.resultsMode === 'skip') { this.status('complete'); return }

      
      
      
      
      
      
      
      
      
      
      
      if (!this.triggerAnalysis) {
        this.status(this.resultsDelivered ? 'complete' : 'timeout')
        return
      }
      if (this.deps._noAnalyzeAtStop) {
        this.status(this.resultsDelivered ? 'complete' : 'timeout')
        return
      }
      if (!this.interpretationDone && !this.torn) {
        if (this.interpretationMode === 'stream') await this.analyzeViaStreamThenFallback()
        else await this.awaitEngineInterpretation()
      }
      
      
      if (this.processingFailed && !this.interpretationDone && !this.torn && this.terminal === null) { this.status('invalidated'); return }
      
      
      
      
      
      
      
      if (this.interpretationDone && !this.analysisFailed && !this.torn) this.status(this.resultsDelivered ? 'complete' : 'timeout')
    } finally {
      this.teardown()
    }
  }

  
  
  
  private async emitResults(deadline: number): Promise<void> {
    let parsed = { hcis: {} as HciMeans, hcisByStep: {} as Record<string, HciMeans>, frameCount: 0 }
    let raw: unknown = null
    let lastError: unknown = null
    let forbidden = false
    for (let read = 0; read < maxPolls(this.outcomeDeadlineMs()); read++) {
      let failed = false
      try {
        raw = await this.deps.transport.getResults(this.up, this.pm)
        parsed = parseResults(raw)
        lastError = null
      } catch (e) {
        
        
        
        failed = true
        lastError = e
        
        
        const kind = e instanceof HttpError ? recognizedForbidden(e.status, e.body) : null
        if (kind) {
          
          
          const said = (e as HttpError).body as { message?: unknown }
          const why = kind === 'route-closed'
            ? 'the proxy closed this route to this token'
            : `the Engine answered 403 CAPTURE_TOKEN_SCOPE${typeof said.message === 'string' ? `: "${said.message}"` : ''}`
          this.deps.onError?.(protocolError(
            'E_RESULTS_FORBIDDEN',
            `this token may not read results (GET /results: ${why}); ` +
            "pass captureProtocol({ results: 'skip' }) and read them from your backend",
          ))
          forbidden = true
          break
        }
      }
      const empty = failed || (parsed.frameCount === 0 && Object.keys(parsed.hcis).length === 0)
      if (!empty || this.torn || this.now() >= deadline) break
      await this.sleep(ATTEMPT_POLL_MS)
    }
    
    
    
    
    if (this.torn && (lastError || (parsed.frameCount === 0 && Object.keys(parsed.hcis).length === 0))) return
    if (forbidden) return
    if (lastError) {
      this.deps.onError?.(protocolError('E_HTTP', `GET /results kept failing: ${String(lastError)}`))
      return
    }
    if (parsed.frameCount === 0 && Object.keys(parsed.hcis).length === 0) {
      this.deps.onError?.(protocolError('E_RESULTS_EMPTY', '/results stayed empty after the attempt completed'))
      return
    }
    const result: ProtocolResultEvent = {
      userProtocolId: this.up, protocolMechanicId: this.pm,
      hcis: parsed.hcis, hcisByStep: parsed.hcisByStep, frameCount: parsed.frameCount, raw,
    }
    this.lastResult = result
    this.deps.onResult?.(result)
    this.resultsDelivered = true
    this.status('results-ready')
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  private async awaitEngineInterpretation(): Promise<void> {
    const cap = this.deps.analyzeTimeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS
    const started = this.now()
    
    const deadline = (): number => started + (this.streamEverConnected ? cap : Math.min(cap, BLIND_INTERPRETATION_WAIT_MS))
    let polls = 0
    this.streamDropsDuringWait = 0
    this.waitingForInterpretation = true
    try {
      
      while (!this.interpretationDone && !this.torn && !this.processingFailed && !this.invalid && this.now() < deadline()
             && polls++ < maxPolls(cap)) {
        await Promise.race([this.interpretationWake, this.sleep(Math.min(ATTEMPT_POLL_MS, Math.max(0, deadline() - this.now())))])
      }
    } finally { this.waitingForInterpretation = false }
    if (this.interpretationDone || this.torn || this.processingFailed || this.invalid) return
    await this.analyzeOnce({
      waitedMs: Math.max(0, this.now() - started), blind: !this.streamEverConnected, drops: this.streamDropsDuringWait,
    })
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private async analyzeViaStreamThenFallback(): Promise<void> {
    await this.tryAnalyzeStream()
    
    
    
    
    
    
    if (!this.interpretationDone && !this.torn) await this.analyzeOnce()
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private async tryAnalyzeStream(): Promise<void> {
    const ctrl = new AbortController()
    let narrativeSeen = false
    let settleNarrative: () => void = () => {}
    const narrativeSettled = new Promise<void>((resolve) => { settleNarrative = resolve })
    
    
    const progress = (phase: string): void => {
      if (this.deps.onProgress) this.deps.onProgress({ phase, route: 'analyze/stream' })
      else this.deps.onWarning?.({ code: 'analyze.progress', message: `analyze/stream: ${phase}` })
    }
    const onEvent = (event: string, data: unknown): void => {
      if (event === 'done') {
        progress('done')
        this.deliverInterpretationDetails(unwrapAnalyzeStreamPayload(data), data)
        ctrl.abort()   
        return
      }
      if (this.torn) return
      progress(event)
      if (event !== 'synthesis') return
      narrativeSeen = true
      
      
      
      
      
      
      const payload = unwrapAnalyzeStreamPayload(data)
      const text = typeof payload.interpretation === 'string' ? payload.interpretation : ''
      if (!text) {
        
        
        
        
        settleNarrative()
        ctrl.abort()
        return
      }
      this.deliverInterpretation(text, payload.structured_data, payload.metadata as Record<string, unknown> | undefined, data, 'stream')
      
      
      
      settleNarrative()
    }
    
    
    
    
    
    
    const streamClosed = this.deps.transport.analyzeStream(this.up, this.pm, onEvent, {
      signal: ctrl.signal,
      timeoutMs: this.deps.analyzeTimeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS,
      correlationId: this.correlationId,
    }).then((r) => this.warnIfCorrelationReplaced(r.correlationId))
      .catch((e) => { void e }).finally(() => { if (!narrativeSeen) settleNarrative() })
    void streamClosed
    
    this.cutAnalyzeStream = () => { if (!narrativeSeen) { ctrl.abort(); settleNarrative() } }
    await narrativeSettled
  }

  
  
  
  
  private warnIfCorrelationReplaced(returned: string | null): void {
    const sent = this.correlationId
    if (sent && returned && returned !== sent) {
      this.deps.onWarning?.({
        code: 'correlation.replaced',
        message: `sent ${sent}, Engine answered with ${returned}`,
      })
    }
  }

  
  
  
  
  
  
  
  
  private async waitOutAnalysisInProgress(
    retryAfterMs: number | null, since: number, afterWait?: { waitedMs: number; blind: boolean; drops: number },
  ): Promise<void> {
    
    if (this.interpretationDone || this.processingFailed || this.invalid) return
    const budget = this.deps.analyzeTimeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS
    const left = since + budget - this.now()
    if (left <= 0) { this.reportStillInProgress(budget); return }
    const wait = Math.min(Math.max(IN_PROGRESS_MIN_WAIT_MS, retryAfterMs ?? DEFAULT_IN_PROGRESS_RETRY_MS), left)
    this.deps.onWarning?.({
      code: 'analysis.in-progress',
      message: `the Engine is still analysing this session (202 ANALYSIS_IN_PROGRESS); asking again in ${Math.round(wait / 1000)} s`,
    })
    await Promise.race([this.interpretationWake, this.sleep(wait)])
    if (this.interpretationDone || this.torn || this.processingFailed || this.invalid) return
    await this.analyzeOnce(afterWait, since)
  }

  
  
  
  private reportStillInProgress(elapsedMs: number, cut = false): void {
    this.deps.onError?.(protocolError(
      'E_ANALYSIS_IN_PROGRESS',
      `the Engine was still analysing this session after ${Math.round(elapsedMs / 1000)} s (202 ANALYSIS_IN_PROGRESS)` +
        (cut ? ' and the next ask got no answer: ' : ': ') +
        'nothing is lost — read the interpretation later with client.analyze()' + (cut ? '' : ', or raise analyzeTimeoutMs'),
      { recoverable: true },
    ))
    this.status('timeout')
  }

  
  
  private async analyzeOnce(
    afterWait?: { waitedMs: number; blind: boolean; drops: number }, inProgressSince?: number,
  ): Promise<void> {
    let a: { ok: boolean; status: number; output: unknown; correlationId: string | null; retryAfterMs?: number | null }
    const budget = this.deps.analyzeTimeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS
    
    const askMs = inProgressSince === undefined
      ? budget
      : Math.min(budget, Math.max(IN_PROGRESS_MIN_ASK_MS, inProgressSince + budget - this.now()))
    try {
      a = await this.deps.transport.analyze(this.up, this.pm, askMs, this.correlationId)
    } catch (e) {
      a = { ok: false, status: 0, output: null, correlationId: null }
      void e
    }
    
    
    if (this.torn) return
    this.warnIfCorrelationReplaced(a.correlationId)
    const busy = readAnalysisInProgress(a.status, a.output, a.retryAfterMs ?? null)
    if (busy) {
      await this.waitOutAnalysisInProgress(busy.retryAfterMs, inProgressSince ?? this.now(), afterWait)
      return
    }
    
    
    
    if (inProgressSince !== undefined && a.status === 0) {
      if (!(this.interpretationDone || this.processingFailed || this.invalid)) {
        this.reportStillInProgress(this.now() - inProgressSince, true)
      }
      return
    }
    const out = (a.output && typeof a.output === 'object' ? a.output : {}) as Record<string, unknown>
    const payload = (out.payload && typeof out.payload === 'object' ? out.payload : out) as Record<string, unknown>
    const text = typeof payload.interpretation === 'string' ? payload.interpretation : ''
    if (a.ok && text) {
      
      const fromCache = typeof out.from_cache === 'boolean' ? out.from_cache : undefined
      if (afterWait && !this.invalid) {
        
        const waitedMs = afterWait.waitedMs + (inProgressSince === undefined ? 0 : this.now() - inProgressSince)
        const why = afterWait.blind
          ? `the stream (/stream/${this.up}) never connected, so the Engine's announcement could not arrive`
          : afterWait.drops > 0
            
            ? `the stream dropped ${afterWait.drops} time(s) while waiting ${Math.round(afterWait.waitedMs / 1000)} s, ` +
              "and the Engine's announcement did not arrive (anything published while it was down is not replayed)"
            : `the Engine's announcement on the stream did not arrive within ${Math.round(waitedMs / 1000)} s`
        
        const proxyHint = afterWait.blind || afterWait.drops > 0
          ? 'Check that the proxy forwards /stream/{userProtocolId}' : 'The Engine may be slower than analyzeTimeoutMs'
        this.deps.onWarning?.(fromCache === false
          ? {
              code: 'analysis.regenerated',
              message: `${why}, and POST /analyze GENERATED a new interpretation: the one the closing Final asked for was ` +
                `not stored yet, so this session may have been interpreted (and billed) twice. ${proxyHint}, or raise ` +
                'analyzeTimeoutMs.',
            }
          : {
              code: 'interpretation.sse-timeout',
              message: `${why}: the interpretation was read with POST /analyze instead` +
                `${fromCache === true ? ' (the stored one)' : ''}. ${proxyHint}.`,
            })
      }
      this.deliverInterpretation(
        text, payload.structured_data,
        payload.metadata as Record<string, unknown> | undefined,
        a.output,
        fromCache === true ? 'analyze-cache' : fromCache === false ? 'analyze-generated' : 'analyze',
        fromCache,
      )
      return
    }
    
    
    
    
    
    
    const routeClosed = recognizedForbidden(a.status, out) === 'route-closed'
    if (a.status === 403 && (out.reason === 'CAPTURE_TOKEN_SCOPE' || routeClosed)) {
      this.deps.onWarning?.({
        code: 'analysis.out-of-token-scope',
        message: routeClosed
          
          
          ? "the proxy closed /analyze to this token: it does not let this page request an interpretation. Capture with triggerAnalysis: false and results: 'skip'"
          : this.finalAsksEngine
          ? 'this token may not call /analyze (a capture token): the interpretation the closing Final asked for is the Engine’s to run; read it later with client.analyze()'
          : "this token may not call /analyze (a capture token), and with interpretation: 'stream' the closing Final did not ask the Engine for one: no interpretation was produced. Use interpretation: 'engine' with a capture token",
      })
      this.status(this.resultsDelivered ? 'complete' : 'timeout')
      return
    }
    if (a.status === 422) {
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      const detail = String(out.detail ?? 'no detail given')
      this.deps.onError?.(protocolError(...axesOrNarrativeOrTaxonomy(detail)))
      this.status('invalidated')
      return
    }
    
    
    
    
    
    
    
    if (a.status === 409) {
      const got = conflictFrom(out)
      
      
      
      if (got?.error.reason === 'PROTOCOL_NOT_ANALYSED') {
        this.status(this.resultsDelivered ? 'complete' : 'timeout')
        return
      }
      if (got) {
        for (const w of got.warnings) {
          this.deps.onWarning?.({ code: w, message: `409 ${got.error.reason}: ${w}` })
        }
        const c = got.error
        
        
        
        this.deps.onError?.({
          code: 'E_CONFLICT',
          message: c.message,
          recoverable: false,
          reason: c.reason,
          conflict: conflictDetail(c),
        })
        this.status('invalidated')
        return
      }
    }
    this.deps.onError?.(protocolError('E_INTERPRETATION_TIMEOUT', `no interpretation (SSE silent, /analyze → ${a.status})`))
    this.status('timeout')
  }

  
  
  abort(): Promise<void> {
    if (this.torn) return Promise.resolve()
    return (this.abortPromise ??= this.runAbort())
  }

  
  private cancelOnce(): Promise<void> {
    
    
    
    
    
    
    
    
    const t = this.deps.transport
    return (this.cancelInFlight ??= (this.deps._processorContext || this.cancelScopedToCapture ? t.cancelSession(this.up, this.pm, this.captureId) : t.cancelSession(this.up, this.pm))
      .then((r) => { this.cancelOutcome = reportedCancel(r) }))
  }

  
  
  
  
  
  private async runAbort(): Promise<void> {
    if (this.torn) return
    this.endedByOverride = 'abort'
    try { await this.runAbortSteps() } finally {
      this.teardown()
      this.status('cancelled')
    }
  }

  private async runAbortSteps(): Promise<void> {
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    const finalAccepted = this.finalSentAt !== 0 && !this.invalid
    const engineMayOwnIt = finalAccepted || (this.lastFinalInFlight && !this.invalid)
    this.activeStep = null
    
    
    this.cancelPending(); this.held = null
    this.abortCtrl.abort()          
    try { this.drainForReport() } catch {   }   
    
    
    try { this.source?.stop() } catch {   }
    this.closeQualityWatch()       
    this.closeGazeWindowWatch()
    this.captureSttDiagnostics()   
    
    
    
    
    
    
    
    
    
    
    
    
    if (this.stt) {
      if (this.stt.dispose) { try { this.stt.dispose() } catch {   } }
      else { try { await this.stt.stop() } catch {   } }
    }
    if (finalAccepted) {
      
      
      this.deps.onWarning?.({
        code: 'abort.too-late',
        message: this.finalAsksEngine
          ? 'the last Final was already sent: the session will complete server-side and the interpretation ' +
            'service was already billed. Only local resources were released, and any incoming interpretation ' +
            'is suppressed.'
          : 'the last Final was already sent: the session will complete server-side (no interpretation was ' +
            'requested for it, so the interpretation service is not called). Only local resources were released.',
      })
    } else if (engineMayOwnIt) {   
      
      
      
      
      
      
      
      
      this.deps.onWarning?.({
        code: 'abort.final-in-flight',
        message: 'the last Final was still on the wire: the Engine may or may not have taken it, so the position ' +
          'was NOT cancelled. If the server did not get it, the position stays locked until the Engine sweeps ' +
          'abandoned sessions.',
      })
    } else {
      
      
      
      
      
      
      
      
      
      
      
      
      if (!this.invalid || this.shouldCancelInvalid()) await this.cancelOnce()
    }
  }

  
  
  
  
  
  
  private teardown(): void {
    if (this.torn) return
    this.torn = true
    this.wakeInterpretationWait()   
    this.closeHiddenSpan()
    if (this.onVisibility && typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility)
    this.onVisibility = null
    
    
    this.closeQualityWatch()
    
    
    
    this.captureSttDiagnostics()
    const sourceCounters = this.source as unknown as
      { alignmentMisses?: number; framesBeforeFirstPacket?: number } | null
    
    
    
    
    
    
    
    const report = buildSessionReport({
      
      
      cancel: this.cancelOutcome,
      captureId: this.captureId,
      
      triggerAnalysis: this.triggerAnalysis,
      
      interpretationSource: this.interpretationSource,
      streamDropsDuringWait: this.streamDropsDuringWait,
      interpretationMode: this.triggerAnalysis ? this.interpretationMode : null,
      
      finalGapWaitMs: this.finalGapWaitMs,
      hiddenMs: this.hiddenMs,
      qualityFlags: this.qualitySummary,
      
      startup: this.startupRun?.report() ?? null,
      transcriptionLoad: this.transcriptionLoad,
      stepWindows: this.stepWindows.map((w) => ({ ...w, mediaPid: this.stepMediaPids.get(w.step) ?? null })),
      
      
      
      endedBy: this.endedByOverride ?? (this.processingFailed || this.invalid ? 'error' : 'stop'),
      clock: this.frameClockMeter.stats(),
      sttAttached: this.stt != null,
      sttDiagnostics: this.sttDiagnosticsSnapshot,
      flushTimedOut: this.flushTimedOut,
      flushMs: this.flushMs,
      speech: this.speechAcc.take(),
      
      
      
      
      
      
      
      stepsTranscription: composeStepsTranscription(
        this.stepsTranscription,
        new Set(this.stepWindows.map((w) => w.step)),
        this.stt != null ? this.speechAcc.perStep(this.stepWindows) : null,
        this.stepDiscards,
        this.codecFacts?.transcriptionSetup() != null,
      ),
      
      
      
      
      
      
      
      
      
      codecErrors: this.codecErrors,
      
      
      transcriptionSetup: this.codecFacts?.transcriptionSetup() ?? null,
      captureQuality: this.codecFacts?.captureQuality() ?? null,
      modelDownload: this.codecFacts?.modelDownload() ?? null,
      speechDiscarded: this.codecFacts?.speechDiscarded() ?? null,
      alignmentMisses: sourceCounters?.alignmentMisses ?? null,
      framesBeforeFirstPacket: sourceCounters?.framesBeforeFirstPacket ?? null,
      kodecSessionId: this.source?.kodecSessionId ?? null,
      correlationId: this.correlationId,
      device: this.device,
    })
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    try {
      try { if (this.partialTimer) { clearInterval(this.partialTimer); this.partialTimer = null } } catch {   }
      try { if (this.leadFlush) { clearTimeout(this.leadFlush); this.leadFlush = null } } catch {   }
      try { this.abortCtrl.abort() } catch {   }
      try { this.runWake?.() } catch {   }
      try { this.unwatchVideoEnd?.(); this.unwatchVideoEnd = null } catch {   }
      this.closeGazeWindowWatch()   
      try { this.cutAnalyzeStream?.() } catch {   }
      try { this.source?.stop() } catch {   }
      try { void this.stt?.stop().catch(() => {   }) } catch {   }
      
      try { this.lease?.teardown() } catch {   }
      try { this.closeStreamFn() } catch {   }
    } finally {
      
      
      
      
      
      
      warnIfSpokenButNotTranscribed(report, this.deps.onWarning)
      warnIfWorkerDiedMidSession(report, this.deps.onWarning)
      try { this.deps.onReport?.(report) } catch {   }
    }
  }

  
  
  teardownPublic(): void { this.endedByOverride = 'error'; this.teardown() }
  
  teardownAborted(): void { this.endedByOverride = 'abort'; this.teardown() }
}








function unwrapAnalyzeStreamPayload(data: unknown): Record<string, unknown> {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return (d.payload && typeof d.payload === 'object' ? d.payload : d) as Record<string, unknown>
}





function axesOrNarrativeOrTaxonomy(detail: string): [ProtocolErrorCode, string] {
  if (/Missing Circumplex axes/i.test(detail)) {
    return ['E_AXES_MISSING',
      `The interpretation service refused the analysis: the aggregates are missing a Circumplex axis ` +
      `(detail: ${detail}). ` +
      'This is almost always a frame with no `featuresMeta` — the per-frame block that says HOW to ' +
      'read the landmarks, without which the Engine cannot compute `arousal`. The SDK\x27s own frame ' +
      'source forwards it on every frame the codec delivers it with: if this session warned about ' +
      'frame(s) sent with no featuresMeta, that is the cause; otherwise expect this only from a frame ' +
      'source of your own that omits the block. Nothing is lost either way: the HCIs are already stored, so ' +
      'retrying /analyze on the same pair is enough. Nobody has to re-record.']
  }
  if (/narrative|Input should be/i.test(detail)) {
    return ['E_NARRATIVE_REJECTED',
      `The interpretation service refused the analysis over a narrative value (detail: ${detail}). ` +
      'RECOVERABLE without re-capturing: the Engine accepts any string here with a 200 and the ' +
      'interpretation service only rejects it after ' +
      'the whole capture is over. Valid values are narrativeVoice second|third and narrativeDepth ' +
      'standard|professional — fix them with PATCH /users, then call /analyze again.']
  }
  
  
  
  
  if (/Unknown tenant/i.test(detail)) {
    return ['E_TENANT_UNKNOWN',
      `The interpretation service does not know this tenant, or it is inactive (detail: ${detail}). This ` +
      'is not the capture and not the taxonomy: the tenant row is missing on the interpretation ' +
      'service\x27s side, and whoever ' +
      'administers it has to create or activate it. The HCIs are already stored — do not re-capture; ' +
      'call /analyze again on the same pair once the tenant exists.']
  }
  
  
  
  
  
  
  
  
  if (/subcontext|Unknown context/i.test(detail)) {
    return ['E_TAXONOMY_REJECTED',
      `The interpretation service rejected the taxonomy scope of this capture (detail: ${detail}). ` +
      'Two different ' +
      'causes produce this text, and they want opposite fixes. If the id is simply wrong for this ' +
      'protocol, the taxonomy is frozen when the capture is made, so the position has to be ' +
      're-captured with the right one. But the interpretation service resolves ids per tenant, so the same text ' +
      'reaches a tenant for which a valid id is not visible (no grant) or not linked to that context — ' +
      'that is fixed on the interpretation service\x27s side, with no re-capture, and /analyze on the same pair ' +
      'works afterwards. Before re-recording anyone, compare the id with the taxonomy the protocol was ' +
      'built for, and if it is right, ask whoever administers the interpretation service whether this tenant can see ' +
      'it.']
  }
  
  
  
  return ['E_TAXONOMY_REJECTED',
    `The interpretation service rejected /analyze with a 422 this SDK has not seen before ` +
    `(detail: ${detail}). The ` +
    'detail is the only reliable description of the cause. The HCIs are already stored: fix what the ' +
    'detail names and call /analyze again before deciding anything has to be re-captured.']
}





function codecErrorCode(detail: unknown): string {
  if (detail !== null && typeof detail === 'object' && 'code' in detail) {
    const c = (detail as { code: unknown }).code
    if (typeof c === 'string') return c
  }
  return 'unknown'
}

function codecErrorMessage(detail: unknown): string | null {
  if (detail !== null && typeof detail === 'object' && 'message' in detail) {
    const m = (detail as { message: unknown }).message
    if (typeof m === 'string') return m
  }
  return null
}











































function noteCodecEventWarnings(
  name: string,
  detail: unknown,
  warned: Set<string>,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  if (name === 'transcript-discarded') {
    const reason = detail && typeof detail === 'object' ? (detail as Record<string, unknown>).reason : undefined
    if (reason !== 'anti-stuck' || warned.has('stt.speechDiscarded')) return
    warned.add('stt.speechDiscarded')
    onWarning?.({
      code: 'stt.speechDiscarded',
      message: "kodec's VAD DISCARDED a span of audio as continuous noise after three forced 15 s "
        + 'cuts with no pause; it never reached the model. Since kodec 4.1.2 voiced speech no longer '
        + 'trips this, so it points at unvoiced continuous noise — or at `vad.minVoicedRatio: 0` (or a '
        + '`vad.frameMs` short enough that kodec turns that gate off itself), which brings back the old '
        + 'behaviour that discarded long uninterrupted answers. Repeats are '
        + 'not re-reported; see SessionReport.transcription.discardedAntiStuck / '
        + 'discardedAntiStuckMs for the total.',
      
      cut: { reason: 'anti-stuck', discardedAudioMs: num(detail, 'discardedAudioMs') },
    })
    return
  }
  if (name !== 'local-transcription-enabled') return
  const d = detail && typeof detail === 'object' ? detail as Record<string, unknown> : {}
  if (d.languageSource === 'autodetect' && !warned.has('stt.autodetect')) {
    warned.add('stt.autodetect')
    onWarning?.({
      code: 'stt.autodetect',
      message: 'kodec is transcribing with the language AUTODETECTED, not pinned. On the short '
        + 'utterances its VAD produces, Whisper predicts English and returns the text TRANSLATED — '
        + 'fluent, well punctuated and wrong, with no error raised. Pin it with '
        + '`transcribe: { language: "es-ES" }` unless you meant this.',
      cut: detail,
    })
  }
  if (d.usesWorker === false && !warned.has('stt.mainThread')) {
    warned.add('stt.mainThread')
    onWarning?.({
      code: 'stt.mainThread',
      message: 'kodec is running speech inference on the MAIN THREAD, so every utterance stops '
        + 'video capture for as long as it takes (several seconds per utterance). Expect a '
        + 'frame count far below the target rate; read SessionReport.captureQuality beside it.',
      cut: detail,
    })
  }
}






















function noteStepDiscardWarning(
  stepOrder: number,
  detail: unknown,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  const reason = detail && typeof detail === 'object' ? (detail as Record<string, unknown>).reason : undefined
  const ms = num(detail, reason === 'anti-stuck' ? 'discardedAudioMs' : 'spokenMs')
  onWarning?.({
    code: 'stt.discarded',
    stepOrder,
    message: `kodec discarded speech of step ${stepOrder} (reason: ${String(reason)}); it never reached `
      + 'the transcript. Raised once per step, on its first discard — more may follow, even after the '
      + 'step ended. See SessionReport.transcription.stepsTranscription[].discarded / discardedMs for '
      + 'the totals.',
    
    cut: { reason: typeof reason === 'string' ? reason : null, spokenMs: ms },
  })
}





















/** @internal */
export function warnIfWorkerDiedMidSession(
  report: SessionReport,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  const arranco = report.transcriptionSetup?.usesWorker
  const acabo = report.transcription?.usesWorker
  
  
  if (arranco !== true || acabo !== false) return
  onWarning?.({
    code: 'stt.mainThread',
    message: 'the inference worker STARTED and then died mid-session: from that point every '
      + 'utterance stopped video capture for as long as it took (several seconds each). Nothing else '
      + 'reports this — `workerFailedBecause` only fills in when the worker fails to START, and '
      + '`inferenceErrors` only counts inferences that threw. Read `captureQuality.minFps` to see '
      + 'what it cost this session.',
  })
}












/** @internal */
export function warnIfSpokenButNotTranscribed(
  report: SessionReport,
  onWarning?: (w: ProtocolWarningEvent) => void,
): void {
  const t = report.transcription
  if (!t) return                                    
  const utterances = t.vad?.utterances
  if (typeof utterances !== 'number' || utterances <= 0) return   
  if (t.emitted !== 0) return                       
  const codes = Object.keys(report.codecErrors ?? {})
  
  
  onWarning?.({
    code: 'stt.silent',
    message: `the microphone worked and nothing was transcribed: kodec's VAD cut ${utterances} `
      + 'utterance(s) and the model emitted none. The common causes are utterances discarded for low '
      + 'confidence, repetition loops or the Silero gate (read the report\'s transcription.discarded* '
      + 'counters); a bundler renaming identifiers only breaks it with a kodec older than 4.0.2 — see '
      + 'the guide "Transcription and bundlers", which says how to tell them apart.'
      + (codes.length > 0 ? ` kodec also raised: ${codes.join(', ')}.` : ''),
  })
}