/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame, ChannelSelection } from '../types'
import type { FrameExtras } from '../quality/faceLuma'
import type { GazeTracker } from '../gaze/gazeTracker'
import { classifyFrameShape, type FrameShape } from './frameShape'
import {
  KodecFrameSource, SOURCE_ENDED_AT_START, WEBCAM_ENDED_AT_START, isKodecReloadStall, readVideoTrackState, type CaptureSource,
  type FrameSource, type FrameSourceCallbacks, type KodecTuning, type ModelSelection, type SourceOpts,
} from '../frameSource'
import { CaptureAbortedError, CaptureLostError, CaptureStartError } from './errors'
import { trackKind } from './trackKind'
import { assertVideoPlaying, isStallOfEndedVideo } from './videoGuard'
import { raceAbort } from '../startup/race'
import { stageInFlight, visionStart, type StartupRun } from '../startup/run'
import type { ResolvedStartup, StartupStage } from '../startup/types'
import type { KeptReturn } from './preparedSlot'
import type { SessionKeeper } from './preparer'
import { SessionLoan, faceContextLostWarning, isFaceReloadFailure, preparedFaceLostWarning, preparedNoticeFields, preparedNoticeWarning } from './sessionLoan'
import type { ProtocolWarningEvent } from './types'






export const FIRST_FRAME_TIMEOUT_MS = 15_000

export const TRACK_POLL_MS = 250

export const LOAN_SETTLE_CAP_MS = 1_000

export interface LocalSourceOpts {
  source: CaptureSource
  run: StartupRun | null
  
  startup?: ResolvedStartup
  lease: SessionLoan | null
  keeper?: SessionKeeper
  fps?: number
  models?: ModelSelection
  channels?: ChannelSelection
  kodec?: KodecTuning
  
  gaze?: GazeTracker
  
  signal: AbortSignal | null
  
  abortStages: readonly StartupStage[]
  
  midCapture: () => boolean
  
  lostMessage: (detectedBy: 'track-ended' | 'track-state') => string
  onStarted?: (v: HTMLVideoElement) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  
  onCodecEvent?: (name: string, detail: unknown) => void
  
  onFrame?: (f: BackendFrame, extras: FrameExtras | undefined, shape: FrameShape) => void
  
  onCodecError?: (code: string, detail: unknown) => void
  
  onCut?: (e: Error) => void
  
  onVideoEnded?: () => void
  sleep: (ms: number) => Promise<void>
  armTimer: (fn: () => void, ms: number) => () => void
  _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
  makeSource?: (cb: FrameSourceCallbacks, opts?: SourceOpts) => FrameSource
  _firstFrameTimeoutMs?: number
  
  
  
  firstFrame?: 'face' | 'any'
}

export interface LocalSource {
  readonly source: FrameSource
  readonly codecErrorCounts: Record<string, number>
  
  readonly framesDropped: number
  readonly cutError: Error | null
  untilAbort<T>(p: Promise<T>): Promise<T>
  stageNow(): StartupStage
  setPhase(stage: StartupStage): void
  
  
  start(): Promise<void>
  
  cut(e: Error): void
  throwIfCut(): void
  
  closeWindow(): void
  stopPoll(): void
  
  stop(): void
}


export function openLocalSource(o: LocalSourceOpts): LocalSource {
  const { run, lease } = o
  
  let phase: StartupStage = 'camera'
  const stageNow = (): StartupStage => (run ? stageInFlight(run, o.abortStages) : undefined) ?? phase
  const untilAbort = <T>(p: Promise<T>): Promise<T> => raceAbort(p, o.signal ?? undefined, () => new CaptureAbortedError(stageNow(), { midCapture: o.midCapture() }))
  const vision = visionStart(run, o.startup?.timeouts.vision ?? null)

  const codecErrorCounts: Record<string, number> = {}
  const anyFrame = o.firstFrame === 'any'
  let framesDropped = 0
  let firstFrameSeen = false
  let firstFrameWaiters: (() => void)[] = []
  let stopped = false

  const cbs: FrameSourceCallbacks = {
    onCameraReady: vision.onCameraReady,
    onFrame: (f: BackendFrame, extras?: FrameExtras) => {
      const shape = classifyFrameShape(f)
      if ((anyFrame || (shape === 'face' && f.headPose != null)) && !firstFrameSeen) {
        firstFrameSeen = true
        for (const w of firstFrameWaiters) w()
        firstFrameWaiters = []
      }
      o.onFrame?.(f, extras, shape)
    },
    onStarted: o.onStarted,
    onCodecEvent: (name, detail) => {
      
      if (name === 'load-stage' && run) { try { run.tracker.loadStage(detail) } catch {   } }
      
      if (name === 'frame-dropped') {
        const total = (detail as { total?: unknown } | null)?.total
        if (typeof total === 'number' && Number.isFinite(total)) framesDropped = total
      }
      o.onCodecEvent?.(name, detail)
    },
    onCodecError: (detail) => {
      const code = (detail as { code?: string })?.code ?? 'unknown'
      
      
      
      if (lease && (code === 'prepared-stale' || code === 'prepared-already-adopted')) {
        lease.notice(code, 'face')
        try { o.onWarning?.(preparedNoticeWarning(code, 'face', preparedNoticeFields(detail))) } catch {   }
        return
      }
      
      
      if (code === 'prepared-face-lost') {
        lease?.noteFaceReloaded()
        rearmFirstFrame(o.startup?.timeouts.vision.totalMs ?? (o._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { o.onWarning?.(preparedFaceLostWarning(detail)) } catch {   }
        return
      }
      
      
      if (code === 'face-context-lost') {
        rearmFirstFrame(o.startup?.timeouts.vision.totalMs ?? (o._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS))
        try { o.onWarning?.(faceContextLostWarning()) } catch {   }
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
      
      if (isStallOfEndedVideo(code, o.source)) return
      
      if (o.source.type === 'video' && code === 'track-ended') { o.onVideoEnded?.(); return }
      
      
      if (code === 'track-ended' && trackKind(detail) === 'video') {
        codecErrorCounts[code] = (codecErrorCounts[code] ?? 0) + 1
        cameraDied('track-ended')
        return
      }
      o.onCodecError?.(code, detail)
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

  
  
  
  let cutError: Error | null = null
  let windowClosed = false
  const throwIfCut = (): void => { if (cutError) throw cutError }
  const cut = (e: Error): void => {
    if (cutError || stopped || windowClosed || o.signal?.aborted) return
    cutError = e
    o.onCut?.(e)
  }
  
  const cameraDied = (detectedBy: 'track-ended' | 'track-state'): void => {
    
    const atStart = o.source.type === 'webcam' ? WEBCAM_ENDED_AT_START : SOURCE_ENDED_AT_START
    if (failFirstFrame(new CaptureStartError(atStart, { stage: 'source', reason: 'error' }))) return
    cut(new CaptureLostError(o.lostMessage(detectedBy), { detectedBy }))
  }
  
  
  
  let disarmPoll: (() => void) | null = null
  const pollTrack = (): void => {
    if (o.source.type === 'video' || stopped || windowClosed) return
    let state: 'live' | 'muted' | 'ended' | null
    try { state = readVideoTrackState(source, o.source) } catch { return }
    
    if (state === 'ended') cameraDied('track-state')
  }
  const stopPoll = (): void => {
    try { disarmPoll?.() } catch {   }
    disarmPoll = null
  }

  
  const sourceOpts: SourceOpts = {
    audio: false, models: o.models, channels: o.channels, kodec: o.kodec,
    ...(o._KodecCtor ? { _KodecCtor: o._KodecCtor } : {}),
    ...(lease ? { prepared: lease.loan } : {}),
    ...(o.keeper ? {
      keepAtStop: () => o.keeper!.keepAtStop(lease?.loan ?? null),
      returnKept: (r: KeptReturn) => o.keeper!.returnKept(r),
    } : {}),
    ...(o.gaze ? { gaze: o.gaze } : {}),
  }
  const source: FrameSource = o.makeSource
    ? o.makeSource(cbs, sourceOpts)
    : new KodecFrameSource(cbs, o.fps && o.fps > 0 ? o.fps : undefined, sourceOpts)

  
  
  const noteVideoEnded = () => { o.onVideoEnded?.() }
  let unwatchVideoEnd: (() => void) | null = null

  const start = async (): Promise<void> => {
    try {
      
      
      await vision.start(o.source.type, (limits) => lease
        ? lease.track(source, source.start(o.source, limits))
        : source.start(o.source, limits), untilAbort,
        { ownsLoadClock: source.ownsLoadClock === true, signal: o.signal ?? undefined })
      
      
      lease?.noSpeech()
      phase = 'first-frame'
      if (o.source.type !== 'video') disarmPoll = o.armTimer(pollTrack, TRACK_POLL_MS)
      if (o.source.type === 'video') {
        const el = o.source.el
        el.addEventListener('ended', noteVideoEnded)
        unwatchVideoEnd = () => el.removeEventListener('ended', noteVideoEnded)
      }
      
      run?.tracker.running('first-frame')
      
      
      await untilAbort(assertVideoPlaying(o.source, { sleep: o.sleep }))
      
      
      
      
      
      if (!firstFrameSeen && firstFrameFailure) throw firstFrameFailure
      if (!firstFrameSeen) {
        await untilAbort(new Promise<void>((resolve, reject) => {
          let timer: ReturnType<typeof setTimeout> | undefined
          
          let deadline = 0
          
          const drop = () => {
            clearTimeout(timer)
            firstFrameWaiters = firstFrameWaiters.filter((w) => w !== waiter)
            o.signal?.removeEventListener('abort', drop)
            if (activeFirstFrame === ctl) activeFirstFrame = null
          }
          const waiter = () => { drop(); resolve() }
          o.signal?.addEventListener('abort', drop, { once: true })
          
          
          
          const arm = (ms: number, rearmed = false) => {
            clearTimeout(timer)
            deadline = Date.now() + ms
            timer = setTimeout(() => {
              drop()
              const since = rearmed ? 'of the face analysis starting to load again' : 'of starting the source'
              const source = o.source.type === 'webcam' ? 'webcam' : 'media'
              
              
              
              
              reject(anyFrame
                ? new CaptureStartError(
                  `kodec delivered no frame within ${ms}ms ${since} ` +
                  '(the camera delivered no new frames, or the face model rejected every frame)' +
                  (framesDropped > 0 ? `; ${framesDropped} frames dropped by the face model` : ''),
                  { stage: 'first-frame', reason: 'timeout', source, anyFrame: true },
                )
                : new CaptureStartError(
                  `no usable frame within ${ms}ms ${since}: ` +
                  'kodec produced nothing (model failed to load, WASM/GPU path unavailable, no face detected, ' +
                  'or a <video> source that stopped playing)',
                  { stage: 'first-frame', reason: 'timeout', source },
                ))
            }, Math.min(ms, 2_147_483_647))
            ;(timer as unknown as { unref?: () => void }).unref?.()
          }
          
          const ctl = { rearm: (ms: number) => arm(Math.max(deadline - Date.now(), ms), true), fail: (e: Error) => { drop(); reject(e) } }
          const base = o._firstFrameTimeoutMs ?? FIRST_FRAME_TIMEOUT_MS
          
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
      
      throw e
    }
  }

  return {
    source,
    codecErrorCounts,
    get framesDropped() { return framesDropped },
    get cutError() { return cutError },
    untilAbort,
    stageNow,
    setPhase: (stage) => { phase = stage },
    start,
    cut,
    throwIfCut,
    closeWindow: () => {
      
      pollTrack()
      windowClosed = true
      stopPoll()
    },
    stopPoll,
    stop: () => {
      if (stopped) return
      stopped = true
      try { unwatchVideoEnd?.(); unwatchVideoEnd = null } catch {   }
      try { source.stop() } catch {   }
      
      try { lease?.teardown() } catch {   }
    },
  }
}
