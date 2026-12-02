/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { Kodec, type KodecLoadError, type LoadLimits } from '@neurologyca/kodec'
import type { BackendFrame, ChannelSelection, LiveSignal, LiveSignals, LiveLandmarks } from './types'
import { wireKodecFrames } from './kodecFrames'
import { kodecVisionOptions } from './kodecLoadOptions'
import type { GazeTracker } from './gaze/gazeTracker'
import { CaptureStartError, UnknownOptionError } from './engine2/errors'
import { DEFAULT_STARTUP_TIMEOUTS } from './startup/options'
import { videoElementAudioTracks, waitForVideoMetadata } from './videoAudio'
import { videoCanvasStream, type VideoCanvasStream } from './videoCanvas'
import type { FrameExtras } from './quality/faceLuma'
import { normalizeTrack, type CaptureTrackInfo } from './device'
import type { KeepResultLike, KeptReturn, KodecPreparedLike, PreparedLoan } from './engine2/preparedSlot'

export { FORWARDED_CODEC_EVENTS, PACKET_MATCH_TOLERANCE_MS } from './kodecFrames'













export interface ModelSelection { hands?: boolean; body?: boolean }











export interface KodecTuning {
  delegate?: 'auto' | 'GPU' | 'CPU'
  capture?: 'auto' | 'mstp' | 'rvfc'
  visionUrl?: string
  wasmUrl?: string
  faceModel?: string
  handModel?: string
  poseModel?: string
}





export interface SourceOpts {
  
  
  
  audio?: boolean
  models?: ModelSelection
  channels?: ChannelSelection
  kodec?: KodecTuning
  mediaClock?: () => number | null
  gaze?: GazeTracker
  /** @internal */
  _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
  /** @internal */
  _now?: () => number
  
  
  /** @internal */ prepared?: PreparedLoan
  
  
  
  /** @internal */ keepAtStop?: () => boolean
  
  
  
  /** @internal */ returnKept?: (r: KeptReturn) => void
}




/** @internal */
export type KodecPreparedNoticeCode = 'prepared-stale' | 'prepared-already-adopted'
/** @internal */
export interface PreparedNotice {
  part: 'face'
  
  code: KodecPreparedNoticeCode
  
  fields: string[] | null
}


export type CaptureSource =
  | { type: 'webcam' }
  | { type: 'video'; el: HTMLVideoElement }
  | { type: 'stream'; stream: MediaStream }
  
  
  | { type: 'frames' }

export interface FrameSourceCallbacks {
  
  
  
  
  onCameraReady?: () => void
  
  onFrame: (frame: BackendFrame, extras?: FrameExtras) => void
  onLive?: (signal: LiveSignal) => void
  
  
  onSignals?: (signals: LiveSignals) => void
  onLandmarks?: (frame: LiveLandmarks) => void
  onStarted?: (videoEl: HTMLVideoElement) => void
  
  
  
  
  
  
  
  
  
  
  
  
  onTranscriptionCut?: (cut: unknown) => void
  
  
  
  
  
  
  
  
  
  onCodecError?: (detail: unknown) => void
  
  
  
  
  
  
  
  
  
  
  
  onCodecEvent?: (name: string, detail: unknown) => void
}






export function sttCutReason(cut: unknown): string | null {
  if (!cut || typeof cut !== 'object') return null
  const r = (cut as { reason?: unknown }).reason
  return typeof r === 'string' ? r : null
}


export interface FrameSource {
  
  
  
  
  /**
   * Starts the source. `limits` bound the face-model load, in milliseconds: `timeoutMs` is counted from the moment the
   * source calls `onCameraReady` (not from this call), `stallMs` is the stall threshold, and `signal` cuts the load.
   * Absent fields mean no limit (or the model loader's own default).
   */
  start(source: CaptureSource, limits?: { signal?: AbortSignal; timeoutMs?: number; stallMs?: number }): Promise<void>
  
  
  /**
   * True when the source hands `limits` to its model loader, which then times the load itself; the caller runs no timer
   * of its own over `start()`. Absent: the caller caps `start()` itself, counting from `onCameraReady`, or from the call
   * to `start()` until the source signals the camera (a source that never signals it is capped from the call).
   */
  readonly ownsLoadClock?: boolean
  
  
  
  /** @internal */ readonly kodecRunning?: boolean
  
  
  /** @internal */ readonly kodecStartFulfilled?: boolean
  /** @internal */ readonly facePrepared?: boolean | null
  /** @internal */ readonly faceAdoptedSoFar?: boolean
  /** @internal */ readonly faceAdoptionNoted?: boolean
  /** @internal */ readonly preparedFaceConsumed?: boolean
  /** @internal */ readonly preparedNotices?: readonly PreparedNotice[]
  stop(): void
  /**
   * The state of the video track the source reads: `'live'`, `'muted'` or `'ended'`, or `null` when it has no track to
   * read or has not started.
   */
  videoTrackState?(): 'live' | 'muted' | 'ended' | null
  /** The id kodec generated for this capture, or null before start(). */
  readonly kodecSessionId: string | null
}



const MAX_TIMEOUT_MS = 2_147_483_647

export class KodecFrameSource implements FrameSource {
  /** Always `true`: kodec times the face-model load with the `limits` given to `start()`. */
  readonly ownsLoadClock = true
  private instance: Kodec | null = null
  private stream: MediaStream | null = null
  private ownsStream = false
  
  private streamHasSourceTrack = false
  private canvas: VideoCanvasStream | null = null
  private stopped = false
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private sessionId: string | null = null

  
  
  
  
  
  
  
  
  
  
  
  
  
  alignmentMisses = 0
  
  
  
  
  framesBeforeFirstPacket = 0

  
  /** @internal */ kodecRunning = false
  
  
  
  /** @internal */ kodecStartFulfilled = false
  
  
  
  /** @internal */ facePrepared: boolean | null = null
  
  
  
  
  /** @internal */ get faceAdoptedSoFar(): boolean {
    return this.faceAdoptionNoted || this.facePrepared === true || (this.facePrepared === null && this.instance?.facePrepared === true)
  }
  
  
  
  
  
  
  /** @internal */ faceAdoptionNoted = false
  
  
  
  
  
  
  
  
  
  
  
  
  /** @internal */ preparedFaceConsumed = false
  
  /** @internal */ readonly preparedNotices: PreparedNotice[] = []

  
  
  
  
  
  
  constructor(
    private cb: FrameSourceCallbacks,
    private fps?: number,
    private opts: SourceOpts = {},
  ) {}

  
  
  get mediaStream(): MediaStream | null { return this.stream }

  videoTrackState(): 'live' | 'muted' | 'ended' | null {
    if (!this.streamHasSourceTrack || this.stream === null) return null
    return trackState(this.stream)
  }

  
  
  
  
  get kodec(): Kodec | null { return this.instance }

  
  /** The id kodec generated for this capture, or `null` before `start()`. */
  get kodecSessionId(): string | null { return this.sessionId }

  async start(source: CaptureSource, limits?: Parameters<FrameSource['start']>[1]): Promise<void> {
    
    
    if (source.type === 'frames') {
      throw new UnknownOptionError('KodecFrameSource cannot start a { type: "frames" } source: recorded frames are replayed through @neurologyca/capture/replay')
    }
    this.stopped = false
    if (source.type === 'webcam') {
      
      
      
      
      
      
      
      
      
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: this.opts.audio === true
          ? { autoGainControl: false, noiseSuppression: false, echoCancellation: false } as MediaTrackConstraints
          : false,
      })
      
      
      if (this.stopped) { this.releaseLateStream(this.stream); return }
      this.ownsStream = true
      this.streamHasSourceTrack = true
      this.cb.onStarted?.(this.makePreview(this.stream))
    } else if (source.type === 'stream') {
      
      
      this.stream = source.stream
      this.streamHasSourceTrack = true
      this.ownsStream = false
      this.cb.onStarted?.(this.makePreview(source.stream))
    } else {
      this.canvas = videoCanvasStream(source.el, this.fps)
      this.stream = this.canvas.stream
      this.streamHasSourceTrack = false
      
      
      
      if (this.opts.audio === true) {
        
        
        await waitForVideoMetadata(source.el)
        if (this.stopped) return
        const audio = await videoElementAudioTracks(source.el)
        if (this.stopped) { for (const t of audio) t.stop(); return }
        for (const t of audio) this.stream.addTrack(t)
      }
      
      
      
      
      
      this.ownsStream = true
      this.cb.onStarted?.(source.el)
    }

    this.cb.onCameraReady?.()
    const now = this.opts._now ?? Date.now
    const cameraReadyAt = now()

    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    const k = this.opts.kodec
    const Ctor = this.opts._KodecCtor ?? ((e: string, o: Record<string, unknown>) => new Kodec(e, o))
    const loan = this.opts.prepared
    const kodec = Ctor('', {
      skipWs: true,
      ...(this.fps != null ? { fps: this.fps } : {}),
      ...(k?.capture ? { capture: k.capture } : {}),
      ...kodecVisionOptions({ models: this.opts.models, kodec: k }),
      ...(loan ? { prepared: loan.handle } : {}),
      
      
      
      
      ...(this.opts.returnKept ? { keepModels: true } : {}),
    }) as Kodec
    this.instance = kodec
    
    
    this.watchFaceReload(kodec, Math.min(limits?.timeoutMs ?? DEFAULT_STARTUP_TIMEOUTS.vision.totalMs, MAX_TIMEOUT_MS))
    
    if (loan) {
      kodec.addEventListener('error', (e: Event) => {
        if (this.instance !== kodec) return
        const code = (e as CustomEvent<{ code?: unknown } | null>).detail?.code
        if (code === 'prepared-face-lost' || (code === 'capture-failed' && kodec.facePrepared === true)) this.faceAdoptionNoted = true
      })
    }
    
    
    if (this.opts.returnKept) this.watchKeep(kodec)
    
    
    
    
    
    
    
    const live = () => this.instance === kodec && !this.stopped && this.keepWatch.get(kodec)?.collected !== true
    
    
    
    
    
    
    
    let inStartCall = false
    
    
    
    
    
    
    let startPending = false
    const deadWebcamWhileStarting = (): boolean => startPending && source.type === 'webcam'
      && this.stream !== null && sourceHasEnded(source, this.stream)
    const cb = withoutStartRefusal(guardCallbacks(this.cb, live), () => inStartCall, deadWebcamWhileStarting)
    
    wireKodecFrames(kodec, cb, {
      channels: this.opts.channels,
      mediaClock: this.opts.mediaClock,
      gaze: this.opts.gaze,
      hasAudioTrack: () => (this.stream?.getAudioTracks().length ?? 0) > 0,
    }, {
      countAlignmentMiss: () => { this.alignmentMisses++ },
      countFrameBeforeFirstPacket: () => { this.framesBeforeFirstPacket++ },
      noteSessionId: (id) => { this.sessionId ??= id },
    })

    await new Promise((r) => setTimeout(r, 300)) 
    if (this.stopped) return 
    
    
    if (this.stream) {
      
      
      
      if (loan && limits?.signal?.aborted) return
      
      
      
      
      
      if (sourceHasEnded(source, this.stream)) {
        throw new CaptureStartError(source.type === 'webcam' ? WEBCAM_ENDED_AT_START : SOURCE_ENDED_AT_START,
          { stage: 'source', reason: 'error' })
      }
      
      const kodecLimits: LoadLimits = {}
      if (limits?.signal) kodecLimits.signal = limits.signal
      if (limits?.timeoutMs != null) {
        const left = limits.timeoutMs - (now() - cameraReadyAt)
        
        if (left <= 0) {
          throw new CaptureStartError(`the face model did not load within ${limits.timeoutMs} ms of the camera starting`,
            { stage: 'face-model', reason: 'timeout' })
        }
        kodecLimits.timeoutMs = Math.min(left, MAX_TIMEOUT_MS)
      }
      if (limits?.stallMs != null) kodecLimits.stallMs = Math.min(limits.stallMs, MAX_TIMEOUT_MS)
      
      
      
      
      
      
      
      let loadBegan = false
      const onLoadStage = (e: Event): void => {
        const d = (e as CustomEvent<{ stage?: unknown; parent?: unknown } | null>).detail
        if (d && (d.stage === 'face-model' || d.parent === 'face-model')) loadBegan = true
      }
      kodec.addEventListener('load-stage', onLoadStage)
      
      let startSettled = false
      if (loan) {
        kodec.addEventListener('error', (e: Event) => {
          if (startSettled || this.instance !== kodec) return
          const d = (e as CustomEvent<{ code?: unknown; fields?: unknown } | null>).detail
          if (d?.code !== 'prepared-stale' && d?.code !== 'prepared-already-adopted') return
          const fields = Array.isArray(d.fields) ? d.fields.filter((f): f is string => typeof f === 'string') : null
          this.preparedNotices.push({ part: 'face', code: d.code, fields })
        })
      }
      let starting: Promise<void>
      inStartCall = true
      startPending = true
      try {
        starting = limits ? kodec.start(this.stream, kodecLimits) : kodec.start(this.stream)
      } catch (e) {
        startPending = false
        throw e
      } finally {
        inStartCall = false
      }
      if (loan) this.preparedFaceConsumed = true
      
      
      
      
      
      
      starting.then(
        () => { this.kodecStartFulfilled = true; if (this.instance !== kodec) stopQuietly(kodec) },
        () => { if (this.instance !== kodec) stopQuietly(kodec) },
      )
      try {
        await starting
        startSettled = true
        startPending = false
        if (this.instance === kodec && !this.stopped) {
          this.kodecRunning = true
          this.facePrepared = kodec.facePrepared === true
        }
      } catch (cause) {
        startSettled = true
        startPending = false
        
        
        if (loan && this.instance === kodec && !this.stopped && !loadBegan && !isFaceStepRejection(cause)) this.preparedFaceConsumed = false
        
        
        
        if (this.stopped || this.instance !== kodec) return
        
        
        const code = (cause as Partial<KodecLoadError> | null)?.code
        
        
        if (code === 'load-aborted') return
        if (code === 'load-timeout') {
          const sub: unknown = (cause as Partial<KodecLoadError>).subStage
          const subStage = sub === 'vision-runtime' || sub === 'face-asset' || sub === 'vision-create' ? sub : null
          throw new CaptureStartError(`the face model did not load within ${limits?.timeoutMs} ms of the camera starting`
            + (subStage ? ` (kodec stopped it at ${subStage})` : ''), { stage: 'face-model', reason: 'timeout', subStage, cause })
        }
        
        
        
        
        if ((cause as { reason?: unknown } | null)?.reason === 'integrity') {
          const sub: unknown = (cause as { subStage?: unknown }).subStage
          const subStage = sub === 'vision-runtime' || sub === 'face-asset' || sub === 'vision-create' ? sub : 'face-asset'
          throw new CaptureStartError(`the face model failed its integrity check (kodec stopped it at ${subStage})`,
            { stage: 'face-model', reason: 'integrity', subStage, cause })
        }
        
        
        const loadFailed = loadBegan || isFaceStepRejection(cause)
        if (!loadFailed) {
          
          const why = cause instanceof Error ? cause.message : String(cause)
          throw new CaptureStartError(`kodec refused to start the capture: ${why}`, { stage: 'source', reason: 'error', cause })
        }
        throw new CaptureStartError('kodec failed to start: the face model could not be loaded', { stage: 'face-model', reason: 'error', cause })
      }
      
      
      if (source.type === 'webcam' && !this.stopped && this.instance === kodec && this.stream !== null && sourceHasEnded(source, this.stream)) {
        throw new CaptureStartError(WEBCAM_ENDED_AT_START, { stage: 'source', reason: 'error' })
      }
    }
  }

  stop(): void {
    this.stopped = true
    this.clearReloadWatch?.()
    this.clearReloadWatch = null
    const canvasTracks = this.canvas?.ownTracks ?? []
    
    
    let canvasFailure: { error: unknown } | null = null
    try { this.canvas?.stop() } catch (error) { canvasFailure = { error } }
    this.canvas = null
    const kodec = this.instance
    
    
    
    
    
    
    const w = kodec ? this.keepWatch.get(kodec) : undefined
    let back: unknown = null
    
    
    let kodecFailure: { error: unknown } | null = null
    if (kodec) {
      try { back = w ? kodec.stop({ keepModels: w.delivered ? false : this.askKeep() }) : kodec.stop() }
      catch (error) { kodecFailure = { error } }
    }
    this.instance = null
    
    
    if (kodec && !kodecFailure) this.deliverKept(kodec, back)
    
    if (this.ownsStream) this.stream?.getTracks().filter((t) => !canvasTracks.includes(t)).forEach((t) => t.stop())
    this.stream = null
    if (canvasFailure) throw canvasFailure.error
    if (kodecFailure) throw kodecFailure.error
  }

  
  private clearReloadWatch: (() => void) | null = null

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private watchFaceReload(kodec: Kodec, capMs: number): void {
    let framed = false
    let lossCode: string | null = null
    let reloadFrom: number | null = null
    let reloadReady: number | null = null
    let reloadTo: number | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const clear = (): void => { if (timer !== null) { clearTimeout(timer); timer = null } }
    const mine = (): boolean => this.instance === kodec && !this.stopped && this.keepWatch.get(kodec)?.collected !== true
    this.clearReloadWatch = clear
    kodec.addEventListener('landmarks', () => {
      framed = true
      if (reloadReady !== null && reloadTo === null) reloadTo = performance.now()
    })
    kodec.addEventListener('error', (e: Event) => {
      const detail = (e as CustomEvent<{ code?: unknown; cause?: unknown; idleMs?: unknown } | null>).detail
      const code = detail?.code
      if (code === 'face-context-lost' || code === 'prepared-face-lost') {
        lossCode ??= code
        reloadFrom = performance.now(); reloadReady = null; reloadTo = null
      } else if (code === 'capture-failed') clear()
      else if (code === 'capture-stalled' && detail?.cause === 'main-thread-blocked' && reloadFrom !== null) {
        const gapTo = performance.now()
        const gapFrom = gapTo - (typeof detail.idleMs === 'number' && detail.idleMs > 0 ? detail.idleMs : 0)
        const end = reloadTo ?? (reloadReady !== null ? reloadReady + RELOAD_FIRST_FRAME_CAP_MS : null)
        if (gapFrom >= reloadFrom - KODEC_STALL_CHECK_MS && (end === null || gapTo <= end + KODEC_STALL_CHECK_MS)) {
          RELOAD_STALLS.add(detail)
        }
      }
    })
    kodec.addEventListener('status', (e: Event) => {
      const s = (e as CustomEvent<unknown>).detail
      if (s === 'ready' || s === 'stopped') {
        if (reloadFrom !== null && reloadTo === null) {
          if (s === 'stopped') reloadTo = performance.now()
          else reloadReady ??= performance.now()
        }
        clear(); return
      }
      if (s !== 'loading' || !framed || !mine()) return
      clear()
      timer = setTimeout(() => {
        timer = null
        if (!mine()) return
        const detail = {
          code: 'capture-failed', cause: lossCode ?? 'face-context-lost',
          message: `the face model did not load again within ${capMs} ms of losing its GPU context, so the SDK stopped the capture`,
        }
        
        SDK_RAISED.add(detail)
        kodec.dispatchEvent(new CustomEvent('error', { detail }))
        if (!this.opts.returnKept) { try { kodec.stop() } catch {   } }
      }, capMs)
    })
  }

  
  
  private readonly keepWatch = new WeakMap<object, KeepWatch>()

  
  private askKeep(): boolean {
    try { return this.opts.keepAtStop?.() !== false } catch { return false }
  }

  private watchKeep(kodec: Kodec): void {
    const w: KeepWatch = { keep: null, delivered: false, collected: false }
    this.keepWatch.set(kodec, w)
    kodec.addEventListener('keep-result', (e: Event) => {
      const d = (e as CustomEvent<KeepResultLike | null>).detail
      w.keep = d ?? null
    })
    
    
    
    
    
    
    kodec.addEventListener('error', (e: Event) => {
      const d = (e as CustomEvent<{ code?: unknown } | null>).detail
      if (d?.code !== 'capture-failed') return
      queueMicrotask(() => {
        if (w.delivered) return
        w.collected = true
        const keepIt = this.askKeep()
        let back: unknown
        try { back = kodec.stop({ keepModels: keepIt }) } catch { return }
        this.deliverKept(kodec, back)
      })
    })
  }

  private deliverKept(kodec: Kodec, back: unknown): void {
    const w = this.keepWatch.get(kodec)
    const returnKept = this.opts.returnKept
    if (!w || !returnKept) return
    
    if (w.delivered) {
      if (back) { try { (back as KodecPreparedLike).release() } catch {   } }
      return
    }
    w.delivered = true
    
    
    
    try {
      returnKept({ handle: (back ?? null) as KodecPreparedLike | null, keep: w.keep, loan: this.opts.prepared ?? null })
    } catch {   }
  }

  private releaseLateStream(stream: MediaStream): void {
    stream.getTracks().forEach((t) => t.stop())
    if (this.stream === stream) this.stream = null
  }

  private makePreview(stream: MediaStream): HTMLVideoElement {
    const v = document.createElement('video')
    v.autoplay = true; v.muted = true; v.playsInline = true
    v.srcObject = stream
    return v
  }
}


const SDK_RAISED = new WeakSet<object>()
/** @internal */
export function isSdkRaisedCodecError(detail: unknown): boolean {
  return typeof detail === 'object' && detail !== null && SDK_RAISED.has(detail)
}


const KODEC_STALL_CHECK_MS = 1000



const RELOAD_FIRST_FRAME_CAP_MS = 10_000

const RELOAD_STALLS = new WeakSet<object>()
/** @internal */
export function isKodecReloadStall(detail: unknown): boolean {
  return typeof detail === 'object' && detail !== null && RELOAD_STALLS.has(detail)
}

interface KeepWatch { keep: KeepResultLike | null; delivered: boolean; collected: boolean }



function isFaceStepRejection(cause: unknown): boolean {
  return (cause as { stage?: unknown } | null)?.stage === 'face-model'
}



function stopQuietly(kodec: Kodec): void {
  let back: unknown = null
  try { back = kodec.stop({ keepModels: false }) } catch { return   }
  if (back) {
    try { (back as KodecPreparedLike).release() } catch {   }
  }
}


function guardCallbacks(cb: FrameSourceCallbacks, live: () => boolean): FrameSourceCallbacks {
  const out: FrameSourceCallbacks = { onFrame: (f, x) => { if (live()) cb.onFrame(f, x) } }
  if (cb.onLive) out.onLive = (s) => { if (live()) cb.onLive!(s) }
  if (cb.onSignals) out.onSignals = (s) => { if (live()) cb.onSignals!(s) }
  if (cb.onLandmarks) out.onLandmarks = (l) => { if (live()) cb.onLandmarks!(l) }
  if (cb.onTranscriptionCut) out.onTranscriptionCut = (c) => { if (live()) cb.onTranscriptionCut!(c) }
  if (cb.onCodecError) out.onCodecError = (d) => { if (live()) cb.onCodecError!(d) }
  if (cb.onCodecEvent) out.onCodecEvent = (n, d) => { if (live()) cb.onCodecEvent!(n, d) }
  return out
}



/** @internal */
export const WEBCAM_ENDED_AT_START =
  'the camera stopped sending video while the capture was starting: check that no other app is using it and try again'


/** @internal */
export const SOURCE_ENDED_AT_START = 'the capture source has already ended: pass a live stream or a video that is still playing'


function sourceHasEnded(source: CaptureSource, stream: MediaStream): boolean {
  if (source.type === 'video') return source.el.ended === true
  if (source.type !== 'stream' && source.type !== 'webcam') return false
  return stream.getVideoTracks?.()[0]?.readyState === 'ended'
}


function trackState(stream: MediaStream): 'live' | 'muted' | 'ended' | null {
  const track = stream.getVideoTracks?.()[0]
  if (!track) return null
  if (track.readyState === 'ended') return 'ended'
  return track.muted === true ? 'muted' : 'live'
}

/** @internal */
export function readVideoTrackState(source: FrameSource, input: CaptureSource): 'live' | 'muted' | 'ended' | null {
  if (input.type === 'stream') return trackState(input.stream)
  return source.videoTrackState?.() ?? null
}



/** @internal */
export function readVideoTrackSettings(source: unknown, input: CaptureSource): CaptureTrackInfo | null {
  try {
    if (input.type === 'video') return normalizeTrack({ width: input.el.videoWidth, height: input.el.videoHeight }, 'video')
    let stream: MediaStream | null | undefined
    if (input.type === 'stream') stream = input.stream
    else if (input.type === 'webcam') stream = (source as { mediaStream?: MediaStream | null } | null)?.mediaStream
    else return null
    const track = stream?.getVideoTracks?.()[0]
    if (!track) return null
    return normalizeTrack(track.getSettings(), input.type === 'stream' ? 'stream' : 'camera')
  } catch {
    return null
  }
}



function withoutStartRefusal(cb: FrameSourceCallbacks, inStartCall: () => boolean, deadWebcamWhileStarting: () => boolean): FrameSourceCallbacks {
  const onCodecError = cb.onCodecError
  if (!onCodecError) return cb
  return {
    ...cb,
    onCodecError: (d) => {
      const e = d as { code?: unknown; kind?: unknown } | null
      if (inStartCall() && e?.code === 'track-ended' && e.kind === 'video') return
      if (e?.code === 'capture-failed' && deadWebcamWhileStarting()) return
      onCodecError(d)
    },
  }
}


export { fitCanvasToVideo } from './videoCanvas'
