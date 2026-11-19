/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */











import type { CaptureSource } from '../frameSource'
import { videoCanvasStream } from '../videoCanvas'
import { videoElementAudioTracks } from '../videoAudio'
import { CaptureStartError } from '../engine2/errors'

export interface OpenedVideo { stream: MediaStream; stop(): void }
export type OpenVideo = (el: HTMLVideoElement, signal: AbortSignal | undefined, maxFps?: number) => Promise<OpenedVideo>

export interface RecordingSource {
  stream: MediaStream
   
  stopTracks(): void
  

  endsWith?: MediaStreamTrack
  

  fpsCapped: boolean | null
}

/** @internal */
export type MakeStream = (tracks: MediaStreamTrack[]) => MediaStream




export const RECORDING_MAX_FPS = 30



const camera = (maxFps: number): MediaStreamConstraints => ({
  video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: maxFps, max: maxFps } },
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
})

export async function openRecordingSource(
  source: Exclude<CaptureSource, { type: 'frames' }>,
  gum: (c: MediaStreamConstraints) => Promise<MediaStream>,
  signal: AbortSignal | undefined,
  openVideo: OpenVideo = openVideoElement,
  makeStream: MakeStream = (tracks) => new MediaStream(tracks),
  maxFps: number = RECORDING_MAX_FPS,
): Promise<RecordingSource> {
  if (source.type === 'stream') return openCallerStream(source.stream, makeStream, maxFps)
  if (source.type === 'video') {
    const v = await openVideo(source.el, signal, maxFps)
    return { stream: v.stream, stopTracks: () => v.stop(), fpsCapped: null }
  }
  const stream = await gum(camera(maxFps))
  const tracks = stream.getTracks()
  return { stream, stopTracks: () => { for (const tr of tracks) tr.stop() }, fpsCapped: null }
}








async function openCallerStream(given: MediaStream, makeStream: MakeStream, maxFps: number): Promise<RecordingSource> {
  const original = given.getVideoTracks()[0]
  if (!original) return { stream: given, stopTracks: () => {}, fpsCapped: null }
  const clone = original.clone()
  let capped = true
  try { await clone.applyConstraints({ frameRate: { max: maxFps } }) } catch { capped = false }
  const fr = clone.getSettings?.().frameRate
  if (typeof fr === 'number' && fr > maxFps + 0.5) capped = false
  return {
    stream: makeStream([clone, ...given.getAudioTracks()]),
    stopTracks: () => clone.stop(),
    endsWith: original,
    fpsCapped: capped,
  }
}



export const VIDEO_METADATA_TIMEOUT_MS = 15_000

export async function openVideoElement(el: HTMLVideoElement, signal: AbortSignal | undefined,
  maxFps: number = RECORDING_MAX_FPS, timeoutMs: number = VIDEO_METADATA_TIMEOUT_MS): Promise<OpenedVideo> {
  if (signal?.aborted) throw signal.reason ?? new Error('aborted')
  if (el.readyState < 1  ) {
    await new Promise<void>((resolve, reject) => {
      const off = () => {
        clearTimeout(timer)
        el.removeEventListener('loadedmetadata', loaded); el.removeEventListener('error', failed)
        signal?.removeEventListener('abort', aborted)
      }
      const loaded = () => { off(); resolve() }
      
      const failed = () => { off(); reject(new CaptureStartError(`the <video> could not load its source (${el.error?.message || `MediaError ${el.error?.code ?? '?'}`}), so there is nothing to record`, { stage: 'source', reason: 'metadata' })) }
      const aborted = () => { off(); reject(signal?.reason ?? new Error('aborted')) }
      const timer = setTimeout(() => { off(); reject(new CaptureStartError(`the <video> did not load its metadata within ${timeoutMs} ms: give it a src (and no preload="none") before calling captureProtocol`, { stage: 'source', reason: 'metadata' })) }, timeoutMs)
      ;(timer as unknown as { unref?: () => void }).unref?.()
      el.addEventListener('loadedmetadata', loaded)
      el.addEventListener('error', failed)
      signal?.addEventListener('abort', aborted, { once: true })
    })
  }
  
  
  
  
  
  
  
  const canvas = videoCanvasStream(el, maxFps, { holdLastFrame: true })
  let audio: MediaStreamTrack[]
  try {
    audio = await videoElementAudioTracks(el)
  } catch (e) {
    canvas.stop()      
    throw e
  }
  for (const t of audio) canvas.stream.addTrack(t)
  return { stream: canvas.stream, stop: () => { canvas.stop(); for (const t of audio) t.stop() } }
}
