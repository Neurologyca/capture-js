/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */








export { replayRecording, REPLAY_MAX_BUFFERED, REPLAY_STEP_DEADLINE_MS, REPLAY_OUTCOME_DEADLINE_MS } from './replay/replayRecording'
export type { ReplayConfig, ReplayInput, ReplayResult } from './replay/replayRecording'
export type { ReplayTranscript, ReplaySegment } from './replay/replayStt'
export type { ReplayKodecOptions } from './replay/replayFrameSource'



export { releaseOwnReservation } from './replay/releaseOwnReservation'
export type { ReleaseOwnReservationConfig, ReleaseOwnReservationTarget, ReleaseOwnReservationResult, OwnReleaseReason, OwnReleaseError } from './replay/releaseOwnReservation'


export { validateManifest } from './recording/manifest'
export type { RecordingManifest, ManifestStep, ModeDecision, StimulusSample } from './recording/manifest'


export type { SessionReport, TranscriptionCut, ReplayReport, InterpretationSource } from './sessionReport'

export type { QualitySummary, QualityFlagSummary, QualityStepSummary } from './quality/monitor'
export { QUALITY_FLAGS } from './quality/flags'
export type { QualityFlag } from './quality/flags'
export type { InterpretationMode } from './engine2/types'
export type { FrameClockStats } from './frameClockMeter'
export type { SpeechSlice } from './speechAccumulator'
export type { TranscriptionSetup, CaptureQualitySummary, ModelDownload } from './codecFacts'
export type { StepTranscription } from './stepTranscription'
export type { HciMeans, EngineToken, TokenProvider } from './types'
export type { ProtocolResultEvent, ProtocolError, ProtocolErrorCode, ProtocolWarningEvent, Taxonomy2 } from './engine2/types'
export { STT_BLOCKERS } from './kodecStt'
export type { SttBlocker } from './kodecStt'

export type { StartupStage, StartupSubStage, StartupFailReason, StartupMessageKey } from './startup/types'

export type {
  StartupStageStatus, StartupStagePending, StartupStageRecord, StartupOutcome, PartialReason, DeviceCheckId, DeviceCheck, StartupReport,
  PrepareLevel, PreparedBlock, PreparedPartUse, PreparedOrigin,
} from './startup/types'
export { urlTokenProvider } from './providers'
export type { CaptureDevice, CaptureTrackInfo, SessionDevice, NavigatorLike } from './device'


export {
  ProtocolUsageError, ReplayError, ManifestInvalidError, NoFacePrerollError, AlreadyProcessedError, OwnAttemptProcessingError,
  PositionBusyError,
  FramesOutOfOrderError, FrameRotatedError, FramesEndedEarlyError, KodecFailedError, ReplayAbortedError,
  CaptureDiscardedError, CaptureOutOfOrderError, UserBlockedError, UserGoneError, ReplayPipelineError,
  EmptyStepError, StepSequenceError, SessionInvalidError, SessionDirtyError, FlowUnsupportedError, UnknownOptionError,
  TaxonomyInvalidError, MediaUnknownError,
} from './engine2/errors'
export type { PositionHolder } from './engine2/errors'
export { HttpError } from './engine2/transport'
export { CONFLICT_REASONS, CONFLICT_WARNINGS, ProtocolConflictError } from './engine2/conflict'
export type { ConflictDetail, ConflictReason, ConflictRule, ConflictWarning } from './engine2/conflict'
