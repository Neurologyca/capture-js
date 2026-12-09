/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { PrepareResult, StartupMessageKey, StartupStage } from '../startup/types'
import type { ProtocolError, ProtocolErrorCode } from './types'
import type { QualityFlag } from '../quality/flags'


















export abstract class ProtocolUsageError extends Error {
  abstract readonly code: string
  
  declare readonly cause?: unknown
  constructor(message: string, options?: { cause?: unknown }) {
    super(message)
    if (options && 'cause' in options) Object.defineProperty(this, 'cause', { value: options.cause, writable: true, configurable: true, enumerable: false })
    this.name = new.target.name
    
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

export class PlanIncompleteError extends ProtocolUsageError { readonly code = 'E_PLAN_INCOMPLETE' }
export class StepSequenceError extends ProtocolUsageError { readonly code = 'E_STEP_SEQUENCE' }


export class StepDurationError extends ProtocolUsageError { readonly code = 'E_STEP_DURATION' }
export class SessionDirtyError extends ProtocolUsageError { readonly code = 'E_SESSION_DIRTY' }
export class FlowUnsupportedError extends ProtocolUsageError { readonly code = 'E_FLOW_UNSUPPORTED' }
export class TaxonomyInvalidError extends ProtocolUsageError { readonly code = 'E_TAXONOMY_INVALID' }
export class EmptyStepError extends ProtocolUsageError { readonly code = 'E_EMPTY_STEP' }











export class BaselineRequestError extends ProtocolUsageError { readonly code = 'E_BASELINE_REQUEST' }







export class BaselineIncompleteError extends ProtocolUsageError {
  readonly code = 'E_BASELINE_INCOMPLETE'
  /** The Engine's id for the baseline attempt; absent when no 202 carried it. */
  
  declare readonly baselineAttemptId?: string
  constructor(message: string, readonly missingOrders: number[] | null, baselineAttemptId?: string) {
    super(message)
    if (baselineAttemptId !== undefined) this.baselineAttemptId = baselineAttemptId
  }
}







export type CaptureStartStage = 'camera' | 'face-model' | 'first-frame' | 'source'
export type CaptureStartReason = 'timeout' | 'error' | 'integrity' | 'paused' | 'metadata'

export type CaptureStartSubStage = 'vision-runtime' | 'face-asset' | 'vision-create'
export class CaptureStartError extends ProtocolUsageError {
  readonly code = 'E_CAPTURE'
  readonly stage: CaptureStartStage
  readonly reason: CaptureStartReason
  readonly messageKey: StartupMessageKey | null
  /**
   * Where kodec's face-model load was when its own limit ended it: `'vision-runtime'`, `'face-asset'` or
   * `'vision-create'`. `null` when the cap ran out before kodec was called, or when the failure did not come from
   * kodec's load limit. After `'vision-runtime'` a retry in the same page may wait on the same abandoned import:
   * reload instead.
   */
  readonly subStage: CaptureStartSubStage | null
  userMessage: string | null = null
  constructor(message: string, detail: {
    stage: CaptureStartStage; reason: CaptureStartReason; cause?: unknown; subStage?: CaptureStartSubStage | null
    
    source?: 'webcam' | 'media'
    
    
    faceReloadFailed?: boolean
    
    
    anyFrame?: boolean
  }) {
    super(message, 'cause' in detail ? { cause: detail.cause } : undefined)
    this.stage = detail.stage
    this.reason = detail.reason
    this.subStage = detail.subStage ?? null
    this.messageKey =
      detail.stage === 'face-model' ? (detail.reason === 'timeout' ? 'face-model.timeout' : detail.reason === 'error' ? 'face-model.error' : detail.reason === 'integrity' ? 'face-model.integrity' : null)
      : detail.stage === 'first-frame' && detail.reason === 'timeout' && detail.anyFrame === true ? 'first-frame.no-frames'
      : detail.stage === 'first-frame' && detail.reason === 'timeout'
        ? (detail.source === 'media' ? 'first-frame.timeout-media' : 'first-frame.timeout')
      : detail.stage === 'first-frame' && detail.reason === 'error' && detail.faceReloadFailed === true ? 'first-frame.face-reload-failed'
      : detail.stage === 'camera' && detail.reason === 'timeout' ? 'camera.timeout'
      : null
  }
}


export class CaptureAbortedError extends ProtocolUsageError {
  readonly code = 'E_CAPTURE_ABORTED'
  readonly messageKey = 'capture.aborted' as const
  userMessage: string | null = null
  constructor(readonly stage: StartupStage, opts?: { cause?: unknown; midCapture?: boolean }) {
    super(opts?.midCapture === true ? `the capture was aborted during the capture (stage: ${stage})` : `the capture was aborted while starting (stage: ${stage})`, opts)
  }
}
/**
 * The camera was lost while the capture was running, or (in a quality watch) the face analysis stopped working.
 * `detectedBy` says which. Not an abort of yours: the capture ends and `classifyMediaError` gives `'camera-lost'`.
 */
export class CaptureLostError extends ProtocolUsageError {
  readonly code = 'E_CAPTURE_LOST'
  readonly detectedBy: 'track-ended' | 'track-state' | 'codec-failed'
  constructor(message: string, detail: { detectedBy: 'track-ended' | 'track-state' | 'codec-failed' }) {
    super(message)
    this.detectedBy = detail.detectedBy
  }
}
/**
 * The capture was cut because a quality flag stayed raised for `ms` milliseconds, as asked with `stopOn`. Not a camera
 * failure: `classifyMediaError` gives `null`.
 */
export class CaptureQualityError extends ProtocolUsageError {
  readonly code = 'E_CAPTURE_QUALITY'
  readonly flag: QualityFlag
  readonly ms: number
  constructor(message: string, detail: { flag: QualityFlag; ms: number }) {
    super(message)
    this.flag = detail.flag
    this.ms = detail.ms
  }
}
/** Why `prepare()` rejected with a `PrepareError`. */
export type PrepareErrorReason = 'failed' | 'aborted' | 'capture-in-progress'
/**
 * What `prepare()` rejects with: with `throwOnFailure: true` when the preparation ended `failed` or `aborted` (then
 * `result` is the whole `PrepareResult`), and always while a capture or a baseline of this client is in progress, from
 * the accepted call until its session ends (`'capture-in-progress'`, `result: null`). `messageKey` and `userMessage`
 * are the result's (`null` with `'capture-in-progress'`). Not a camera failure: `classifyMediaError` gives `null`.
 */
export class PrepareError extends ProtocolUsageError {
  readonly code = 'E_PREPARE'
  readonly reason: PrepareErrorReason
  readonly result: PrepareResult | null
  readonly messageKey: PrepareResult['messageKey']
  readonly userMessage: string | null
  constructor(message: string, detail:
    | { reason: 'failed' | 'aborted'; result: PrepareResult; cause?: unknown }
    | { reason: 'capture-in-progress'; result: null; cause?: unknown }) {
    super(message, 'cause' in detail ? { cause: detail.cause } : undefined)
    this.reason = detail.reason
    this.result = detail.result
    this.messageKey = detail.result?.messageKey ?? null
    this.userMessage = detail.result?.userMessage ?? null
  }
}




export class UnknownOptionError extends ProtocolUsageError { readonly code = 'E_UNKNOWN_OPTION' }




export class StreamInUseError extends ProtocolUsageError { readonly code = 'E_STREAM_IN_USE' }
/**
 * Thrown by `client.calibrateGaze()` before it opens the camera: its options are malformed, or a capture or a baseline of
 * this client is running.
 */
export class CalibrationRequestError extends ProtocolUsageError { readonly code = 'E_CALIBRATION_REQUEST' }
/**
 * Thrown before the camera opens by `client.calibrateGaze()`, `captureProtocol()` and `captureBaseline()` while this
 * client is calibrating, or while that gaze tracker is being calibrated.
 */
export class CalibrationInProgressError extends ProtocolUsageError { readonly code = 'E_CALIBRATION_IN_PROGRESS' }
/**
 * Thrown by `client.watchQuality()` before it opens the camera: its options are malformed, or a capture or a baseline of
 * this client is running.
 */
export class QualityWatchRequestError extends ProtocolUsageError { readonly code = 'E_QUALITY_WATCH_REQUEST' }
/**
 * Thrown before the camera opens by `client.watchQuality()`, `captureProtocol()`, `captureBaseline()` and
 * `calibrateGaze()` while this client is watching quality, and by `client.watchQuality()` while another watch runs.
 */
export class QualityWatchInProgressError extends ProtocolUsageError { readonly code = 'E_QUALITY_WATCH_IN_PROGRESS' }






export class MediaUnknownError extends ProtocolUsageError { readonly code = 'E_MEDIA_UNKNOWN' }





export class SessionInvalidError extends ProtocolUsageError { readonly code = 'E_SESSION_INVALID' }





export class RecorderUnsupportedError extends ProtocolUsageError { readonly code = 'E_RECORDER_UNSUPPORTED' }


export class RecordingLostError extends ProtocolUsageError { readonly code = 'E_RECORDING_LOST' }

export class StorageFullError extends ProtocolUsageError { readonly code = 'E_STORAGE_FULL' }



export class CaptureIdInUseError extends ProtocolUsageError { readonly code = 'E_CAPTURE_ID_IN_USE' }







export interface PositionHolder {
  captureId: string | null
  deferred: boolean | null
  finished: boolean | null
  receivingPackets: boolean | null
  capturedAt: number | null
  recordingEndedAt: number | null
}
export abstract class ReplayError extends ProtocolUsageError {}

export class ManifestInvalidError extends ReplayError {
  readonly code = 'E_MANIFEST_INVALID'
  constructor(message: string, readonly problems: string[]) { super(message) }
}


export class NoFacePrerollError extends ReplayError { readonly code = 'E_NO_FACE_PREROLL' }

export class AlreadyProcessedError extends ReplayError { readonly code = 'E_ALREADY_PROCESSED' }




export class OwnAttemptProcessingError extends ReplayError { readonly code = 'E_OWN_ATTEMPT_PROCESSING' }



export class PositionBusyError extends ReplayError {
  readonly code = 'E_POSITION_BUSY'
  constructor(message: string, readonly holder: PositionHolder | null = null) { super(message) }
}


export class FramesOutOfOrderError extends ReplayError { readonly code = 'E_FRAMES_OUT_OF_ORDER' }

export class FrameRotatedError extends ReplayError { readonly code = 'E_FRAME_ROTATED' }

export class FramesEndedEarlyError extends ReplayError { readonly code = 'E_FRAMES_ENDED_EARLY' }


export class KodecFailedError extends ReplayError {
  readonly code = 'E_KODEC'
  constructor(message: string, readonly detail: unknown = null) { super(message) }
}

export class ReplayAbortedError extends ReplayError { readonly code = 'E_ABORTED' }

export class CaptureDiscardedError extends ReplayError {
  readonly code = 'E_CAPTURE_DISCARDED'
  constructor(message: string, readonly captureId: string | null) { super(message) }
}

export class CaptureOutOfOrderError extends ReplayError {
  readonly code = 'E_CAPTURE_OUT_OF_ORDER'
  constructor(message: string, readonly capturedAt: number | null, readonly latestAnalysedAt: number | null) { super(message) }
}


export class UserBlockedError extends ReplayError { readonly code = 'E_USER_BLOCKED' }


export class UserGoneError extends ReplayError { readonly code = 'E_USER_GONE' }


export class ReplayPipelineError extends ReplayError {
  readonly code: ProtocolErrorCode
  constructor(readonly error: ProtocolError) {
    super(error.message)
    this.code = error.code
  }
}






export class AnalysisFailedError extends ProtocolUsageError {
  readonly code = 'E_ANALYSIS_FAILED'
  constructor(message: string, readonly raw: unknown) {
    super(message)
  }
}




export class CadenceError extends ProtocolUsageError {
  constructor(
    readonly code: 'E_CADENCE_BLOCKED' | 'E_CADENCE_UNKNOWN',
    message: string,
    readonly availableAt: Date | null,
  ) { super(message) }
}


export function protocolError(
  code: ProtocolErrorCode,
  message: string,
  opts: { recoverable?: boolean; stepOrder?: number } = {},
): ProtocolError {
  const e: ProtocolError = { code, message, recoverable: opts.recoverable ?? false }
  if (opts.stepOrder != null) e.stepOrder = opts.stepOrder
  return e
}
