/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */







import type { KodecTuning, ModelSelection } from './frameSource'
import type { TranscribeConfig } from './stt'




export const VISION_COMPARED_FIELDS = [
  'delegate', 'models', 'visionUrl', 'wasmUrl', 'faceModel', 'handModel', 'poseModel',
] as const




export const SPEECH_COMPARED_FIELDS = [
  'model', 'dtype', 'device', 'wasmPaths', 'transformersUrl', 'transformers', 'modelHost',
  'sileroVad', 'proxy', 'allowWasmWorker',
] as const





export function kodecVisionOptions(o: { models?: ModelSelection; kodec?: KodecTuning }): Record<string, unknown> {
  const k = o.kodec
  return {
    ...(o.models ? { models: o.models } : {}),
    ...(k?.delegate ? { delegate: k.delegate } : {}),
    ...(k?.visionUrl ? { visionUrl: k.visionUrl } : {}),
    ...(k?.wasmUrl ? { wasmUrl: k.wasmUrl } : {}),
    ...(k?.faceModel ? { faceModel: k.faceModel } : {}),
    ...(k?.handModel ? { handModel: k.handModel } : {}),
    ...(k?.poseModel ? { poseModel: k.poseModel } : {}),
  }
}



export function kodecSpeechOptions(cfg: TranscribeConfig, enable?: Record<string, unknown>): Record<string, unknown> {
  return {
    
    
    
    
    
    
    
    
    ...(cfg.language !== undefined ? { language: cfg.language } : {}),
    ...(cfg.model ? { model: cfg.model } : {}),
    
    
    ...(cfg.dtype !== undefined ? { dtype: cfg.dtype } : {}),
    
    
    ...(cfg.allowWasmWorker !== undefined ? { allowWasmWorker: cfg.allowWasmWorker } : {}),
    
    
    ...(cfg.device !== undefined ? { device: cfg.device } : {}),
    
    
    ...(cfg.minAvgLogprob !== undefined ? { minAvgLogprob: cfg.minAvgLogprob } : {}),
    ...(cfg.vad !== undefined ? { vad: cfg.vad } : {}),
    
    ...(cfg.sileroVad !== undefined ? { sileroVad: cfg.sileroVad } : {}),
    ...(cfg.diarization !== undefined ? { diarization: cfg.diarization } : {}),
    
    ...(cfg.progress !== undefined ? { progress: cfg.progress } : {}),
    
    ...(cfg.transformers !== undefined ? { transformers: cfg.transformers } : {}),
    
    
    
    
    
    ...(cfg.repetitionLoop !== undefined ? { repetitionLoop: cfg.repetitionLoop } : {}),
    
    
    
    
    
    ...(cfg.selfHost?.modelHost ? { modelHost: cfg.selfHost.modelHost } : {}),
    ...(cfg.selfHost?.transformersUrl ? { transformersUrl: cfg.selfHost.transformersUrl } : {}),
    ...(cfg.selfHost?.wasmPaths ? { wasmPaths: cfg.selfHost.wasmPaths } : {}),
    ...(enable ?? {}),
  }
}
