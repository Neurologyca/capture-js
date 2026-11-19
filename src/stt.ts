/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





































export const NO_STT_PROVIDER =
  'no speech-to-text provider is available for this capture source (the kodec-backed default only ' +
  'applies when the source exposes a live kodec instance); pass `makeStt` to supply your own provider'


export interface SttWord { timestamp: number; word: string }








export interface SttResult {
  language: string | null
  accuracy: number | null
  text: string
  list: SttWord[]
  
  
  
  
  
  
  
  
  
  
  
  startMs?: number
  endMs?: number
  
  spokenMs?: number
}





export interface SttProvider {
  start(audio?: MediaStream): Promise<void>
  result(): SttResult
  stop(): Promise<void>
  
  
  
  takeDelta?(): SttDelta | null
  
  
  
  pause?(): void
  resume?(): void
  
  
  
  flush?(): Promise<void>
  
  
  diagnostics?(): SttDiagnostics
  
  
  
  
  
  
  
  dispose?(): void
  
  
  
  /** True when `start()` bounds itself with the speech cap; the session then runs no timer of its own over it. */
  readonly ownsLoadClock?: boolean
}









export interface SttDiagnostics {
  
  
  
  cutBy: unknown
  
  emitted: number | null
  
  
  discardedRepetitionLoop: number | null
  
  
  
  lostOnClose: number | null
  
  
  
  
  
  
  
  
  discardedEmpty: number | null
  discardedLowConfidence: number | null
  discardedBySilero: number | null
  discardedAnnotationOnly: number | null
  
  
  
  
  
  confidenceMeasured: number | null
  confidenceUnmeasurable: number | null
  
  
  
  
  
  
  inferenceErrors: number | null
  
  
  
  
  
  
  
  retriedSplit: number | null
  recoveredMs: number | null
  
  
  
  
  
  vad: Record<string, number> | null
  
  
  modelLoad: {
    ms: number | null; importMs: number | null; sessionMs: number | null
    files: number; bytesLoaded: number | null; totalKnown: boolean | null
  } | null
  
  
  usesWorker: boolean | null
  workerFailedBecause: string | null
  workerBlockedByCsp: boolean | null
  
  confidenceFilter: 'active' | 'inoperative' | 'off' | null
  
  pending: number | null
}






export const NO_STT_DIAGNOSTICS: SttDiagnostics = {
  cutBy: null,
  emitted: null,
  discardedRepetitionLoop: null,
  lostOnClose: null,
  discardedEmpty: null,
  discardedLowConfidence: null,
  discardedBySilero: null,
  discardedAnnotationOnly: null,
  confidenceMeasured: null,
  confidenceUnmeasurable: null,
  inferenceErrors: null,
  retriedSplit: null,
  recoveredMs: null,
  vad: null,
  modelLoad: null,
  usesWorker: null,
  workerFailedBecause: null,
  workerBlockedByCsp: null,
  confidenceFilter: null,
  pending: null,
}









export interface SttDelta {
  
  
  
  
  
  
  
  
  
  
  startMs: number | null
  endMs: number | null
  
  
  
  spokenMs: number
  text: string
  
  
  
  
  
  
  
  
  
  
  
  
  
  items?: SttUtterance[]
}



export interface SttUtterance {
  text: string
  startMs: number | null
  endMs: number | null
  spokenMs: number
  
  
  
  
  
  
  
  
  
  
  
  utteranceSeq: number
  final: boolean
  lang?: string
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  avgLogprob?: number | null
  
  
  
  silero?: SttSileroMeasure | null
  closedBy?: 'silence' | 'max-length' | 'flush' | null
  latencyMs?: number | null
  
  
  
  
  
  
  
  
  
  retried?: boolean | null
}






export type SttSileroMeasure =
  | { windows: number; voiced?: number; ratio: number | null; mean: number | null;
      max: number | null; accepted: boolean }
  | { error: string }
































export interface TranscribeConfig {
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  language?: string | null
  model?: string                   
  
  
  
  
  
  
  
  
  
  
  
  
  dtype?: string
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  allowWasmWorker?: boolean
  
  
  
  
  
  
  
  
  
  
  
  device?: 'webgpu' | 'wasm' | null
  
  
  
  
  
  
  
  
  minAvgLogprob?: number | null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  vad?: Record<string, unknown>
  
  
  
  
  
  
  
  
  sileroVad?: false | true | 'measure' | { url?: string; threshold?: number; minRatio?: number }
  
  
  
  diarization?: boolean | { threshold?: number; maxSpeakers?: number }
  
  
  
  
  
  
  
  
  
  
  
  
  
  progress?: boolean
  
  
  
  
  
  
  
  
  
  
  
  
  
  transformers?: unknown
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  repetitionLoop?: boolean | { minTokens?: number; minCoverage?: number; maxN?: number }
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  selfHost?: {
    
    modelHost?: string
    
    transformersUrl?: string
    
    
    
    
    
    
    wasmPaths?: string | { wasm?: string; mjs?: string }
  }
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
}
