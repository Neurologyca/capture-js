/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { VERSION as KODEC_VERSION } from '@neurologyca/kodec'
import type { CaptureSource, FrameSource, FrameSourceCallbacks, KodecTuning, ModelSelection, SourceOpts } from '../frameSource'
import type { CalibrationNotice, CalibrationReport, CalibrationTarget, GazePoint, GazeTracker } from '../gaze/gazeTracker'
import {
  beginStartup, CAMERA_STAGES, failAborted, failCameraStart, failStartup, type StartupRun, type StartupSeams,
} from '../startup/run'
import type { ResolvedStartup, StartupStage, StartupStageEvent } from '../startup/types'
import { CLIENT_OPTIONS, owns } from './clientCore'
import { CalibrationRequestError, CaptureAbortedError, UnknownOptionError } from './errors'
import { LOAN_SETTLE_CAP_MS, openLocalSource, type LocalSource } from './localSource'
import type { PreparedLoan } from './preparedSlot'
import type { SessionKeeper } from './preparer'
import { SessionLoan } from './sessionLoan'
import { makeKodecProbe } from './startupKodecProbe'
import type { ProtocolWarningEvent } from './types'





export interface CalibrateGazeOptions {
  /** The tracker to calibrate, in place: read the report's `ok`, and `gaze.calibrated`. */
  gaze: GazeTracker
  /** `{ type: 'webcam' }` or `{ type: 'stream', stream }`. The tracks of a stream you pass are never stopped. */
  source: CaptureSource
  /** Which point to draw, and when; `null` when there is none to draw. As in `gaze.calibrate()`. */
  onTarget: (t: CalibrationTarget | null) => void
  /** The points, as in `gaze.calibrate()`. */
  points?: GazePoint[]
  /** As in `gaze.calibrate()`: the SDK asks for the instructions and repeats once when it can help. Needs `onNotice`. */
  managedBySdk?: boolean
  /** As in `gaze.calibrate()`. */
  onNotice?: (n: CalibrationNotice | null) => void
  /** Cancels at any moment: the camera stops and the promise rejects with `CaptureAbortedError`. */
  signal?: AbortSignal
  /** The `<video>` with the camera, as in `captureBaseline`. */
  onStarted?: (v: HTMLVideoElement) => void
}

export const CALIBRATE_GAZE_OPTIONS: Record<keyof CalibrateGazeOptions, true> = {
  gaze: true, source: true, onTarget: true, points: true, managedBySdk: true, onNotice: true, signal: true, onStarted: true,
}


export const CALIBRATION_STAGES: readonly StartupStage[] = ['engine-setup', 'device', 'camera', 'face-model', 'first-frame', 'speech']



export function assertCalibrateGazeOptions(opts: unknown): asserts opts is CalibrateGazeOptions {
  if (opts === null || typeof opts !== 'object') {
    throw new CalibrationRequestError('calibrateGaze: pass an options object with gaze, source and onTarget.')
  }
  const o = opts as Record<string, unknown>
  for (const [key, value] of Object.entries(o)) {
    if (value === undefined || owns(CALIBRATE_GAZE_OPTIONS, key)) continue
    if (owns(CLIENT_OPTIONS, key)) {
      throw new UnknownOptionError(
        `calibrateGaze: "${key}" is not an option of the calibration — it belongs to createProtocolClient({ ${key} }), ` +
        'and passed here it would be ignored.',
      )
    }
    throw new UnknownOptionError(`calibrateGaze: unknown option "${key}". Valid options: ${Object.keys(CALIBRATE_GAZE_OPTIONS).join(', ')}.`)
  }
  const gaze = o.gaze as { calibrate?: unknown; forFrame?: unknown } | null | undefined
  if (gaze == null || typeof gaze !== 'object' || typeof gaze.calibrate !== 'function' || typeof gaze.forFrame !== 'function') {
    throw new CalibrationRequestError('calibrateGaze: gaze must be a tracker from createGazeTracker().')
  }
  if (typeof o.onTarget !== 'function') {
    throw new CalibrationRequestError('calibrateGaze: onTarget must be a function: it is how the points are drawn.')
  }
  if (o.managedBySdk === true && typeof o.onNotice !== 'function') {
    throw new CalibrationRequestError('calibrateGaze: managedBySdk: true needs onNotice, to show the instructions and the repeat notice.')
  }
  const source = o.source as { type?: unknown; stream?: unknown } | null | undefined
  if (source == null || typeof source !== 'object' || (source.type !== 'webcam' && source.type !== 'stream')) {
    throw new CalibrationRequestError(
      "calibrateGaze: source must be { type: 'webcam' } or { type: 'stream', stream }: the person follows the points live.",
    )
  }
  const stream = source.stream as { getVideoTracks?: unknown } | null | undefined
  if (source.type === 'stream' && (stream == null || typeof stream !== 'object' || typeof stream.getVideoTracks !== 'function')) {
    throw new CalibrationRequestError("calibrateGaze: a { type: 'stream' } source needs its MediaStream in stream.")
  }
}

export interface GazeCalibrationDeps {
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
}


export async function calibrateGazeCapture(deps: GazeCalibrationDeps, opts: CalibrateGazeOptions): Promise<CalibrationReport> {
  const now = () => (deps._now ?? Date.now)()
  let run: StartupRun | null
  let lease: SessionLoan | null
  try {
    
    run = deps.startup ? beginStartup({
      kind: 'calibration', mode: 'live', level: null, startup: { ...deps.startup, report: null }, stages: CALIBRATION_STAGES,
      onStartupStage: deps.onStartupStage, onWarning: deps.onWarning, now, wallNow: () => Date.now(),
      speechRequested: false, kodecVersion: KODEC_VERSION, seams: deps._startup,
      device: { kodec: makeKodecProbe({ capture: deps.kodec?.capture, models: deps.models, transcribe: null }) },
    }) : null
    
    lease = deps.prepared ? new SessionLoan({ loan: deps.prepared, run, speechAdoptable: false, faceOnly: true }) : null
  } catch (e) {
    
    try { deps.prepared?.giveBack({ faceConsumed: false }) } catch {   }
    throw e
  }
  try {
    return await runCalibration(deps, opts, run, lease)
  } catch (e) {
    
    try { lease?.failed() } catch {   }
    if (run) failStartup(run, e)
    throw e
  }
}

async function runCalibration(
  deps: GazeCalibrationDeps, opts: CalibrateGazeOptions, run: StartupRun | null, lease: SessionLoan | null,
): Promise<CalibrationReport> {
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

  
  
  
  const cut = new AbortController()
  const inner = new AbortController()
  cut.signal.addEventListener('abort', () => inner.abort(), { once: true })
  const forwardAbort = () => cut.abort()
  opts.signal?.addEventListener('abort', forwardAbort, { once: true })
  const releaseSignal = () => opts.signal?.removeEventListener('abort', forwardAbort)

  let inCalibration = false
  let local: LocalSource
  try {
    local = openLocalSource({
      source: opts.source, run, startup: deps.startup, lease, keeper: deps.keeper,
      fps: deps.fps, models: deps.models, kodec: deps.kodec, gaze: opts.gaze,
      signal: cut.signal, abortStages: CAMERA_STAGES,
      midCapture: () => inCalibration,
      lostMessage: (detectedBy) => detectedBy === 'track-ended'
        ? "the camera's video track ended during the gaze calibration: it cannot be completed. Calibrate again."
        : "the camera's video track was found ended during the gaze calibration: it cannot be completed. Calibrate again.",
      onStarted: opts.onStarted,
      onWarning: deps.onWarning,
      onCodecEvent: deps.onCodecEvent,
      onCut: () => inner.abort(),
      sleep, armTimer,
      _KodecCtor: deps._KodecCtor, makeSource: deps.makeSource, _firstFrameTimeoutMs: deps._firstFrameTimeoutMs,
    })
  } catch (e) {
    releaseSignal()
    throw e
  }

  try {
    try {
      await local.start()
    } catch (e) {
      
      
      if (run) {
        if (e instanceof CaptureAbortedError) failAborted(run, e)
        else failCameraStart(run, e)
      }
      local.stopPoll()
      local.stop()
      
      
      if (lease) await lease.afterTeardown(LOAN_SETTLE_CAP_MS)
      throw e
    }
    if (run) {
      const r = run
      r.tracker.skipped('speech', 'not-requested')
      
      
      void r.deviceSettled().then(() => { r.finish('resolved') })
    }
    
    local.throwIfCut()
    if (cut.signal.aborted) throw abortedMidCapture(run)
    inCalibration = true
    try {
      return await opts.gaze.calibrate({
        onTarget: opts.onTarget,
        ...(opts.points !== undefined ? { points: opts.points } : {}),
        ...(opts.managedBySdk !== undefined ? { managedBySdk: opts.managedBySdk } : {}),
        ...(opts.onNotice !== undefined ? { onNotice: opts.onNotice } : {}),
        signal: inner.signal,
      })
    } catch (caught) {
      
      
      if (local.cutError) throw local.cutError
      if (cut.signal.aborted) throw abortedMidCapture(run)
      throw caught
    }
  } finally {
    local.stopPoll()
    local.stop()
    releaseSignal()
  }
}

function abortedMidCapture(run: StartupRun | null): CaptureAbortedError {
  const e = new CaptureAbortedError('first-frame', { midCapture: true })
  
  if (run) failAborted(run, e)
  return e
}
