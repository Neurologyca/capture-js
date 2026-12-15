/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { VERSION as KODEC_VERSION } from '@neurologyca/kodec'
import type { CaptureSource, FrameSource, FrameSourceCallbacks, KodecTuning, ModelSelection, SourceOpts } from '../frameSource'
import { resolveQualityConfig, type QualityFlagsConfig, type QualityFlagsOption, type ResolvedQualityConfig } from '../quality/config'
import { QUALITY_FLAGS, type QualityValues } from '../quality/flags'
import { QualityMonitor, type QualityFlagsEvent, type QualitySummary } from '../quality/monitor'
import { watchVisibility, type VisibilityDocument, type VisibilityWatch } from '../quality/visibility'
import {
  beginStartup, CAMERA_STAGES, failAborted, failCameraStart, failStartup, type StartupRun, type StartupSeams,
} from '../startup/run'
import type { ResolvedStartup, StartupStageEvent } from '../startup/types'
import { captureSleep, captureTimer } from './captureTimers'
import { CLIENT_OPTIONS, owns } from './clientCore'
import { CaptureAbortedError, CaptureLostError, CaptureStartError, QualityWatchRequestError, UnknownOptionError } from './errors'
import { CALIBRATION_STAGES } from './gazeCalibration'
import { LOAN_SETTLE_CAP_MS, openLocalSource, type LocalSource } from './localSource'
import type { PreparedLoan } from './preparedSlot'
import type { SessionKeeper } from './preparer'
import { SessionLoan } from './sessionLoan'
import { makeKodecProbe } from './startupKodecProbe'
import type { ProtocolWarningEvent } from './types'



export interface WatchQualityOptions {
  /** `{ type: 'webcam' }` or `{ type: 'stream', stream }`. The tracks of a stream you pass are never stopped. */
  source: CaptureSource
  /** Every change of the flags: the same event as the capture's, with `stepOrder: null`. */
  onQualityFlags?: (e: QualityFlagsEvent) => void
  /** The measured values of every frame kodec delivers. */
  onQualityValues?: (e: QualityValuesEvent) => void
  /** The same setting as in `captureBaseline`; it wins over the client's key by key. `false` is not accepted. */
  qualityFlags?: QualityFlagsConfig
  /** Cancels at any time: before the call resolves it rejects; after, `done` rejects. */
  signal?: AbortSignal
  /** The `<video>` with the camera, as in `captureBaseline`. */
  onStarted?: (v: HTMLVideoElement) => void
}

export interface QualityValuesEvent {
  /** This frame's values, the same as `QualityFlagsEvent.values`; `null` is not measured. */
  values: QualityValues
  /** The frame carries a complete face. */
  face: boolean
  /** Wall clock of the delivery, ms since epoch (as `QualityFlagsEvent.atMs`). */
  atMs: number
}

export interface QualityWatch {
  /** Stops the watch and the camera the SDK opened (never the tracks of a stream you pass) and resolves with the summary. Always the same promise; after a cut it resolves with the summary up to the cut. Never rejects. */
  stop(): Promise<QualitySummary>
  /** Resolves with the summary when the watch ends through `stop()`; rejects with `CaptureLostError` (camera lost or kodec dies) or `CaptureAbortedError` (`signal`) if something cuts it first, and with the SDK's own error if its internal close fails (`stop()` still resolves). If nobody listens, its rejection does not reach unhandledrejection. */
  readonly done: Promise<QualitySummary>
}

export const WATCH_QUALITY_OPTIONS: Record<keyof WatchQualityOptions, true> = {
  source: true, onQualityFlags: true, onQualityValues: true, qualityFlags: true, signal: true, onStarted: true,
}



export function assertWatchQualityOptions(opts: unknown): asserts opts is WatchQualityOptions {
  if (opts === null || typeof opts !== 'object') {
    throw new QualityWatchRequestError('watchQuality: pass an options object with source and onQualityFlags or onQualityValues.')
  }
  const o = opts as Record<string, unknown>
  for (const [key, value] of Object.entries(o)) {
    if (value === undefined || owns(WATCH_QUALITY_OPTIONS, key)) continue
    if (key === 'stopOn') {
      throw new UnknownOptionError('watchQuality: "stopOn" is not an option of a watch — a watch cuts nothing; it only reports the flags.')
    }
    if (owns(CLIENT_OPTIONS, key)) {
      throw new UnknownOptionError(
        `watchQuality: "${key}" is not an option of the watch — it belongs to createProtocolClient({ ${key} }), ` +
        'and passed here it would be ignored.',
      )
    }
    throw new UnknownOptionError(`watchQuality: unknown option "${key}". Valid options: ${Object.keys(WATCH_QUALITY_OPTIONS).join(', ')}.`)
  }
  const source = o.source as { type?: unknown; stream?: unknown } | null | undefined
  if (source == null || typeof source !== 'object' || (source.type !== 'webcam' && source.type !== 'stream')) {
    throw new QualityWatchRequestError(
      "watchQuality: source must be { type: 'webcam' } or { type: 'stream', stream }: the flags are read from the live camera.",
    )
  }
  const stream = source.stream as { getVideoTracks?: unknown } | null | undefined
  if (source.type === 'stream' && (stream == null || typeof stream !== 'object' || typeof stream.getVideoTracks !== 'function')) {
    throw new QualityWatchRequestError("watchQuality: a { type: 'stream' } source needs its MediaStream in source.stream.")
  }
  for (const key of ['onQualityFlags', 'onQualityValues', 'onStarted'] as const) {
    if (o[key] !== undefined && typeof o[key] !== 'function') {
      throw new QualityWatchRequestError(`watchQuality: ${key} must be a function.`)
    }
  }
  if (typeof o.onQualityFlags !== 'function' && typeof o.onQualityValues !== 'function') {
    throw new QualityWatchRequestError('watchQuality: pass onQualityFlags or onQualityValues (or both): a watch with neither has nobody to tell.')
  }
  if (o.qualityFlags === false) {
    throw new QualityWatchRequestError('watchQuality: qualityFlags: false is not accepted — calling watchQuality is already asking for the flags.')
  }
}




export function resolveWatchQualityConfig(client: QualityFlagsOption | undefined, call: QualityFlagsConfig | undefined): ResolvedQualityConfig {
  const out = resolveQualityConfig(client === false ? undefined : client, call, 'watchQuality', (m) => new QualityWatchRequestError(m))
  
  if (out === null) throw new QualityWatchRequestError('watchQuality: the quality flags cannot be turned off for a watch.')
  return out
}


const QUALITY_TICK_MS = 250


const WATCH_STAGES = CALIBRATION_STAGES

export interface QualityWatchDeps {
  
  quality: ResolvedQualityConfig
  
  onEnded: () => void
  fps?: number
  models?: ModelSelection
  kodec?: KodecTuning
  onWarning?: (w: ProtocolWarningEvent) => void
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
  
  /** @internal */ _qualityTimer?: (fn: () => void, ms: number) => () => void
  
  /** @internal */ _document?: VisibilityDocument | null
}



export async function watchQualityCapture(deps: QualityWatchDeps, opts: WatchQualityOptions): Promise<QualityWatch> {
  const now = () => (deps._now ?? Date.now)()
  const sleep = captureSleep(deps)
  const armTimer = captureTimer(deps)

  
  let run: StartupRun | null = null
  let runClosed = false
  let lease: SessionLoan | null = null
  let local: LocalSource | null = null
  let monitor: QualityMonitor | null = null
  let visibility: VisibilityWatch | null = null
  let disarmTick: (() => void) | null = null
  let started = false
  
  let firstFrameSeen = false
  
  let onFlags = opts.onQualityFlags
  let onValues = opts.onQualityValues

  
  
  
  const cut = new AbortController()
  const forwardAbort = () => {
    cut.abort()
    if (started) void finish(new CaptureAbortedError('first-frame', { midCapture: true }))
  }
  const releaseSignal = () => opts.signal?.removeEventListener('abort', forwardAbort)

  let resolveDone!: (s: QualitySummary) => void
  let rejectDone!: (e: unknown) => void
  const done = new Promise<QualitySummary>((resolve, reject) => { resolveDone = resolve; rejectDone = reject })
  
  done.catch(() => {})

  
  
  
  
  
  let ending: Promise<QualitySummary | null> | null = null
  const finish = (error: Error | null, failRun?: (r: StartupRun) => void): Promise<QualitySummary | null> => {
    if (ending) return ending
    let open!: (p: Promise<QualitySummary | null>) => void
    ending = new Promise<QualitySummary | null>((resolve) => { open = resolve })
    
    ending.catch(() => {})
    open(close(error, failRun))
    return ending
  }
  
  
  
  
  const failWith = async (error: Error, failRun?: (r: StartupRun) => void): Promise<never> => {
    try { await finish(error, failRun) } catch (closeError) {
      try {
        const inner = closeError instanceof Error ? closeError.message : String(closeError)
        deps.onWarning?.({
          code: 'quality-watch.close-failed',
          message: `the quality watch failed to start, and closing it failed too: ${inner}. `
            + "The call rejects with the startup's own error.",
        })
      } catch {   }
    }
    throw error
  }
  const close = async (error: Error | null, failRun?: (r: StartupRun) => void): Promise<QualitySummary | null> => {
    let summary: QualitySummary | null = null
    
    let broke: { error: unknown } | null = null
    try {
      onFlags = undefined
      onValues = undefined
      try { disarmTick?.() } catch {   }
      disarmTick = null
      try { visibility?.stop() } catch {   }
      visibility = null
      releaseSignal()
      const m = monitor
      monitor = null
      
      try { summary = m ? m.summary() : null } catch (e) { broke = { error: e } }
      if (run) {
        try {
          if (!runClosed) {
            runClosed = true
            if (failRun) failRun(run)
            
            else if (error && !started) failStartup(run, error)
            else run.finish('resolved')
          }
          
          if (error instanceof CaptureStartError || error instanceof CaptureAbortedError) run.localize(error)
        } catch {   }
      }
      if (local) {
        
        local.stopPoll()
        local.stop()
      } else {
        
        try { lease?.failed() } catch {   }
      }
      
      if (lease) await lease.afterTeardown(LOAN_SETTLE_CAP_MS)
      if (broke) throw broke.error
    } catch (e) {
      broke ??= { error: e }
      throw e
    } finally {
      try { deps.onEnded() } catch {   }
      if (started) {
        if (error) rejectDone(error)
        else if (broke) rejectDone(broke.error)
        else resolveDone(summary as QualitySummary)
      }
    }
    return summary
  }

  try {
    
    run = deps.startup ? beginStartup({
      kind: 'quality-watch', mode: 'live', level: null, startup: { ...deps.startup, report: null }, stages: WATCH_STAGES,
      onStartupStage: deps.onStartupStage, onWarning: deps.onWarning, now, wallNow: () => Date.now(),
      speechRequested: false, kodecVersion: KODEC_VERSION, seams: deps._startup,
      device: { kodec: makeKodecProbe({ capture: deps.kodec?.capture, models: deps.models, transcribe: null }) },
    }) : null
    
    lease = deps.prepared ? new SessionLoan({ loan: deps.prepared, run, speechAdoptable: false, faceOnly: true }) : null
  } catch (e) {
    
    if (!lease) { try { deps.prepared?.giveBack({ faceConsumed: false }) } catch {   } }
    return failWith(e as Error)
  }

  run?.tracker.running('engine-setup')
  if (opts.signal?.aborted) {   
    const e = new CaptureAbortedError('engine-setup')
    return failWith(e, (r) => failAborted(r, e))
  }
  
  run?.tracker.done('engine-setup')
  opts.signal?.addEventListener('abort', forwardAbort, { once: true })

  try {
    local = openLocalSource({
      source: opts.source, run, startup: deps.startup, lease, keeper: deps.keeper,
      fps: deps.fps, models: deps.models, kodec: deps.kodec,
      signal: cut.signal, abortStages: CAMERA_STAGES,
      
      firstFrame: 'any',
      midCapture: () => started,
      lostMessage: (detectedBy) => detectedBy === 'track-ended'
        ? "the camera's video track ended during the quality watch: the watch stopped. Start it again."
        : "the camera's video track was found ended during the quality watch: the watch stopped. Start it again.",
      onStarted: opts.onStarted,
      onWarning: deps.onWarning,
      onCodecEvent: deps.onCodecEvent,
      onCut: (e) => { if (started) void finish(e) },
      onFrame: (f, extras) => { firstFrameSeen = true; monitor?.frame(f, extras?.faceLuma ?? null, null) },
      
      
      
      onCodecError: (code, detail) => {
        if (code === 'capture-stalled') monitor?.codecStalled((detail as { cause?: unknown } | null)?.cause)
        if (code === 'capture-failed' && firstFrameSeen) {
          local?.cut(new CaptureLostError(
            'the face analysis stopped working during the quality watch: the watch stopped. Start it again.',
            { detectedBy: 'codec-failed' },
          ))
        }
      },
      sleep, armTimer,
      _KodecCtor: deps._KodecCtor, makeSource: deps.makeSource, _firstFrameTimeoutMs: deps._firstFrameTimeoutMs,
    })
  } catch (e) {
    return failWith(e as Error)
  }

  const source = local
  let m: QualityMonitor
  try {
    
    
    
    
    m = new QualityMonitor(deps.quality, {
      mode: 'live', now, startWall: null,
      onChange: (e) => { onFlags?.(e) },
      onValues: (values, shape) => { onValues?.({ values, face: shape === 'face', atMs: now() }) },
    })
    monitor = m
    disarmTick = armTimer(() => { monitor?.tick() }, QUALITY_TICK_MS)
    const doc = deps._document !== undefined ? deps._document : (typeof document !== 'undefined' ? document : null)
    visibility = watchVisibility(doc, now, (hidden) => { monitor?.setHidden(hidden) })
    await source.start()
  } catch (e) {
    
    return failWith(e as Error, (r) => {
      if (e instanceof CaptureAbortedError) failAborted(r, e)
      else failCameraStart(r, e)
    })
  }
  if (run) {
    const r = run
    r.tracker.skipped('speech', 'not-requested')
    
    
    void r.deviceSettled().then(() => {
      if (runClosed) return
      runClosed = true
      r.finish('resolved')
    })
  }
  
  if (source.cutError) {
    const e = source.cutError
    return failWith(e)
  }
  if (cut.signal.aborted) {
    const e = new CaptureAbortedError('first-frame', { midCapture: true })
    return failWith(e, (r) => failAborted(r, e))
  }
  started = true

  
  
  const rebuilt = (): QualitySummary => {
    try { return m.summary() } catch {
      return { frames: 0, unevaluatedMs: 0, byFlag: Object.fromEntries(QUALITY_FLAGS.map((f) => [f, null])) as QualitySummary['byFlag'], steps: [] }
    }
  }
  let stopped: Promise<QualitySummary> | null = null
  return {
    
    stop: () => (stopped ??= finish(null).then((s) => s as QualitySummary, rebuilt)),
    done,
  }
}
