/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



















type CapturingVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream
  mozCaptureStream?: () => MediaStream
}

/** @internal */
export interface VideoAudioDeps {
  makeAudioContext?: () => AudioContext
  resumeWaitMs?: number
}









const webAudioNodes = new WeakMap<HTMLMediaElement, { ctx: AudioContext; node: MediaElementAudioSourceNode; dst: MediaStreamAudioDestinationNode }>()


export const VIDEO_AUDIO_RESUME_WAIT_MS = 1_000

export async function videoElementAudioTracks(el: HTMLVideoElement, deps: VideoAudioDeps = {}): Promise<MediaStreamTrack[]> {
  const v = el as CapturingVideo
  const capture = v.captureStream ?? v.mozCaptureStream
  if (typeof capture === 'function') return capture.call(v).getAudioTracks()
  if (el.muted) return []
  let entry = webAudioNodes.get(el)
  if (!entry) {
    const ctx = deps.makeAudioContext?.() ?? new AudioContext()
    const node = ctx.createMediaElementSource(el)
    node.connect(ctx.destination)
    const dst = ctx.createMediaStreamDestination()
    node.connect(dst)
    entry = { ctx, node, dst }
    webAudioNodes.set(el, entry)
  }
  
  
  
  const ctx = entry.ctx
  const running = () => ctx.state === 'running'
  if (!running()) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      Promise.resolve(ctx.resume?.()).catch(() => {}),
      new Promise<void>((r) => { timer = setTimeout(r, deps.resumeWaitMs ?? VIDEO_AUDIO_RESUME_WAIT_MS) }),
    ])
    clearTimeout(timer)
    if (!running()) return []
  }
  return entry.dst.stream.getAudioTracks().map((t) => t.clone())
}






export const VIDEO_AUDIO_METADATA_WAIT_MS = 5_000

export function waitForVideoMetadata(el: HTMLVideoElement, timeoutMs: number = VIDEO_AUDIO_METADATA_WAIT_MS): Promise<boolean> {
  if (el.readyState >= 1  ) return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    const done = (ok: boolean) => { clearTimeout(timer); el.removeEventListener('loadedmetadata', loaded); el.removeEventListener('error', failed); resolve(ok) }
    const loaded = () => done(true)
    const failed = () => done(false)
    const timer = setTimeout(() => done(false), timeoutMs)
    ;(timer as unknown as { unref?: () => void }).unref?.()
    el.addEventListener('loadedmetadata', loaded)
    el.addEventListener('error', failed)
  })
}
