/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




import type { TranscribeConfig } from '../stt'
import type { KodecTuning, ModelSelection } from '../frameSource'
import type { TenantConfig } from '../engine2/tenantConfig'
import type { ProtocolWarningEvent } from '../engine2/types'

/** The stages of the startup, in the order they run. */
export type StartupStage = 'engine-setup' | 'device' | 'camera' | 'face-model' | 'first-frame' | 'speech' | 'engine-session'

export const STARTUP_STAGES: readonly StartupStage[] = [
  'engine-setup', 'device', 'camera', 'face-model', 'first-frame', 'speech', 'engine-session',
]

/** kodec's sub-stages of a load: the first three are children of `face-model`, the rest of `speech`. */
export type StartupSubStage =
  | 'vision-runtime' | 'face-asset' | 'vision-create'
  | 'stt-library' | 'stt-weights' | 'stt-runtime' | 'stt-session' | 'vad'

export const STARTUP_SUB_STAGES: readonly StartupSubStage[] = [
  'vision-runtime', 'face-asset', 'vision-create',
  'stt-library', 'stt-weights', 'stt-runtime', 'stt-session', 'vad',
]

/** What a sub-stage in `pending` is waiting for. */
export type StartupStagePending = 'provisional-video-veto' | 'another-load'

export const STARTUP_STAGE_PENDINGS: readonly StartupStagePending[] = ['provisional-video-veto', 'another-load']

/** Where a stage stands. */
export type StartupStageStatus = 'pending' | 'running' | 'stalled' | 'done' | 'failed' | 'skipped'



export const STARTUP_STAGE_STATUSES: readonly StartupStageStatus[] = ['pending', 'running', 'stalled', 'done', 'failed', 'skipped']

/** Why a stage failed. */
export type StartupFailReason = 'timeout' | 'network' | 'aborted' | 'refused' | 'unsupported' | 'integrity' | 'error'

export const STARTUP_FAIL_REASONS: readonly StartupFailReason[] = ['timeout', 'network', 'aborted', 'refused', 'unsupported', 'integrity', 'error']

/** The keys of the ready-made user messages. */
export type StartupMessageKey =
  | 'startup.preparing' | 'face-model.running' | 'face-model.cached'
  | 'speech.running' | 'speech.stalled' | 'speech.timeout' | 'speech.unavailable'
  | 'face-model.stalled' | 'face-model.timeout' | 'face-model.error' | 'face-model.integrity' | 'first-frame.timeout' | 'first-frame.timeout-media'
  | 'first-frame.face-reload-failed' | 'first-frame.no-frames'
  | 'camera.timeout' | 'capture.aborted' | 'startup.ready'
  | 'prepare.speech-timeout' | 'prepare.speech-error' | 'prepare.aborted' | 'prepare.record-unsupported'

export const STARTUP_MESSAGE_KEYS: readonly StartupMessageKey[] = [
  'startup.preparing', 'face-model.running', 'face-model.cached',
  'speech.running', 'speech.stalled', 'speech.timeout', 'speech.unavailable',
  'face-model.stalled', 'face-model.timeout', 'face-model.error', 'face-model.integrity', 'first-frame.timeout', 'first-frame.timeout-media',
  'first-frame.face-reload-failed', 'first-frame.no-frames',
  'camera.timeout', 'capture.aborted', 'startup.ready',
  'prepare.speech-timeout', 'prepare.speech-error', 'prepare.aborted', 'prepare.record-unsupported',
]

/** Language of the ready-made user messages. */
export type StartupLocale = 'es' | 'en'

 
export type StartupRunKind = StartupStageEvent['kind']

/**
 * One change in a startup stage or in one of kodec's sub-stages (then `parent` names its stage). Absent values are
 * `null`, never `undefined`. `ms` is a number on the seven SDK stages (0 if the stage never started) and kodec's own
 * figure on a sub-stage, `null` when kodec does not know it.
 */
export interface StartupStageEvent {
  startupId: string
  /**
   * Which startup the event belongs to: a capture, a baseline, a gaze calibration, a preparation (`prepare()`) or a
   * quality watch (`watchQuality()`).
   */
  kind: 'capture' | 'baseline' | 'calibration' | 'prepare' | 'quality-watch'
  stage: StartupStage | StartupSubStage
  parent: StartupStage | null
  status: StartupStageStatus
  reason: StartupFailReason | null
  blocker: string | null
  /** Only on a sub-stage in `pending`: what it is waiting for. */
  pending: StartupStagePending | null
  ms: number | null
  bytes: number | null
  total: number | null
  bytesPerSec: number | null
  source: 'cache' | 'network' | 'unknown'
  messageKey: StartupMessageKey | null
  userMessage: string | null
}

/** Caps for one startup phase. `null` removes a cap; an omitted key keeps its default. */
export interface StartupTimeoutGroup {
  /**
   * Longest time a load of this phase may go without a new byte before kodec marks it `stalled`; one `startup.stalled`
   * warning goes out per stall of the stage, and it never fails the phase. Speech bytes are counted by default only
   * when kodec prefetches the speech load (elsewhere only with `transcribe.progress: true`); sub-stages that count no
   * bytes never stall, and your own provider that does not use kodec gets no stall warning. `null`: the stage still turns `stalled`
   * after kodec's own 20 s (the event carries its `userMessage`), but no warning goes out.
   */
  stallMs?: number | null
  /** Longest time the phase may take in total (vision: from the camera being granted; speech: the whole speech start). kodec enforces it on its own load. */
  totalMs?: number | null
}

/** Where and when the startup report is sent. */
export interface StartupReportOptions {
  /** Absolute or relative http(s) URL that receives the report. */
  url: string
  /** `'all'` (default) sends every report; `'failures'` sends every one except `ready` and `partial` with `partialReason` `'speech-unavailable'`, `'speech-not-prepared'` or `'speech-gate-timeout'`, and a preparation `aborted` with `cutBy: 'capture'`. */
  on?: 'all' | 'failures'
  /** Up to 8 string pairs, values up to 128 characters, added to the report. */
  context?: Record<string, string>
}

/** The `startup` option of the clients. */
export interface StartupOptions {
  timeouts?: { vision?: StartupTimeoutGroup; speech?: StartupTimeoutGroup; gateMs?: number | null }
  /**
   * Language of the ready-made messages. Default: the transcription language (`transcribe.language`, then the
   * tenant's `transcribe.language`; in record mode only the tenant's), then the browser's, then `'en'`. Only a
   * language starting with `es` or `en` counts.
   */
  locale?: StartupLocale
  /** Replacement texts for the ready-made messages. */
  messages?: Partial<Record<StartupMessageKey, string>>
  report?: StartupReportOptions
  /**
   * Include the browser's user agent (`userAgent` and `uaVersionToken`) in the startup report: in what is sent to
   * `report.url` and in `SessionReport.startup`. Default `true`.
   */
  includeUserAgent?: boolean
}

 
export interface ResolvedStartup {
  timeouts: {
    vision: { stallMs: number | null; totalMs: number | null }
    speech: { stallMs: number | null; totalMs: number | null }
    gateMs: number | null
  }
  locale: StartupLocale
  messages: Partial<Record<StartupMessageKey, string>>
  report: { url: string; on: 'all' | 'failures'; context: Record<string, string> | null } | null
  
  includeUserAgent: boolean
}

/** One stage, or one of kodec's sub-stages, in a startup report. Absent values are `null`, never `0`. */
export interface StartupStageRecord {
  stage: StartupStage | StartupSubStage
  parent: StartupStage | null
  status: StartupStageStatus
  reason: StartupFailReason | null
  blocker: string | null
  pending: StartupStagePending | null
  /** `null` if the stage never started; on a sub-stage, kodec's figure, or `null` when kodec does not know it. */
  ms: number | null
  bytes: number | null
  total: number | null
  source: 'cache' | 'network' | 'unknown'
}

/** How a startup ended. */
export type StartupOutcome = 'ready' | 'partial' | 'failed' | 'aborted' | 'unfinished'

/** Why a startup ended `partial`. */
export type PartialReason = 'speech-timeout' | 'speech-error' | 'speech-unavailable' | 'speech-not-prepared' | 'speech-gate-timeout'



const PARTIAL_REASON_REGISTRY: Record<PartialReason, true> = {
  'speech-timeout': true, 'speech-error': true, 'speech-unavailable': true, 'speech-not-prepared': true, 'speech-gate-timeout': true,
}
export const STARTUP_PARTIAL_REASONS = Object.keys(PARTIAL_REASON_REGISTRY) as readonly PartialReason[]

/** How far a preparation goes: `'memory'` loads the models into this page, `'cache'` only downloads them. */
export type PrepareLevel = 'memory' | 'cache'

const PREPARE_LEVEL_REGISTRY: Record<PrepareLevel, true> = { memory: true, cache: true }
export const PREPARE_LEVELS = Object.keys(PREPARE_LEVEL_REGISTRY) as readonly PrepareLevel[]

/**
 * What a capture did with one part (face or speech) of the preparation it was lent: `'adopted'` used it, `'stale'`
 * had it but with a different configuration, `'unused'` had it and did not use it, `'not-prepared'` it was not asked for
 * (with a handle kept from an earlier session under `keepPrepared`: it was not in that handle).
 */
export type PreparedPartUse = 'adopted' | 'stale' | 'unused' | 'not-prepared'

const PREPARED_PART_USE_REGISTRY: Record<PreparedPartUse, true> = { adopted: true, stale: true, unused: true, 'not-prepared': true }
export const PREPARED_PART_USES = Object.keys(PREPARED_PART_USE_REGISTRY) as readonly PreparedPartUse[]

/**
 * Where one part of a handle kept under `keepPrepared` came from: `'prepare'` loaded by `prepare()` (also when it
 * travels in the handle an earlier session handed back), `'previous-session'` loaded or used by an earlier session and
 * handed back.
 */
export type PreparedOrigin = 'prepare' | 'previous-session'

const PREPARED_ORIGIN_REGISTRY: Record<PreparedOrigin, true> = { prepare: true, 'previous-session': true }
export const PREPARED_ORIGINS = Object.keys(PREPARED_ORIGIN_REGISTRY) as readonly PreparedOrigin[]

/** The `prepared` block of a capture's startup report: the preparation it was lent and what it did with each part. */
export interface PreparedBlock {
  /**
   * The `startupId` of the preparation. `null` (then `schema` is `2`) when the handle was kept from an earlier session
   * and none of its parts came from a `prepare()`.
   */
  prepareId: string | null
  level: 'memory'
  face: PreparedPartUse
  speech: PreparedPartUse
  /**
   * Where each part of the handle came from; `null` for a part that was not in the handle. Present (then `schema` is
   * `2`) only when the handle was kept from an earlier session under `keepPrepared`, whether it was used or not; absent
   * otherwise.
   */
  origin?: { face: PreparedOrigin | null; speech: PreparedOrigin | null }
  /**
   * `true` (then `schema` is `2`) when the adopted face models rejected their first frames or lost their GPU context, and
   * were loaded again once during the capture or baseline (the `prepare.face-lost` warning); `face` still reads
   * `'adopted'`. Absent otherwise.
   */
  faceReloaded?: boolean
}

/** Whether a piece is already in the browser's cache; `'unknown'` when it could not be told. */
export type CacheState = 'cached' | 'not-cached' | 'unknown'

/** What is already in the browser's cache, piece by piece. */
export interface PrepareCacheStatus {
  /** Every file of the speech weights. */
  speechWeights: CacheState
  /**
   * The onnxruntime `.wasm` of the executor the speech load would run on: `transcribe.device` when set; otherwise the
   * one kodec's gate picks with the same options as the capture (under a provisional video-cost veto that would
   * lift, the one that would run once it expires; WebGPU when the gate is closed for anything else or fails). A gate
   * that has not answered in time leaves only this field `'unknown'`: within `gateMs`; with `gateMs: null`, before the
   * cache has been read; in a preparation, before the result is delivered.
   */
  sttRuntime: CacheState
  /** Always `'unknown'`: the browser's HTTP cache cannot be queried. */
  faceModel: CacheState
  /** Always `'unknown'`, for the same reason. */
  sttLibrary: CacheState
  /** Always `'unknown'`, for the same reason. */
  visionRuntime: CacheState
}

/** The ids of the device checks. */
export type DeviceCheckId =
  | 'secure-context' | 'get-user-media' | 'capture-route' | 'webgpu-adapter' | 'jspi' | 'wasm-simd'
  | 'audio-worklet' | 'storage-persisted' | 'media-recorder-mp4' | 'indexeddb' | 'storage-quota'

export const DEVICE_CHECK_IDS: readonly DeviceCheckId[] = [
  'secure-context', 'get-user-media', 'capture-route', 'webgpu-adapter', 'jspi', 'wasm-simd',
  'audio-worklet', 'storage-persisted', 'media-recorder-mp4', 'indexeddb', 'storage-quota',
]

/** One check of the device. */
export interface DeviceCheck {
  id: DeviceCheckId
  status: 'pass' | 'warn' | 'fail' | 'unknown'
  measured: string | number | boolean | null
  reason: string | null
}




const STARTUP_MODE_REGISTRY: Record<StartupReport['mode'], true> = { live: true, record: true }
export const STARTUP_MODES = Object.keys(STARTUP_MODE_REGISTRY) as readonly StartupReport['mode'][]


const REPORT_TRANSCRIPTION_REGISTRY: Record<StartupReport['transcription'], true> = {
  ready: true, pending: true, unavailable: true, failed: true, 'not-requested': true, cached: true, 'not-prepared': true,
}
export const STARTUP_REPORT_TRANSCRIPTIONS = Object.keys(REPORT_TRANSCRIPTION_REGISTRY) as readonly StartupReport['transcription'][]

/** The startup report: plain JSON, the same in the upload and in the session report. */
export interface StartupReport {
  /** `1`, or `2` when the report carries a field or a value that schema 1 does not admit. */
  schema: 1 | 2
  startupId: string
  seq: number
  kind: 'capture' | 'baseline' | 'prepare'
  /** `'live'` for a live capture, for `captureBaseline` and for a live preparation; `'record'` for a recording and its preparation. */
  mode: 'live' | 'record'
  /** A preparation's level; `null` in a capture, a baseline and a recording's preparation. */
  level: PrepareLevel | null
  /** `'capture'` when a capture or a baseline of this client cut the preparation (the one that waited for what was prepared, or one that started while a preparation that asks for no model still waited for its diagnosis); `null` otherwise, and always outside a preparation. */
  cutBy: 'capture' | null
  /** The preparation a capture or a baseline was lent and what it did with it; `null` without one, and always in a preparation. A baseline is lent one only under `keepPrepared`. */
  prepared: PreparedBlock | null
  /**
   * `true` on a preparation that `keepPrepared` served from what the client already kept, without loading anything
   * (then `schema` is `2`). Absent otherwise, and always outside a preparation.
   */
  kept?: boolean
  sdkVersion: string
  kodecVersion: string | null
  /** ISO time the startup began. */
  at: string
  totalMs: number
  outcome: StartupOutcome
  partialReason: PartialReason | null
  capture: 'ok' | 'degraded' | 'unsupported' | null
  transcription: 'ready' | 'cached' | 'pending' | 'unavailable' | 'not-prepared' | 'failed' | 'not-requested'
  /**
   * Estimated ms to download the speech model's weights, at the rate this startup saw while downloading the face
   * model. Weights only, and it tends to come out high. `null`, never `0`, when it cannot be estimated: no face
   * model bytes were counted, that download took under 1 s, the model's weight is not known (or the device check had
   * not answered when the report was frozen), or the weights are already cached. Always `null` in a capture that did
   * not request speech and in a baseline. A preparation estimates it even when it did not prepare speech.
   */
  estimatedSpeechMs: number | null
  stages: StartupStageRecord[]
  device: DeviceCheck[]
  learned: {
    ladderExhausted: boolean | null
    veto: 'none' | 'provisional' | 'definitive' | null
    attemptInFlight: boolean | null
    storageAvailable: boolean | null
  } | null
  transcriptionGate: {
    possible: boolean | null
    pending: boolean
    blocker: string | null
    effectiveExecutor: 'webgpu' | 'wasm' | null
    
    expectedArtifact: 'webgpu' | 'plain' | 'explicit' | null
    
    
    
    
    
    vetoProvisional: boolean | null
  } | null
  userAgent: string | null
  uaVersionToken: string | null
  context: Record<string, string> | null
}

/** The options of `client.prepare()` on a live client. */
export interface PrepareOptions {
  /** `'memory'` (default) loads the models into this page; `'cache'` only downloads them. */
  level?: PrepareLevel
  /** What to prepare. Default `{ face: true, speech: false }`. `speech: true` needs the built-in kodec transcription. */
  models?: { face?: boolean; speech?: boolean }
  /**
   * Caps for this call, merged over the client's `startup.timeouts`. `vision` and `speech` are enforced by kodec from
   * the moment the models are asked for, which is the call itself. `gateMs` is an outer limit, counted from the call, that
   * cuts nothing: if the speech gate does not answer within it, speech is left `'not-prepared'` (`'speech-gate-timeout'`)
   * and `prepare()` resolves; before resolving, the result waits for what remains of the device diagnosis, at most
   * `gateMs`. `null` waits for the speech gate however long it takes, and for the diagnosis only when no model is asked for.
   */
  timeouts?: StartupOptions['timeouts']
  /** Aborts the preparation: it resolves `'aborted'` at once and releases what it loaded. Omit it for none: `null` is refused. */
  signal?: AbortSignal
  /**
   * `true`: reject with `PrepareError` when `outcome` is `'failed'` or `'aborted'`, instead of resolving. Never on
   * `'partial'`, nor on an `'aborted'` with `cutBy: 'capture'`. Default `false`.
   */
  throwOnFailure?: boolean
}

/** The options of `client.prepare()` on a recording client: it only diagnoses the device. */
export interface RecordingPrepareOptions {
  /** Aborts the diagnosis: it resolves `'aborted'`. */
  signal?: AbortSignal
  /** Bounds each check; what does not answer in time is `unknown`. */
  timeouts?: { gateMs?: number | null }
  /** `true`: reject with `PrepareError` when `outcome` is `'failed'` or `'aborted'`. Default `false`. */
  throwOnFailure?: boolean
}

/** The options of `prepareCapture()`: the client's configuration keys, with the same shapes, plus what to warm. */
export interface PrepareCaptureOptions {
  /** Required, and only `'cache'`: without a client nothing could adopt a model loaded into the page. */
  level: 'cache'
  /** What to warm. Default `{ face: true, speech: false }`. `speech: true` needs transcription turned on. */
  prepare?: { face?: boolean; speech?: boolean }
  /** As in `createProtocolClient`, merged with `tenant.transcribe` the same way. */
  transcribe?: TranscribeConfig | false
  /** As in `createProtocolClient`: only its `transcribe` matters here. */
  tenant?: TenantConfig
  /** As in `createProtocolClient`: the MediaPipe models besides the face. */
  models?: ModelSelection
  /** As in `createProtocolClient`. */
  kodec?: KodecTuning
  /** As in `createProtocolClient`: time limits, language, messages, report. */
  startup?: StartupOptions
  onStartupStage?: (e: StartupStageEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  /** Aborts the warming. Omit it for none: `null` is refused. */
  signal?: AbortSignal
  /** `true`: reject with `PrepareError` when `outcome` is `'failed'` or `'aborted'`, never on `'partial'`. Default `false`. */
  throwOnFailure?: boolean
}

/**
 * The options of `captureCacheStatus()`: the configuration keys of `prepareCapture()`, without the preparation's.
 * `onStartupStage` is accepted, and ignored (a cache read has no stages), so one configuration object serves both.
 */
export type CaptureCacheStatusOptions = Omit<PrepareCaptureOptions, 'level' | 'prepare' | 'signal' | 'throwOnFailure'>

/** What `prepare()` settles with. */
export interface PrepareResult {
  /**
   * `'ready'`: what was asked for is ready. `'partial'`: the face is there (or was not asked for) and speech did not
   * arrive. `'failed'`: the face asked for failed (even with speech loaded, which is kept for the next capture), or only
   * speech was asked for and it failed. `'aborted'`: its signal, `release()`, a replacing `prepare()`, `pagehide`, or
   * the capture cut it (`cutBy`).
   */
  outcome: 'ready' | 'partial' | 'failed' | 'aborted'
  /** Why speech did not arrive, with `'partial'`; `null` otherwise. */
  partialReason: PartialReason | null
  /** The level asked for; `null` in a recording, whose preparation only diagnoses the device. */
  level: PrepareLevel | null
  face: 'ready' | 'cached' | 'failed' | 'aborted' | 'not-requested'
  /**
   * `'pending'`: loaded under a provisional video-cost veto; the session decides. A provisional veto that hides a
   * refusal that would remain once it expires (no WebGPU and no `allowWasmWorker`) loads nothing and is
   * `'unavailable'`, with the veto's blocker. `'cached'` (cache level): the speech
   * weights and the onnxruntime runtime were fetched into the browser's cache, and no speech file failed. The library is
   * never known to be there (its cache cannot be read), and on an executor with no runtime to name ahead (WebGPU without
   * JSPI, WASM without `selfHost.wasmPaths`, or a `wasmPaths` object without both keys) the runtime is not fetched
   * (`stt-runtime` skipped `'unsupported'`), nor when the weights were already cached and there is no room left for
   * the runtime (`stt-runtime` skipped `'no-quota'`): the capture fetches what is missing when it starts. Nor does it say the
   * browser keeps it (it may evict the cache). `'not-prepared'`: not
   * fetched ahead (Safari and iOS, a cache level where the weights could not be prefetched, or a gate that did not
   * answer within `gateMs`).
   */
  transcription: 'ready' | 'cached' | 'pending' | 'unavailable' | 'not-prepared' | 'failed' | 'aborted' | 'not-requested'
  /** The device diagnosis's verdict. */
  capture: 'ok' | 'degraded' | 'unsupported' | null
  /** With speech asked for, what kodec's speech gate answered (`pending: true` if it did not answer within `gateMs`). */
  transcriptionGate: StartupReport['transcriptionGate']
  estimatedSpeechMs: number | null
  /**
   * The cache read that runs beside the load, as it stands when the result is delivered (`sttRuntime: 'unknown'` if
   * kodec's gate had not answered by then); `null` if the read had not answered by then, and in a recording.
   */
  cache: PrepareCacheStatus | null
  /** `'capture'` when a capture or a baseline of this client cut this preparation (the one that waited for what was prepared, or one that started while a preparation that asks for no model still waited for its diagnosis); `null` otherwise. */
  cutBy: 'capture' | null
  stages: StartupStageRecord[]
  device: DeviceCheck[]
  /** This preparation's report (`kind: 'prepare'`), frozen: the one sent when `startup.report` asks for it; after `pagehide`, the `unfinished` partial. */
  report: StartupReport
  messageKey: StartupMessageKey | null
  userMessage: string | null
}
