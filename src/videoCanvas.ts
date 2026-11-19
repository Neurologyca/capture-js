/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
















export interface VideoCanvasStream {
  readonly stream: MediaStream
   
  readonly ownTracks: readonly MediaStreamTrack[]
   
  stop(): void
}

export interface VideoCanvasOptions {
   
  holdLastFrame?: boolean
}

export function videoCanvasStream(video: HTMLVideoElement, fps?: number, opts: VideoCanvasOptions = {}): VideoCanvasStream {
  const hold = opts.holdLastFrame === true
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth || 640
  canvas.height = video.videoHeight || 480
  const ctx = canvas.getContext('2d')!
  let rafId = 0
  let stopped = false
  const draw = () => {
    if (stopped) return
    
    if ((!video.paused && !video.ended) || (hold && video.ended)) {
      fitCanvasToVideo(canvas, video)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    }
    rafId = requestAnimationFrame(draw)
  }
  draw()
  
  
  
  const stream = fps != null ? canvas.captureStream(fps) : canvas.captureStream()
  
  
  const own = [...stream.getTracks()]
  return {
    stream,
    ownTracks: own,
    stop() {
      stopped = true
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0 }
      for (const t of own) t.stop()
    },
  }
}





export function fitCanvasToVideo(canvas: { width: number; height: number }, video: { videoWidth: number; videoHeight: number }): void {
  if (video.videoWidth > 0 && video.videoHeight > 0 &&
      (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
  }
}
