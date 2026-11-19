/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */







import { Kodec, type OfflineFrameResult } from '@neurologyca/kodec'
import { wireKodecFrames } from '../kodecFrames'
import { KodecFailedError, UnknownOptionError } from '../engine2/errors'
import type { CaptureSource, FrameSource, FrameSourceCallbacks } from '../frameSource'

export interface ReplayKodecOptions {
  
  
  delegate: 'GPU' | 'CPU'
  
  
  visionUrl?: string
  wasmUrl?: string
  faceModel?: string
}
export interface ReplayFrameSourceOpts {
  kodec: ReplayKodecOptions
  
  originEpochMs: number
  /** @internal */
  _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
}

export class ReplayFrameSource implements FrameSource {
  private instance: Kodec | null = null
  private sessionId: string | null = null
  
  
  private stopped = false
  
  private startFailed = false
  
  
  private cancelStart: (() => void) | null = null
  
  
  private readonly closed = new WeakSet<object>()
  
  alignmentMisses = 0
  framesBeforeFirstPacket = 0
  
  
  
  readonly started: Promise<void>
  private settleStarted!: { ok: () => void; fail: (e: unknown) => void }

  constructor(private cb: FrameSourceCallbacks, private opts: ReplayFrameSourceOpts) {
    this.started = new Promise<void>((ok, fail) => { this.settleStarted = { ok, fail } })
    
    this.started.catch(() => {})
  }

  get kodecSessionId(): string | null { return this.sessionId }

  async start(source: CaptureSource): Promise<void> {
    const fail = (e: unknown): never => { this.startFailed = true; this.settleStarted.fail(e); throw e }
    if (this.stopped) throw fail(new KodecFailedError('source stopped before it started'))
    if (source.type !== 'frames') throw fail(new UnknownOptionError(`ReplayFrameSource only starts { type: "frames" }, got "${source.type}"`))
    const k = this.opts.kodec
    if (k.delegate !== 'GPU' && k.delegate !== 'CPU') {
      throw fail(new UnknownOptionError(`replay: kodec.delegate must be "GPU" or "CPU" (got ${JSON.stringify(k.delegate)}); "auto" would lose bit-for-bit repeatability`))
    }
    let kodec: Kodec
    try {
      const Ctor = this.opts._KodecCtor ?? ((e: string, o: Record<string, unknown>) => new Kodec(e, o))
      kodec = Ctor('', {
        skipWs: true,
        delegate: k.delegate,
        ...(k.visionUrl ? { visionUrl: k.visionUrl } : {}),
        ...(k.wasmUrl ? { wasmUrl: k.wasmUrl } : {}),
        ...(k.faceModel ? { faceModel: k.faceModel } : {}),
      }) as Kodec
    } catch (e) {
      return fail(new KodecFailedError(`kodec could not be built: ${String(e)}`, e))
    }
    this.instance = kodec
    wireKodecFrames(kodec, this.cb, { hasAudioTrack: () => false }, {
      countAlignmentMiss: () => { this.alignmentMisses++ },
      countFrameBeforeFirstPacket: () => { this.framesBeforeFirstPacket++ },
      noteSessionId: (id) => { this.sessionId ??= id },
    })
    try {
      const starting = kodec.startOffline({ originEpochMs: this.opts.originEpochMs })
      await new Promise<void>((ok, ko) => {
        this.cancelStart = () => {
          ko(new Error('stopped while starting offline'))
          
          
          
          
          starting.then(() => { try { kodec.stop() } catch {   } }, () => {})
        }
        starting.then(ok, ko)
      })
    } catch (e) {
      
      
      try { kodec.stop() } catch {   }
      this.instance = null
      return fail(new KodecFailedError(`kodec could not start offline (delegate ${k.delegate}): ${String(e)}`, e))
    } finally {
      this.cancelStart = null
    }
    this.settleStarted.ok()
  }

  
  
  
  async feed(frame: VideoFrame, ptsMs: number): Promise<OfflineFrameResult | null> {
    try {
      const k = this.instance
      if (this.closed.has(frame)) throw new KodecFailedError(`the frame at ptsMs ${ptsMs} was already closed; not fed`)
      if (!k) {
        throw new KodecFailedError(this.stopped ? `source stopped: frame at ptsMs ${ptsMs} not fed`
          : this.startFailed ? `source not started: start() failed, frame at ptsMs ${ptsMs} not fed`
          : 'feed() before start()')
      }
      return await k.processFrame(frame, ptsMs)
    } catch (e) {
      throw e instanceof KodecFailedError ? e : new KodecFailedError(`kodec failed on the frame at ptsMs ${ptsMs}: ${String(e)}`, e)
    } finally {
      this.releaseFrame(frame)
    }
  }

  
  
  /** @internal */ releaseFrame(frame: VideoFrame): void {
    if (this.closed.has(frame)) return
    this.closed.add(frame)
    try { frame.close() } catch {   }
  }

  stop(): void {
    this.stopped = true
    this.cancelStart?.()
    try { this.instance?.stop() } catch {   }
    this.instance = null
  }
}
