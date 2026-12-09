/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { Engine2Transport } from './transport'
import { createRecordingSession, type RecordingDeps, type RecordingResult, type RecordingSessionHandle } from '../recording/recordingSession'
import { createProtocolSession, type CaptureProtocolOpts, type ProtocolSessionHandle } from './protocolSession'
import { assertStartupOptions, resolveStartup } from '../startup/options'
import type { PrepareCacheStatus, PrepareOptions, PrepareResult, RecordingPrepareOptions, StartupOptions, StartupStageEvent } from '../startup/types'
import { prepareRecording } from '../startup/recordPrepare'
import { createPreparer, type Preparer, type SessionKeeper } from './preparer'
import type { KodecPreparedLike } from './preparedSlot'
import { BaselineRequestError, CalibrationInProgressError, CalibrationRequestError, QualityWatchInProgressError, QualityWatchRequestError, UnknownOptionError } from './errors'
import { assertCalibrateGazeOptions, calibrateGazeCapture, type CalibrateGazeOptions } from './gazeCalibration'
import { assertWatchQualityOptions, resolveWatchQualityConfig, watchQualityCapture, type QualityWatch, type WatchQualityOptions } from './qualityWatch'
import { gazeInUse, gazeReserved, releaseGaze, reserveGaze } from '../gaze/gazeBusy'
import type { CalibrationReport } from '../gaze/gazeTracker'
import { resolveQualityConfig, type QualityFlagsOption } from '../quality/config'
import { assertStepDurationsOption, type StepDurationsMode } from './stepTiming'
import { assertCredentialsOption } from '../credentials'
import { captureBaseline, type BaselineCaptureOpts, type BaselineCaptureResult } from './baselineCapture'
import type { TenantConfig } from './tenantConfig'
import { assertOpenStreamArgs, createStreamRegistry, type OpenStreamOptions, type ProtocolStreamHandle } from './streamRegistry'


import {
  OUTCOME_DEADLINE_MS, owns, startupLanguageContext, assertKnownCaptureOptions, assertKnownFactoryOptions, CAPTURE_OPTIONS, CLIENT_OPTIONS, assertLiveOnlyOptionsInRecordMode, assertValidRecordingOptions, warnIfInsecureBaseUrl, warnIfTokenMissing,
  warnIfNoWarningSink, assertAnalyzeTimeout, resolveEngineTarget, assertBaseUrl, assertContextId,
  sweepRecordingsAtConstruction, buildTransport, recordingDeps, recordingPrepareDeps, openInSlot, withRecordingExtras, readMethods, mergeTranscribeConfig,
  type WrappedHandle,
} from './clientCore'
import type { ChannelSelection, HciMeans, LiveLandmarks, LiveSignal, LiveSignals, TokenProvider } from '../types'
import type { SttProvider, TranscribeConfig } from '../stt'
import type { FrameSource, FrameSourceCallbacks, KodecTuning, ModelSelection, SourceOpts } from '../frameSource'
import type { SessionReport } from '../sessionReport'
import { assertCaptureIdOption } from './captureId'
import { assertDiscardPendingOption } from './positionOptions'
import type {
  AnalyzeAnswer, Baseline2Info, ProtocolError, ProtocolInterpretationEvent,
  ProtocolInterpretationDetailsEvent, ProtocolResultEvent, ProtocolState, ProtocolStatusEvent,
  ProtocolWarningEvent, Taxonomy2, TranscriptEvent, ProtocolProgressEvent,
} from './types'

export interface ProtocolClientConfig {
  /**
   * Keep the models of this client loaded between its captures. Live mode only. Off by default. With it,
   * `captureBaseline` adopts the face models `prepare()` loaded instead of loading its own, and when a baseline or a
   * capture stops, the models it used or did not use (the face models, and a speech model, still loading if it was)
   * are kept for the next capture of this client, also when no `prepare()` loaded them. On WebKit (Safari) only the
   * face models are kept, and while a prepared speech model is loading or loaded the baseline loads its own face
   * models and leaves the preparation untouched. A `release()` or a page hide releases what is kept at once, also
   * while a capture waits for its results.
   */
  keepPrepared?: boolean
  /**
   * The capture-quality flags (`no-face`, `head-pose`, `off-center`, `face-small`, `low-light`, `no-frames`, `hidden`), on by
   * default. `false` turns them off; an object tunes them (`thresholds`, `raiseMs`, `clearMs`, `gapMs`). It is the default of every
   * `captureProtocol` and `captureBaseline` of this client, and the call's own `qualityFlags` overrides it, key by key. A value out of
   * range or an unknown key throws `UnknownOptionError` when the client is built. Live mode only: in `mode: 'record'` it is read
   * only by `captureBaseline`.
   */
  qualityFlags?: QualityFlagsOption
  
  
  
  tenant?: TenantConfig
  baseUrl?: string
  
  
  
  getToken?: TokenProvider
  taxonomy?: Taxonomy2
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  correlationId?: string
  query?: string
  batchMs?: number
  fps?: number
  
  
  
  transcribe?: TranscribeConfig | false
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  transcribeSteps?: string[]
  
  
  
  analyzeTimeoutMs?: number
  
  
  
  
  
  
  outcomeDeadlineMs?: number
  
  
  
  
  
  
  
  
  
  sleepBand?: boolean
  
  
  
  stepDurations?: StepDurationsMode
  requestTimeoutMs?: number
  /**
   * The `credentials` mode of this client's requests to the Engine or your proxy: `'omit'`, `'same-origin'` or
   * `'include'`. Absent, the browser's default (`'same-origin'`). Use `'include'` when your proxy lives on another
   * origin and authorizes by a session cookie; that proxy must answer with your exact origin and
   * `access-control-allow-credentials: true`, and the browser only sends cookies valid for the proxy's host (on
   * another site, a third-party cookie some browsers block). It carries only your session: the Engine's credential
   * stays on your server. The startup report is not affected: it always carries cookies.
   */
  credentials?: RequestCredentials
  onStatus?: (s: ProtocolStatusEvent) => void
  /** When the capture ends (`stop()`), with the HCIs; nothing arrives during the session. */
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
  
  /** @internal */
  /** @internal */ _makeSource?: (cb: FrameSourceCallbacks, opts?: SourceOpts) => FrameSource
  
  
  
  
  
  
  
  
  
  makeStt?: ((cfg: TranscribeConfig) => SttProvider) | null
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _now?: () => number
  /** @internal */ _firstFrameTimeoutMs?: number
  
  
  
  /** @internal */ _transport?: Engine2Transport
  
  
  mode?: 'live' | 'record'
  
  
  startup?: StartupOptions
  
  onStartupStage?: (e: StartupStageEvent) => void
  
  onRecording?: (r: RecordingResult) => void
  
  
  
  
  recording?: { videoBitsPerSecond?: number; prerollMs?: number; postrollMs?: number; reserve?: boolean; handheld?: boolean; maxFps?: number }
  /** @internal */ _recording?: Partial<Pick<RecordingDeps, 'getUserMedia' | 'recorderFactory' | 'chunkStore' | 'orientation' | 'now' | 'sleep' | 'doc' | 'lateChunkGraceMs' | 'ioTimeoutMs' | 'signal' | '_startup'>>
  
  
  /** @internal */ _kodecPrepare?: (o: Record<string, unknown>) => unknown
  /** @internal */ _kodecCacheStatus?: (o: Record<string, unknown>) => Promise<unknown>
  /** @internal */ _kodecSpeechPrefetchHeldBack?: () => unknown
  /** @internal */ _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
}

export interface ProtocolClientHandle {
  
  
  
  
  
  readonly correlationPrefix: string
  captureProtocol(opts: CaptureProtocolOpts): Promise<ProtocolSessionHandle>
  retrieveResults(up: string, pm: string): Promise<{
    hcis: HciMeans; hcisByStep: Record<string, HciMeans>; frameCount: number; raw: unknown
  }>
  
  
  analyze(up: string, pm: string): Promise<AnalyzeAnswer>
  getBaselineInfo(userId: string): Promise<Baseline2Info | null>
  /** Capture or refresh this user's baseline. Separate from a protocol capture on purpose: a
   *  baseline belongs to no protocol, can always be redone, and is never interpreted. Pair it with
   *  `getBaselineInfo()`, which says whether it is needed. */
  captureBaseline(opts: BaselineCaptureOpts): Promise<BaselineCaptureResult>
  /** Calibrates opts.gaze with a capture of its own: the camera is read only to feed the tracker, nothing is sent to
   *  the Engine and no microphone is opened. Resolves with the CalibrationReport, also when ok is false. Rejects as
   *  captureBaseline does when the camera fails, with CaptureAbortedError on signal, and, before the camera opens, with
   *  UnknownOptionError or CalibrationRequestError on a bad option or while a capture of this client runs, and with
   *  CalibrationInProgressError while this client or that tracker is calibrating. Live mode only. */
  calibrateGaze(opts: CalibrateGazeOptions): Promise<CalibrationReport>
  /** Reads the camera and reports the quality flags (and the values of each frame) with nothing sent to the Engine, until
   *  stop(), its signal or a lost camera. Live mode only. Refuses while a capture, a baseline, a calibration or another
   *  watch of this client runs. */
  watchQuality(opts: WatchQualityOptions): Promise<QualityWatch>
  
  
  getProtocolState(userProtocolId: string): Promise<ProtocolState>
  /** Loads the face model (and the speech model with `models: { speech: true }`) before `captureProtocol()`, so the
   *  next live capture of this client adopts it instead of downloading at Start; `level: 'cache'` only warms the
   *  browser's cache and keeps nothing in memory. Never contacts the Engine. Resolves with how it went; rejects with
   *  `UnknownOptionError` on a bad option, with `PrepareError` `'capture-in-progress'` while a capture, a baseline, a
   *  gaze calibration or a quality watch of this client is in progress (until it ends), and with `PrepareError` `'failed'` / `'aborted'` only under `throwOnFailure`. Called again with
   *  identical options while the previous one runs (or is ready and unused), it returns the same promise; any
   *  difference replaces it. With `mode: 'record'` it is the recording's preparation (`RecordingPrepareOptions`): a
   *  device diagnosis that loads nothing, accepted while a recording runs. */
  prepare(opts?: PrepareOptions | RecordingPrepareOptions): Promise<PrepareResult>
  /** Releases what `prepare()` loaded or is loading, unless a capture holds it; a pending `level: 'memory'`
   *  `prepare()` resolves `'aborted'` (a `level: 'cache'` one ends only by its `signal`). Synchronous and idempotent.
   *  Call it before dropping a client that prepared (a component that unmounts): otherwise its `pagehide` listener
   *  keeps the client and its models alive until the page goes away. With `keepPrepared`, call it before dropping any
   *  such client, prepared or not: it also releases what its captures left kept, and a capture or a baseline in
   *  progress goes on but keeps nothing when it stops. */
  release(): void
  /** Whether the files the models need are already in this browser's cache, read with this client's configuration.
   *  No network and no download; every field is `'unknown'` when the read does not answer within the client's
   *  `startup.timeouts.gateMs`. `sttRuntime` is the runtime of the executor the speech load would run on; it alone is
   *  `'unknown'` when kodec's gate has not answered in time (see `PrepareCacheStatus.sttRuntime`). With `mode: 'record'` it rejects with `UnknownOptionError`: a recording has no models. */
  cacheStatus(): Promise<PrepareCacheStatus>
  /** Opens the stream of an enrolment before its capture, to hear `baseline.status` / `baseline.computed` while the
   *  person does the baseline; a later `captureProtocol` of the same `userProtocolId` on this client listens on the
   *  same connection instead of opening another. The handle closes when the last capture that used it ends
   *  (`'capture-ended'`), with `close()` (`'closed'`), or when another `openStream` of the same enrolment replaces it
   *  (`'replaced'`). It does not take the capture's slot. Throws `UnknownOptionError` on an unknown option, on a
   *  `userProtocolId` that is not a non-empty string and with `mode: 'record'`; `StreamInUseError` while a capture of
   *  that enrolment uses this client's stream of it (its handle's, or its own), and when called from inside the
   *  `onClose('replaced')` of a handle of the same enrolment. */
  openStream(userProtocolId: string, opts?: OpenStreamOptions): ProtocolStreamHandle
}



const REJECTED: Record<string, string> = {
  narrative: 'the browser client cannot write it: narrative lives on the app_user and is set with ' +
    'POST/PATCH /users from the server half. It DOES reach the interpretation service, so this is a ' +
    'routing rule, not a dead option. Valid values: narrativeVoice second|third, narrativeDepth ' +
    'standard|professional — the Engine accepts any string with 200 and the interpretation service rejects it ' +
    'with 422 after the capture.',
  lite_analysis: '/analyze/lite is a different product (GET, multi-session) and is out of scope',
  contextText: 'v2 has no channel for context_text beyond the speech transcript',
  
  
  
  
  triggerAnalysis: 'it is per capture now: captureProtocol({ ..., triggerAnalysis: false }). ' +
    'Absent means true (the Engine interprets the session on its last Final, as before). With false ' +
    'the HCIs still arrive and no interpretation is generated for that session; it can be requested ' +
    'later with client.analyze(userProtocolId, protocolMechanicId), which generates it then.',
  interpretation: 'it is per capture: captureProtocol({ ..., interpretation: \'engine\' | \'stream\' }).',
  interpretationTimeoutMs: 'renamed analyzeTimeoutMs (default 280_000)',
}











const IN_RECORD_MODE: Record<keyof ProtocolClientConfig, 'used' | 'ignored' | 'baseline'> = {
  tenant: 'used', baseUrl: 'used', getToken: 'used', taxonomy: 'used', requestTimeoutMs: 'used', credentials: 'used',
  analyzeTimeoutMs: 'used', onWarning: 'used', onError: 'used', mode: 'used', onRecording: 'used',
  recording: 'used', _recording: 'used', _transport: 'used', stepDurations: 'used',
  
  startup: 'used', onStartupStage: 'used',
  
  correlationId: 'ignored', keepPrepared: 'ignored',
  
  qualityFlags: 'baseline',
  query: 'ignored', transcribe: 'ignored', transcribeSteps: 'ignored', outcomeDeadlineMs: 'ignored',
  sleepBand: 'ignored', onStatus: 'ignored', onResult: 'ignored', onInterpretation: 'ignored',
  onInterpretationDetails: 'ignored', onProgress: 'ignored', onTranscript: 'ignored', onLive: 'ignored', onSignals: 'ignored',
  onLandmarks: 'ignored', makeStt: 'ignored',
  
  _kodecPrepare: 'ignored', _kodecCacheStatus: 'ignored', _kodecSpeechPrefetchHeldBack: 'ignored', _KodecCtor: 'ignored',
  batchMs: 'baseline', fps: 'baseline', models: 'baseline', channels: 'baseline', kodec: 'baseline',
  onReport: 'baseline', onCodecEvent: 'baseline', _makeSource: 'baseline', _sleep: 'baseline',
  _now: 'baseline', _firstFrameTimeoutMs: 'baseline',
}



function warnIgnoredInRecordMode(config: ProtocolClientConfig): void {
  const named: string[] = []
  for (const [key, value] of Object.entries(config as unknown as Record<string, unknown>)) {
    if (value === undefined || key.startsWith('_') || !owns(IN_RECORD_MODE, key)) continue
    const use = IN_RECORD_MODE[key as keyof ProtocolClientConfig]
    if (use === 'ignored') named.push(key)
    else if (use === 'baseline') named.push(`${key} (still read by captureBaseline)`)
  }
  if (named.length === 0) return
  const keepPreparedNote = config.keepPrepared === undefined ? ''
    : ' keepPrepared: a recording loads no model, and captureBaseline keeps nothing in record mode.'
  config.onWarning?.({
    code: 'recording.option-ignored',
    message: `mode "record" does not read these options, so they do nothing for a recording: ${named.join(', ')}. ` +
      `A recording loads no model, transcribes nothing and sends no frame or status during the capture.${keepPreparedNote}`,
  })
}





const baselineInFlight = new Set<string>()












const CORRELATION_CHARS = /^[A-Za-z0-9._:-]+$/
const CORRELATION_MAX = 128
const CORRELATION_SUFFIX_LEN = 8




const CORRELATION_PREFIX_MAX = CORRELATION_MAX - (1 + CORRELATION_SUFFIX_LEN)   





function mintPrefix(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `cap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}





const mintSuffix = (): string =>
  Math.random().toString(36).slice(2, 2 + CORRELATION_SUFFIX_LEN).padEnd(CORRELATION_SUFFIX_LEN, '0')






/** @internal */
export function deriveCaptureCorrelationId(prefix: string): string {
  return `${prefix}:${mintSuffix()}`
}





function resolveCorrelationPrefix(explicit: string | undefined): string {
  
  
  
  
  
  if (explicit == null || explicit === '') return mintPrefix()
  if (explicit.length > CORRELATION_PREFIX_MAX) {
    throw new Error(
      `createProtocolClient: correlationId prefix is ${explicit.length} chars long; the budget for a ` +
      `caller-supplied prefix is ${CORRELATION_PREFIX_MAX}, not the Engine's own ${CORRELATION_MAX} — ` +
      `every capture appends ":" plus an ${CORRELATION_SUFFIX_LEN}-char suffix, and validating against ` +
      '128 here would let a prefix through that only fails later, at captureProtocol() time, with the ' +
      'camera already running.',
    )
  }
  
  
  
  
  if (!CORRELATION_CHARS.test(explicit)) {
    throw new Error(
      `createProtocolClient: correlationId "${explicit}" is outside the Engine's accepted character ` +
      'set (ASCII letters, digits, and - _ . : — the same set as the Engine\x27s own filter). ' +
      'An id outside that set is not rejected by the ' +
      'Engine: it is silently replaced with a fresh GUID, so this SDK refuses it here instead, at ' +
      'construction, before the camera ever opens.',
    )
  }
  return explicit
}



export function createProtocolClient(config: ProtocolClientConfig): ProtocolClientHandle {
  for (const key of Object.keys(REJECTED)) {
    if ((config as unknown as Record<string, unknown>)[key] !== undefined) {
      throw new Error(`createProtocolClient: "${key}" is not supported in Engine 2.0 — ${REJECTED[key]}`)
    }
  }
  
  
  assertKnownFactoryOptions(config, 'createProtocolClient', CLIENT_OPTIONS, (key) => (owns(CAPTURE_OPTIONS, key)
    ? `createProtocolClient: "${key}" is an option of each capture, not of the client; passed here it would be ` +
      `ignored. Pass it to client.captureProtocol({ ..., ${key} }).`
    : null))
  
  
  const { baseUrl, taxonomy, subcontextByMechanic } = resolveEngineTarget(config)

  assertBaseUrl(baseUrl)
  
  
  
  
  
  if (config.outcomeDeadlineMs != null
      && !(Number.isFinite(config.outcomeDeadlineMs) && config.outcomeDeadlineMs >= OUTCOME_DEADLINE_MS)) {
    throw new Error(
      `createProtocolClient: outcomeDeadlineMs must be a finite number of at least ${OUTCOME_DEADLINE_MS} ` +
      `(got ${config.outcomeDeadlineMs}). It is how long stop() waits for the Engine to close the session; ` +
      'raise it for long captures, never lower it.',
    )
  }
  const mode = config.mode ?? 'live'
  if (mode !== 'live' && mode !== 'record') {
    throw new UnknownOptionError(`createProtocolClient: mode must be "live" or "record" (got "${String(config.mode)}")`)
  }
  assertValidRecordingOptions(config.recording)
  if (config.keepPrepared !== undefined && typeof config.keepPrepared !== 'boolean') {
    throw new UnknownOptionError(
      `createProtocolClient: keepPrepared must be a boolean (got ${JSON.stringify(config.keepPrepared)}).`,
    )
  }
  
  
  resolveQualityConfig(config.qualityFlags, undefined, 'createProtocolClient', (m) => new UnknownOptionError(m))
  assertStepDurationsOption(config.stepDurations, 'createProtocolClient')
  assertCredentialsOption(config.credentials, 'createProtocolClient')
  
  assertStartupOptions(config.startup, 'createProtocolClient')
  warnIfInsecureBaseUrl(baseUrl, config.onWarning)
  warnIfTokenMissing(config.getToken, baseUrl, config.onWarning, config.credentials)
  if (mode === 'record') warnIgnoredInRecordMode(config)
  
  warnIfNoWarningSink(
    config.onWarning,
    '[@neurologyca/capture] createProtocolClient was built without onWarning: every warning this ' +
    'SDK emits (frames without featuresMeta, a restarted session, dropped frames, codec errors…) ' +
    'will be discarded. Pass onWarning — and onCodecEvent for the frame rate kodec measures.',
  )
  assertAnalyzeTimeout(config.analyzeTimeoutMs)
  assertContextId(taxonomy)
  const correlationPrefix = resolveCorrelationPrefix(config.correlationId)
  
  if (mode === 'record') sweepRecordingsAtConstruction(config._recording, config.onWarning)

  const transport = buildTransport(config, baseUrl)
  
  
  const streams = mode === 'live' ? createStreamRegistry(transport, { _sleep: config._sleep }) : null

  
  
  
  
  
  
  
  
  
  
  
  
  const transcribe = mergeTranscribeConfig(config.transcribe, config.tenant?.transcribe)
  
  
  const startup = resolveStartup(config.startup, startupLanguageContext(
    mode === 'record' ? (config.tenant?.transcribe ? config.tenant.transcribe.language : undefined) : transcribe?.language,
  ))

  
  
  const preparer: Preparer | null = mode === 'live'
    ? createPreparer({
      transcribe,
      speechProvider: transcribe === null || config.makeStt === null ? 'none' : config.makeStt ? 'custom' : 'kodec',
      models: config.models, kodec: config.kodec, startup,
      onStartupStage: config.onStartupStage, onWarning: config.onWarning,
      now: () => (config._now ?? Date.now)(), wallNow: () => Date.now(),
      keep: config.keepPrepared === true,
      seams: {
        ...(config._kodecPrepare ? { kodecPrepare: config._kodecPrepare as (o: Record<string, unknown>) => KodecPreparedLike } : {}),
        ...(config._kodecCacheStatus ? { kodecCacheStatus: config._kodecCacheStatus as (o: Record<string, unknown>) => Promise<PrepareCacheStatus> } : {}),
        ...(config._kodecSpeechPrefetchHeldBack ? { speechPrefetchHeldBack: config._kodecSpeechPrefetchHeldBack } : {}),
      },
    })
    : null

  
  
  let calibrating = false
  
  let watching = false

  return {
    correlationPrefix,
    async captureProtocol(opts: CaptureProtocolOpts): Promise<ProtocolSessionHandle> {
      
      
      
      
      if (mode === 'record') assertLiveOnlyOptionsInRecordMode(opts)
      assertKnownCaptureOptions(opts)
      
      
      
      assertCaptureIdOption(opts.captureId, 'captureProtocol')
      assertDiscardPendingOption(opts.discardPending, 'captureProtocol')
      
      if (watching) throw new QualityWatchInProgressError('captureProtocol: this client is watching the capture quality. Stop the watch first.')
      
      
      if (calibrating) throw new CalibrationInProgressError('captureProtocol: this client is calibrating the gaze. Wait for calibrateGaze() to end.')
      if (opts.gaze && gazeReserved(opts.gaze)) {
        throw new CalibrationInProgressError('captureProtocol: this gaze tracker is being calibrated by calibrateGaze(). Wait for it to end.')
      }
      
      
      
      
      
      let keeper: SessionKeeper | null = null
      const { session, wrapped } = await openInSlot<ProtocolSessionHandle | RecordingSessionHandle>(opts, () => { preparer?.captureBegan(); const prepared = mode === 'live' ? preparer?.lend() ?? null : null; keeper = mode === 'live' ? preparer?.openKeeper() ?? null : null; return mode === 'record'
        ? createRecordingSession(recordingDeps({ ...config, startup, onStartupStage: config.onStartupStage }, transport, taxonomy, subcontextByMechanic), opts)
        : createProtocolSession({
          transport, taxonomy, subcontextByMechanic, query: config.query,
          
          
          
          correlationId: deriveCaptureCorrelationId(correlationPrefix),
          batchMs: config.batchMs ?? config.tenant?.batchMs,
          fps: config.fps ?? config.tenant?.fps,
          transcribe,
          transcribeSteps: config.transcribeSteps ?? config.tenant?.transcribeSteps,
          analyzeTimeoutMs: config.analyzeTimeoutMs,
          outcomeDeadlineMs: config.outcomeDeadlineMs,
          
          
          sleepBand: config.sleepBand,
          stepDurations: config.stepDurations,
          qualityFlags: config.qualityFlags,
          onStatus: config.onStatus, onResult: config.onResult, onInterpretation: config.onInterpretation,
          onInterpretationDetails: config.onInterpretationDetails, onProgress: config.onProgress,
          onWarning: config.onWarning, onError: config.onError, onTranscript: config.onTranscript,
          onLive: config.onLive, onSignals: config.onSignals, onLandmarks: config.onLandmarks,
          onCodecEvent: config.onCodecEvent,
          onReport: config.onReport,
          models: config.models,
          channels: config.channels,
          kodec: config.kodec,
          startup, onStartupStage: config.onStartupStage,
          makeSource: config._makeSource, makeStt: config.makeStt,
          _sleep: config._sleep, _now: config._now, _firstFrameTimeoutMs: config._firstFrameTimeoutMs,
          ...(config._KodecCtor ? { _KodecCtor: config._KodecCtor } : {}),
          ...(prepared ? { prepared } : {}),
          ...(keeper ? { keeper } : {}),
          ...(streams ? { _streams: streams } : {}),
        }, opts) }, { onOver: () => { keeper?.close(); preparer?.captureEnded() } })
      
      
      
      
      
      
      return mode === 'record'
        ? withRecordingExtras(wrapped as WrappedHandle<RecordingSessionHandle>, session as RecordingSessionHandle) as unknown as ProtocolSessionHandle
        : wrapped as ProtocolSessionHandle
    },

    
    
    ...readMethods(transport, config),

    async captureBaseline(opts: BaselineCaptureOpts): Promise<BaselineCaptureResult> {
      
      
      
      
      
      
      
      
      if (watching) throw new QualityWatchInProgressError('captureBaseline: this client is watching the capture quality. Stop the watch first.')
      if (calibrating) throw new CalibrationInProgressError('captureBaseline: this client is calibrating the gaze. Wait for calibrateGaze() to end.')
      if (baselineInFlight.has(opts.userId)) {
        throw new BaselineRequestError(
          `a baseline capture is already running for user ${opts.userId} in this page. Two at once are merged ` +
          'server-side into one session, mixing frames from both.',
        )
      }
      baselineInFlight.add(opts.userId)
      
      preparer?.captureBegan()
      
      
      const prepared = preparer?.lendForBaseline() ?? null
      const keeper = preparer?.openKeeper() ?? null
      try {
        return await captureBaseline({
          transport,
          batchMs: config.batchMs ?? config.tenant?.batchMs,
          fps: config.fps ?? config.tenant?.fps,
          models: config.models, channels: config.channels, kodec: config.kodec,
          onWarning: config.onWarning, onReport: config.onReport, onCodecEvent: config.onCodecEvent,
          qualityFlags: config.qualityFlags,
          
          startup, onStartupStage: config.onStartupStage,
          makeSource: config._makeSource,
          ...(config._KodecCtor ? { _KodecCtor: config._KodecCtor } : {}),
          _now: config._now, _sleep: config._sleep, _firstFrameTimeoutMs: config._firstFrameTimeoutMs,
          ...(prepared ? { prepared } : {}),
          ...(keeper ? { keeper } : {}),
        }, opts)
      } finally {
        keeper?.close()
        baselineInFlight.delete(opts.userId)
        preparer?.captureEnded()
      }
    },

    async calibrateGaze(opts: CalibrateGazeOptions): Promise<CalibrationReport> {
      
      if (mode === 'record') {
        throw new UnknownOptionError('calibrateGaze works only in a live client: a recording is processed later, with no screen to calibrate against')
      }
      assertCalibrateGazeOptions(opts)
      
      if (watching) throw new QualityWatchInProgressError('calibrateGaze: this client is watching the capture quality. Stop the watch first.')
      if (calibrating || gazeInUse(opts.gaze)) {
        throw new CalibrationInProgressError('calibrateGaze: a calibration is already running on this client or on this gaze tracker. Wait for it to end.')
      }
      
      
      
      if (preparer && preparer.capturesInFlight() > 0) {
        throw new CalibrationRequestError('calibrateGaze: a capture or a baseline of this client is running. Calibrate before it starts or after it ends.')
      }
      calibrating = true
      let began = false
      let keeper: SessionKeeper | null = null
      
      
      try {
        reserveGaze(opts.gaze)
        preparer?.captureBegan(); began = true
        
        
        keeper = preparer?.openKeeper() ?? null
        const prepared = preparer?.lendForBaseline() ?? null
        return await calibrateGazeCapture({
          fps: config.fps ?? config.tenant?.fps,
          models: config.models, kodec: config.kodec,
          onWarning: config.onWarning, onCodecEvent: config.onCodecEvent,
          startup, onStartupStage: config.onStartupStage,
          makeSource: config._makeSource,
          ...(config._KodecCtor ? { _KodecCtor: config._KodecCtor } : {}),
          _now: config._now, _sleep: config._sleep, _firstFrameTimeoutMs: config._firstFrameTimeoutMs,
          ...(prepared ? { prepared } : {}),
          ...(keeper ? { keeper } : {}),
        }, opts)
      } finally {
        try { keeper?.close() } catch {   }
        releaseGaze(opts.gaze)
        calibrating = false
        if (began) preparer?.captureEnded()
      }
    },

    async watchQuality(opts: WatchQualityOptions): Promise<QualityWatch> {
      
      if (mode === 'record') {
        throw new UnknownOptionError('watchQuality works only in a live client: a recording is watched when it is processed, not on this device now')
      }
      assertWatchQualityOptions(opts)
      if (watching) {
        throw new QualityWatchInProgressError('watchQuality: this client is already watching the capture quality. Stop that watch, or wait for it to end, first.')
      }
      if (calibrating) throw new CalibrationInProgressError('watchQuality: this client is calibrating the gaze. Wait for calibrateGaze() to end.')
      
      if (preparer && preparer.capturesInFlight() > 0) {
        throw new QualityWatchRequestError('watchQuality: a capture or a baseline of this client is running. Watch the quality before it starts or after it ends.')
      }
      
      const quality = resolveWatchQualityConfig(config.qualityFlags, opts.qualityFlags)
      watching = true
      let began = false
      let keeper: SessionKeeper | null = null
      let released = false
      
      
      const release = (): void => {
        if (released) return
        released = true
        try { keeper?.close() } catch {   }
        watching = false
        if (began) preparer?.captureEnded()
      }
      try {
        preparer?.captureBegan(); began = true
        
        keeper = preparer?.openKeeper() ?? null
        const prepared = preparer?.lendForBaseline() ?? null
        return await watchQualityCapture({
          quality, onEnded: release,
          fps: config.fps ?? config.tenant?.fps,
          models: config.models, kodec: config.kodec,
          onWarning: config.onWarning, onCodecEvent: config.onCodecEvent,
          startup, onStartupStage: config.onStartupStage,
          makeSource: config._makeSource,
          ...(config._KodecCtor ? { _KodecCtor: config._KodecCtor } : {}),
          _now: config._now, _sleep: config._sleep, _firstFrameTimeoutMs: config._firstFrameTimeoutMs,
          ...(prepared ? { prepared } : {}),
          ...(keeper ? { keeper } : {}),
        }, opts)
      } catch (e) {
        release()
        throw e
      }
    },

    prepare(opts?: PrepareOptions | RecordingPrepareOptions): Promise<PrepareResult> {
      
      
      if (!preparer) return prepareRecording(recordingPrepareDeps(config, startup), opts as RecordingPrepareOptions | undefined)
      return preparer.prepare(opts as PrepareOptions | undefined)
    },
    release(): void { preparer?.release() },
    cacheStatus(): Promise<PrepareCacheStatus> {
      if (!preparer) return Promise.reject(new UnknownOptionError('cacheStatus: a recording loads no models, so there is no model cache to read'))
      return preparer.cacheStatus()
    },
    openStream(userProtocolId: string, opts?: OpenStreamOptions): ProtocolStreamHandle {
      if (!streams) throw new UnknownOptionError('openStream: a recording does not use the stream, so there is none to open')
      assertOpenStreamArgs(userProtocolId, opts)
      return streams.open(userProtocolId, opts ?? {})
    },
  }
}
