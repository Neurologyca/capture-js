/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





import type { Kodec } from '@neurologyca/kodec'
import type { BackendFrame, ChannelSelection, FrameGaze, LiveSignals } from './types'
import type { GazeTracker } from './gaze/gazeTracker'
import type { FrameSourceCallbacks } from './frameSource'
import { readFaceLuma } from './quality/faceLuma'













export const PACKET_MATCH_TOLERANCE_MS = 16






































export const FORWARDED_CODEC_EVENTS: readonly string[] = [
  'status',
  'response',
  'delegate',
  'audio-quality',
  'audio-processing-on',
  'insecure-transport',
  'model-progress',
  'transcript',
  'local-transcription-enabled',
  'transcript-discarded',
  'local-transcription-disabled',
  'transcription-latency',
  'transcription-cost',
  'frame-dropped',
  'capture-quality',
  
  
  'load-stage',
]



export interface KodecFrameSink {
  countAlignmentMiss(): void
  countFrameBeforeFirstPacket(): void
  noteSessionId(id: string): void
}
export interface KodecFrameWiringOpts {
  channels?: ChannelSelection
  
  hasAudioTrack: () => boolean
  mediaClock?: () => number | null
  gaze?: GazeTracker
}

export function wireKodecFrames(kodec: Kodec, cb: FrameSourceCallbacks, opts: KodecFrameWiringOpts, sink: KodecFrameSink): void {
  let lastPose: { pitch: number; yaw: number; roll: number } | null = null
  
  
  
  let lastPacket: LiveSignals | null = null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  kodec.addEventListener('packet', (e) => {
    const p = e.detail
    lastPose = p.face?.pose ?? null
    lastPacket = p
    if (typeof p.session === 'string') sink.noteSessionId(p.session)
    cb.onLive?.({ clientTsMs: Date.now(), headPose: lastPose })
    cb.onSignals?.(p)  
  })
  kodec.addEventListener('landmarks', (e) => {
    const lm = e.detail
    const packet = lastPacket
    if (!packet) {
      
      sink.countFrameBeforeFirstPacket()
    } else if (Math.abs(packet.t * 1000 - lm.clientTsMs) > PACKET_MATCH_TOLERANCE_MS) {
      
      
      sink.countAlignmentMiss()
    }
    const frame: BackendFrame = {
      clientTsMs: lm.clientTsMs, landmarks: lm.landmarks, blendshapes: lm.blendshapes, headPose: lastPose,
      
      
      
      featuresMeta: lm.meta,
      }
    if (opts.mediaClock) {
      let t: number | null = null
      try { t = opts.mediaClock() } catch { t = null }
      if (typeof t === 'number' && Number.isFinite(t) && t >= 0) frame.mediaTimeMs = Math.round(t)
    }
    
    if (opts.gaze) {
      let g: FrameGaze | null = null
      try { g = opts.gaze.forFrame(frame) } catch { g = null }
      if (g) frame.gaze = g
    }
    
    
    if (packet) {
      if (opts.channels?.pulse) frame.rppg = packet.rppg
      
      
      
      
      
      
      
      
      
      
      if (opts.channels?.audio && opts.hasAudioTrack()) frame.audio = packet.audio
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      if (opts.channels?.hands && packet.models?.hands) frame.hands = packet.hands
      if (opts.channels?.body && packet.models?.body) frame.body = packet.body
    }
    
    cb.onFrame(frame, { faceLuma: readFaceLuma(lm) })
    cb.onLandmarks?.(lm)  
  })
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  kodec.addEventListener('transcription-refused', () => {
    const cut = kodec.transcriptionCutBy
    if (cut && typeof cut === 'object' && (cut as { when?: unknown }).when === 'while-running') {
      cb.onTranscriptionCut?.(cut)
    }
  })

  
  
  kodec.addEventListener('error', (e) => {
    cb.onCodecError?.((e as CustomEvent).detail)
  })

  
  
  
  for (const name of FORWARDED_CODEC_EVENTS) {
    kodec.addEventListener(name, (e) => {
      cb.onCodecEvent?.(name, (e as CustomEvent).detail)
    })
  }
}
