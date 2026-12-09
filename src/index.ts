/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */








export { KodecFrameSource } from './frameSource'          
export type { ModelSelection } from './frameSource'       


export type { KodecTuning } from './frameSource'



export type { ChannelSelection } from './types'



export type { FeatureMeta } from './types'
export type { CaptureSource, FrameSource, FrameSourceCallbacks, SourceOpts } from './frameSource'



export { FORWARDED_CODEC_EVENTS } from './frameSource'
export { urlTokenProvider } from './providers'
export { consumeSse } from './sseStream'
export { normalizeSource } from './sourceInput'


export { createGazeTracker, DEFAULT_CALIBRATION_POINTS, DEFAULT_RECALIBRATION_POINTS } from './gaze/gazeTracker'
export type {
  GazeTracker, GazeTrackerOptions, GazeFrame, GazeSample, GazePoint, StimulusElement,
  CalibrateOptions, CalibrationTarget, CalibrationReport, CalibrationWarning, CalibrationNotice, RecalibrateOptions, RecalibrationReport, RecalibrationPoint,
} from './gaze/gazeTracker'
export type { FrameGaze } from './types'




export type { RecordingManifest, ManifestStep, StimulusSample, ModeDecision } from './recording/manifest'
export type { RecordingResult, RecordingSessionHandle } from './recording/recordingSession'
export { validateManifest } from './recording/manifest'
export type { BackendFrame, EngineToken, TokenProvider, HciMeans, LiveSignal, LiveSignals, LiveLandmarks } from './types'
export type { SttProvider, SttResult, SttWord, SttDelta, TranscribeConfig } from './stt'



export type { SttDiagnostics, SttUtterance, SttSileroMeasure } from './stt'


export { makeKodecStt, KodecSttRefused } from './kodecStt'





export { STT_BLOCKERS, sttBlockerOf } from './kodecStt'
export type { SttBlocker } from './kodecStt'
export type { KodecSttHost, KodecSttTarget, KodecSttOptions } from './kodecStt'



export { readTranscriptionVeto, forgetTranscriptionVeto } from './deviceVeto'
export type { VideoVetoTarget } from './deviceVeto'


















export * as kodec from '@neurologyca/kodec'


export { createProtocolClient } from './engine2/protocolClient'





export { defineTenantConfig, resolveTaxonomy } from './engine2/tenantConfig'
export type { TenantConfig } from './engine2/tenantConfig'
export type { ProtocolClientConfig, ProtocolClientHandle } from './engine2/protocolClient'
export type { CaptureProtocolOpts, CaptureOutcome, ProtocolSessionHandle, ProtocolStepHandle, StepStartOpts, StepRunOpts } from './engine2/protocolSession'

export type { StepTiming, StepDurationsMode } from './engine2/stepTiming'
export type { SessionReport, TranscriptionCut, ReplayReport, InterpretationSource } from './sessionReport'



export type { FrameClockStats } from './frameClockMeter'
export type { SpeechSlice } from './speechAccumulator'



export type { TranscriptionSetup, CaptureQualitySummary, ModelDownload } from './codecFacts'


export { QUALITY_FLAGS } from './quality/flags'
export type { QualityFlag, QualityThresholds, QualityValues, FaceLumaReading } from './quality/flags'
export type { QualityFlagsEvent, QualitySummary, QualityFlagSummary, QualityStepSummary, StopOnConfig } from './quality/monitor'
export type { QualityFlagsConfig, QualityFlagsOption } from './quality/config'
export type { FrameExtras } from './quality/faceLuma'

export type { StepTranscription } from './stepTranscription'

export {
  ProtocolUsageError, PlanIncompleteError, StepSequenceError, StepDurationError, SessionDirtyError,
  FlowUnsupportedError, TaxonomyInvalidError, EmptyStepError, CaptureStartError, CaptureAbortedError, CaptureLostError, CaptureQualityError, UnknownOptionError, MediaUnknownError, SessionInvalidError, AnalysisFailedError,
  CadenceError, RecorderUnsupportedError, RecordingLostError, StorageFullError, CaptureIdInUseError, PrepareError,
  StreamInUseError,
} from './engine2/errors'
export type { PrepareErrorReason } from './engine2/errors'








export { CONFLICT_REASONS, CONFLICT_WARNINGS, ProtocolConflictError } from './engine2/conflict'





export { HttpError } from './engine2/transport'





export type { ConflictDetail, ConflictReason, ConflictRule, ConflictWarning } from './engine2/conflict'

export type { PositionHolder, CaptureStartStage, CaptureStartReason, CaptureStartSubStage } from './engine2/errors'
export type {
  
  
  
  
  
  ProtocolPlan, PlanStep, StepDelivery, StepMedia, StepPhase, ProtocolStatus, ProtocolStatusEvent, ProtocolErrorCode, ProtocolError,
  ProtocolResultEvent, ProtocolInterpretationEvent, ProtocolInterpretationDetailsEvent, InterpretationMode, ProtocolProgressEvent,
  ProtocolWarningEvent, TranscriptEvent,
  SessionAttempt, Baseline2Info, AnalyzeAnswer, Taxonomy2, Availability, PositionState, ProtocolState,
} from './engine2/types'
export type { BaselineState, BaselineStatusEvent, BaselineComputedEvent } from './engine2/protocolStream'

export type { OpenStreamOptions, ProtocolStreamHandle, StreamCloseReason } from './engine2/streamRegistry'









export type { BaselineCaptureOpts, BaselineCaptureResult, BaselineProgress } from './engine2/baselineCapture'



export { BaselineIncompleteError, BaselineRequestError } from './engine2/errors'

export type { CalibrateGazeOptions } from './engine2/gazeCalibration'
export { CalibrationRequestError, CalibrationInProgressError } from './engine2/errors'
export type { WatchQualityOptions, QualityValuesEvent, QualityWatch } from './engine2/qualityWatch'
export { QualityWatchRequestError, QualityWatchInProgressError } from './engine2/errors'





export { createRecordingClient } from './recording/recordingClient'
export type { RecordingClientConfig, RecordingClientHandle } from './recording/recordingClient'
export type { RecordingOptions } from './engine2/clientCore'


export { uploadRecording, abandonUpload } from './upload/uploadRecording'
export type { UploadRecordingOptions, UploadRecordingResult, AbandonUploadOptions } from './upload/uploadRecording'
export { UploadRecordingError } from './upload/errors'
export type { UploadRecordingErrorCode } from './upload/errors'
export { listPendingRecordings } from './recording/pendingRecordings'
export type { ListPendingRecordingsOptions } from './recording/pendingRecordings'

export { describeStep } from './describeStep'
export type { StepFacts } from './describeStep'



export * from './helpers'


export { STARTUP_MESSAGES } from './startup/messages'
export { STARTUP_MESSAGE_KEYS, STARTUP_STAGES, STARTUP_SUB_STAGES } from './startup/types'
export type {
  StartupStage, StartupSubStage, StartupStagePending, StartupStageStatus, StartupFailReason, StartupMessageKey, StartupLocale,
  StartupStageEvent,
} from './startup/types'

export type {
  StartupStageRecord, StartupOutcome, PartialReason, DeviceCheckId, DeviceCheck, StartupReport,
  StartupOptions, StartupReportOptions, StartupTimeoutGroup,
} from './startup/types'

export type {
  PrepareResult, PrepareCacheStatus, PrepareLevel, PreparedBlock, PreparedPartUse, PreparedOrigin, CacheState, PrepareOptions, RecordingPrepareOptions,
} from './startup/types'

export { prepareCapture, captureCacheStatus } from './engine2/prepareCapture'
export type { PrepareCaptureOptions, CaptureCacheStatusOptions } from './engine2/prepareCapture'
