/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




















import type { FrameClockStats } from './frameClockMeter'
import type { SttDiagnostics } from './stt'
import type { AccumulatedSpeech } from './speechAccumulator'
import type { StepTranscription } from './stepTranscription'
import type { CaptureQualitySummary, ModelDownload, SpeechDiscarded, TranscriptionSetup } from './codecFacts'
import type { InterpretationMode } from './engine2/types'
import type { StartupReport } from './startup/types'
import type { QualitySummary } from './quality/monitor'
import type { SessionDevice } from './device'





export type TranscriptionCut = unknown




export type InterpretationSource = 'sse' | 'analyze-cache' | 'analyze-generated' | 'analyze' | 'stream'

export interface SessionReport {
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  endedBy: 'stop' | 'abort' | 'error'
  
  
  
  
  
  
  
  
  
  
  
  
  
  cancel: { cancelled: boolean; reason: string | null } | null
  
  clock: FrameClockStats | null
  
  transcription: {
    cutBy: TranscriptionCut | null
    emitted: number | null
    discardedRepetitionLoop: number | null
    lostOnClose: number | null
    
    
    
    
    discardedEmpty: number | null
    discardedLowConfidence: number | null
    discardedBySilero: number | null
    discardedAnnotationOnly: number | null
    
    
    
    
    
    
    
    discardedAntiStuck: number | null
    
    
    discardedAntiStuckMs: number | null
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
    flushTimedOut: boolean | null
    flushMs: number | null
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    stepsTranscription: StepTranscription[]
  } | null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  speech: {
    unattributed: number
    undetailed: number
    windowPartial: boolean
    maxArrivalLagMs: number | null
    outOfOrder: number
    
    
    outsideSession: number | null
  } | null
  
  
  
  
  
  
  
  
  
  
  
  
  codecErrors: Record<string, number> | null
  
  
  
  
  
  
  
  
  transcriptionSetup: TranscriptionSetup | null
  
  
  
  
  
  
  
  captureQuality: CaptureQualitySummary | null
  
  
  
  modelDownload: ModelDownload | null
  alignmentMisses: number | null
  
  
  
  
  
  
  framesBeforeFirstPacket: number | null
  
  
  
  
  
  
  
  kodecSessionId: string | null
  
  
  
  
  
  
  
  
  correlationId: string
  
  
  captureId: string | null
  
  
  
  
  triggerAnalysis: boolean | null
  
  
  interpretationSource: InterpretationSource | null
  
  
  
  streamDropsDuringWait: number | null
  
  
  interpretationMode: InterpretationMode | null
  
  
  
  
  
  finalGapWaitMs: number | null
  
  
  
  
  
  
  hiddenMs: number | null
  
  
  qualityFlags: QualitySummary | null
  
  
  
  
  
  
  
  
  
  
  
  
  
  steps: { order: number; startedMs: number; endedMs: number; durationMs: number; mediaPid: string | null }[] | null
  /**
   * How the startup went, frozen when it resolved or was rejected: a `stop()` hours later does not change it.
   * `null` only without a startup to report (a replay).
   */
  startup: StartupReport | null
  
  
  /**
   * How the speech model load ended: `outcome`, the `stage` it ended in, the `reason` and the `ms` it took, as the
   * model loader reported it when the transcription start settled. `reason: 'timeout'` always comes with the `stt`
   * warning with `reason: 'timeout'` (not the other way round). `reason: 'needs-worker'` (with `stage: 'stt-session'`):
   * transcription was allowed only by `allowWasmWorker` and its Worker did not start, so it was not enabled — there is no
   * fallback to the main thread. `reason: 'integrity'` (with `stage: 'stt-weights'`): a speech model file did not match
   * its integrity hash, transcription was not enabled and nothing was loaded by another route; the `stt` warning carries
   * the same `reason`. `null` means the load was never attempted or not
   * reported, not that nothing went wrong: transcription off, a provider of your own, a cap that ran out during the
   * video wait or the device check (before the load), or an abort during the speech start.
   */
  transcriptionLoad: {
    outcome: 'done' | 'failed' | 'skipped' | null
    stage: 'face-model' | 'vision-runtime' | 'face-asset' | 'vision-create'
      | 'stt-library' | 'stt-weights' | 'stt-runtime' | 'stt-session' | 'vad' | null
    reason: 'timeout' | 'aborted' | 'network' | 'error' | 'needs-worker' | 'integrity' | null
    ms: number | null
  } | null
  /**
   * The device the capture ran on, inferred from the browser (`handheld`, `os`, `browser`), the source it was asked
   * for (`input`) and the video track as it was at the first frame (`track`). `track` is `null` when no frame arrived
   * or the track could not be read. In a replay it describes the device that recorded, from the manifest: `input` is
   * `null` when the manifest does not carry it, and `track.frameRate` is the recorded rate, capped by
   * `recording.maxFps`. Always an object with a camera, a stream or a video, also with a frame source of your own,
   * whose `track` is `null` when that source exposes no video track. Never sent to the Engine.
   */
  device: SessionDevice | null
  
  
  replay?: ReplayReport
}






export interface ReplayReport {
  steps: Array<{ order: number; fed: number; sent: number; kodecNull: number; poseless: number; startDeltaMs: number | null; endDeltaMs: number | null }>
  outsideSteps: { fed: number; kodecNull: number }
  
  
  transcription: {
    assignedByStep: Record<string, number>
    discardedOutsideSteps: number
    discardedUntranscribed: number
    discardedDegenerate: number
    discardedBlank: number
    clipped: number
    model: string
    language: string
  }
  
  cost: { kodecMsP50: number | null; kodecMsP95: number | null; totalMs: number }
  origin: { captureId: string; sdkVersion: string; delegate: 'GPU' | 'CPU'; ptsOffsetMs: number; clockSkewKnown: boolean }
}






function cloneQualitySummary(q: QualitySummary | null): QualitySummary | null {
  if (q == null) return null
  const byFlag = (b: QualitySummary['byFlag']): QualitySummary['byFlag'] => {
    const out = {} as QualitySummary['byFlag']
    for (const [k, v] of Object.entries(b) as [keyof QualitySummary['byFlag'], QualitySummary['byFlag'][keyof QualitySummary['byFlag']]][]) {
      out[k] = v == null ? null : { ...v }
    }
    return out
  }
  return {
    frames: q.frames,
    unevaluatedMs: q.unevaluatedMs,
    byFlag: byFlag(q.byFlag),
    steps: q.steps.map((s) => ({ ...s, byFlag: byFlag(s.byFlag) })),
  }
}

export function buildSessionReport(inputs: {
  endedBy: SessionReport['endedBy']
  clock: FrameClockStats
  
  
  sttAttached: boolean
  sttDiagnostics: SttDiagnostics | null
  flushTimedOut: boolean | null
  flushMs: number | null
  speech: AccumulatedSpeech | null
  
  
  
  stepsTranscription: StepTranscription[]
  codecErrors: Record<string, number> | null
  
  
  
  transcriptionSetup: TranscriptionSetup | null
  captureQuality: CaptureQualitySummary | null
  modelDownload: ModelDownload | null
  
  
  speechDiscarded: SpeechDiscarded | null
  alignmentMisses: number | null
  framesBeforeFirstPacket: number | null
  kodecSessionId: string | null
  correlationId: string
  captureId: string | null
  
  cancel: { cancelled: boolean; reason: string | null } | null
  
  triggerAnalysis: boolean | null
  
  interpretationSource?: InterpretationSource | null
  
  streamDropsDuringWait?: number | null
  
  interpretationMode?: InterpretationMode | null
  
  finalGapWaitMs: number | null
  
  hiddenMs: number | null
  
  qualityFlags: QualitySummary | null
  
  stepWindows: { step: number; startedMs: number; endedMs: number; mediaPid: string | null }[] | null
  
  startup: StartupReport | null
  
  transcriptionLoad: SessionReport['transcriptionLoad']
  
  device?: SessionDevice | null
}): SessionReport {
  const {
    endedBy, clock, sttAttached, sttDiagnostics, flushTimedOut, flushMs, speech, stepsTranscription, codecErrors,
    transcriptionSetup, captureQuality, modelDownload, speechDiscarded,
    alignmentMisses, framesBeforeFirstPacket, kodecSessionId, correlationId, captureId, cancel, triggerAnalysis,
    finalGapWaitMs, hiddenMs, stepWindows,
  } = inputs
  return {
    endedBy,
    cancel,
    clock: clock.n > 0 ? clock : null,
    transcription: sttAttached ? {
      cutBy: sttDiagnostics?.cutBy ?? null,
      emitted: sttDiagnostics?.emitted ?? null,
      discardedRepetitionLoop: sttDiagnostics?.discardedRepetitionLoop ?? null,
      lostOnClose: sttDiagnostics?.lostOnClose ?? null,
      
      
      
      
      
      discardedEmpty: sttDiagnostics?.discardedEmpty ?? null,
      discardedLowConfidence: sttDiagnostics?.discardedLowConfidence ?? null,
      discardedBySilero: sttDiagnostics?.discardedBySilero ?? null,
      discardedAnnotationOnly: sttDiagnostics?.discardedAnnotationOnly ?? null,
      
      
      discardedAntiStuck: speechDiscarded?.count ?? null,
      discardedAntiStuckMs: speechDiscarded?.audioMs ?? null,
      confidenceMeasured: sttDiagnostics?.confidenceMeasured ?? null,
      confidenceUnmeasurable: sttDiagnostics?.confidenceUnmeasurable ?? null,
      inferenceErrors: sttDiagnostics?.inferenceErrors ?? null,
      retriedSplit: sttDiagnostics?.retriedSplit ?? null,
      recoveredMs: sttDiagnostics?.recoveredMs ?? null,
      
      
      
      
      vad: sttDiagnostics?.vad ?? null,
      modelLoad: sttDiagnostics?.modelLoad ?? null,
      usesWorker: sttDiagnostics?.usesWorker ?? null,
      workerFailedBecause: sttDiagnostics?.workerFailedBecause ?? null,
      workerBlockedByCsp: sttDiagnostics?.workerBlockedByCsp ?? null,
      confidenceFilter: sttDiagnostics?.confidenceFilter ?? null,
      pending: sttDiagnostics?.pending ?? null,
      flushTimedOut,
      flushMs,
      stepsTranscription,
    } : null,
    codecErrors,
    transcriptionSetup,
    captureQuality,
    modelDownload,
    speech: speech ? {
      unattributed: speech.unattributed,
      undetailed: speech.undetailed,
      windowPartial: speech.windowPartial,
      maxArrivalLagMs: speech.maxArrivalLagMs,
      outOfOrder: speech.outOfOrder,
      outsideSession: speech.outsideSession,
    } : null,
    alignmentMisses,
    framesBeforeFirstPacket,
    kodecSessionId,
    correlationId,
    captureId,
    triggerAnalysis,
    interpretationSource: inputs.interpretationSource ?? null,
    streamDropsDuringWait: inputs.streamDropsDuringWait ?? null,
    interpretationMode: inputs.interpretationMode ?? null,
    finalGapWaitMs,
    hiddenMs,
    
    
    qualityFlags: cloneQualitySummary(inputs.qualityFlags),
    startup: inputs.startup,
    transcriptionLoad: inputs.transcriptionLoad ? { ...inputs.transcriptionLoad } : null,
    device: inputs.device ? { ...inputs.device, track: inputs.device.track ? { ...inputs.device.track } : null } : null,
    
    
    steps: stepWindows
      ? stepWindows.map((w) => ({
        order: w.step, startedMs: w.startedMs, endedMs: w.endedMs, durationMs: w.endedMs - w.startedMs, mediaPid: w.mediaPid,
      }))
      : null,
  }
}
