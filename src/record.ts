/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


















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


export { validateManifest } from './recording/manifest'
export type { RecordingManifest, ManifestStep, ModeDecision, StimulusSample } from './recording/manifest'
export type { RecordingResult, RecordingSessionHandle } from './recording/recordingSession'


export type { CaptureProtocolOpts, CaptureOutcome, ProtocolSessionHandle, ProtocolStepHandle, StepStartOpts, StepRunOpts } from './engine2/protocolSession'

export type { StepTiming, StepDurationsMode } from './engine2/stepTiming'
export type { EngineToken, TokenProvider } from './types'
export type { TenantConfig } from './engine2/tenantConfig'
export { defineTenantConfig } from './engine2/tenantConfig'
export type {
  ProtocolPlan, PlanStep, StepDelivery, StepMedia, StepPhase, ProtocolError, ProtocolErrorCode, ProtocolWarningEvent,
  ProtocolState, Availability, PositionState, Baseline2Info, AnalyzeAnswer, Taxonomy2,
} from './engine2/types'




export type { HciMeans } from './types'
export type { CaptureSource } from './frameSource'


export type { QualityFlagsEvent, QualitySummary, QualityFlagSummary, QualityStepSummary } from './quality/monitor'
export type { QualityFlagsConfig, QualityFlagsOption } from './quality/config'
export { QUALITY_FLAGS } from './quality/flags'
export type { QualityFlag, QualityThresholds, QualityValues } from './quality/flags'
export type { TranscribeConfig } from './stt'
export type { SttBlocker } from './kodecStt'

export type {
  GazeTracker, GazeFrame, GazeSample, GazePoint, StimulusElement,
  CalibrateOptions, CalibrationTarget, CalibrationReport, CalibrationWarning, CalibrationNotice, RecalibrateOptions, RecalibrationReport, RecalibrationPoint,
} from './gaze/gazeTracker'
export type { FrameGaze } from './types'

export type { InterpretationMode } from './engine2/types'


export { urlTokenProvider } from './providers'


export {
  ProtocolUsageError, PlanIncompleteError, StepSequenceError, StepDurationError, SessionDirtyError, FlowUnsupportedError,
  TaxonomyInvalidError, UnknownOptionError, MediaUnknownError, CadenceError, AnalysisFailedError,
  RecorderUnsupportedError, RecordingLostError, StorageFullError, CaptureIdInUseError, CaptureAbortedError, CaptureStartError,
  PrepareError,
} from './engine2/errors'
export type { PrepareErrorReason } from './engine2/errors'
export { HttpError } from './engine2/transport'
export { CONFLICT_REASONS, CONFLICT_WARNINGS, ProtocolConflictError } from './engine2/conflict'
export type { ConflictDetail, ConflictReason, ConflictRule, ConflictWarning } from './engine2/conflict'

export type { PositionHolder, CaptureStartStage, CaptureStartReason, CaptureStartSubStage } from './engine2/errors'


export { describeDevice } from './device'
export type { CaptureDevice, CaptureTrackInfo, SessionDevice, NavigatorLike } from './device'


export { STARTUP_MESSAGES } from './startup/messages'
export { STARTUP_MESSAGE_KEYS, STARTUP_STAGES, STARTUP_SUB_STAGES } from './startup/types'
export type {
  StartupStage, StartupSubStage, StartupStagePending, StartupStageStatus, StartupFailReason, StartupMessageKey, StartupLocale,
  StartupStageEvent,
  StartupOptions, StartupReportOptions, StartupTimeoutGroup, StartupReport, StartupStageRecord, StartupOutcome, PartialReason,
  DeviceCheck, DeviceCheckId,
  PrepareResult, PrepareCacheStatus, PrepareLevel, PreparedBlock, PreparedPartUse, PreparedOrigin, CacheState, RecordingPrepareOptions,
} from './startup/types'
