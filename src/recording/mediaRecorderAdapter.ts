/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { RecorderUnsupportedError, RecordingLostError } from '../engine2/errors'
import { startRecorderClock, type RecorderClock } from './recorderClock'











export const MIME_CASCADE: readonly string[] = [
  'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1',
]
const AUDIO_BPS = 128_000

export interface RecorderLike {
  state: string
  start(timeslice?: number): void
  stop(): void
  ondataavailable: ((e: { data: Blob }) => void) | null
  onstop: (() => void) | null
  onerror: ((e: unknown) => void) | null
}
export interface RecorderFactory {
  isTypeSupported(mime: string): boolean
  create(stream: MediaStream, opts: { mimeType: string; videoBitsPerSecond: number; audioBitsPerSecond: number }): RecorderLike
}
export interface RecordingHandle {
  readonly mimeType: string
  readonly clock: RecorderClock
  
  stop(): Promise<void>
  
  readonly lost: Promise<never>
}

const browserFactory: RecorderFactory = {
  isTypeSupported: (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
  create: (s, o) => new MediaRecorder(s, o) as unknown as RecorderLike,
}

export function pickMime(f: RecorderFactory = browserFactory): string {
  const mime = MIME_CASCADE.find((m) => f.isTypeSupported(m))
  if (!mime) {
    throw new RecorderUnsupportedError(`this browser cannot record H.264 in MP4 (tried: ${MIME_CASCADE.join(', ')}); the processor ` +
      'accepts MP4/H.264 only. Use the live mode, or another browser (Chrome, Edge, Safari).')
  }
  return mime
}





export const LATE_CHUNK_GRACE_MS = 1500

export function startRecording(stream: MediaStream, opts: {
  videoBitsPerSecond: number
  timesliceMs?: number
  
  
  lateChunkGraceMs?: number
  onChunk(index: number, blob: Blob): Promise<void>
  
  
  onLateChunkDropped?(bytes: number): void
  factory?: RecorderFactory
  now?: { perf(): number; wall(): number }
}): RecordingHandle {
  const factory = opts.factory ?? browserFactory
  const mimeType = pickMime(factory)
  
  
  let rec: RecorderLike
  try {
    rec = factory.create(stream, { mimeType, videoBitsPerSecond: opts.videoBitsPerSecond, audioBitsPerSecond: AUDIO_BPS })
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    const err = new RecorderUnsupportedError(`the browser refused to start a recorder for ${mimeType} (${why}). Use the live mode, or another browser.`)
    ;(err as { cause?: unknown }).cause = e
    throw err
  }
  let failLost!: (e: unknown) => void
  const lost = new Promise<never>((_, reject) => { failLost = reject })
  lost.catch(() => {})   
  let index = 0
  let pending: Promise<void> = Promise.resolve()
  
  
  let closed = false
  
  
  let lostErr: unknown = null
  rec.ondataavailable = (e) => {
    if (!e.data || e.data.size === 0) return
    if (closed) { opts.onLateChunkDropped?.(e.data.size); return }
    const i = index++
    pending = pending.then(() => (lostErr ? undefined : opts.onChunk(i, e.data))).catch((err) => { lostErr ??= err; failLost(err) })
  }
  rec.onerror = (e) => failLost(new RecordingLostError(`the recorder failed: ${String((e as { error?: unknown })?.error ?? e)}`))
  
  const clock = startRecorderClock(opts.now)
  rec.start(opts.timesliceMs ?? 1000)
  
  
  let stopping: Promise<void> | null = null
  return {
    mimeType, clock, lost,
    stop: () => (stopping ??= new Promise<void>((resolve, reject) => {
      let graceArmed = false
      rec.onstop = () => {
        if (graceArmed) return
        graceArmed = true
        
        
        
        
        const settle = () => {
          closed = true
          pending.then(() => (lostErr ? reject(lostErr) : resolve()), reject)
        }
        const grace = opts.lateChunkGraceMs ?? LATE_CHUNK_GRACE_MS
        if (grace > 0) setTimeout(settle, grace)
        else settle()
      }
      if (rec.state !== 'inactive') rec.stop()
      else rec.onstop()
    })),
  }
}
