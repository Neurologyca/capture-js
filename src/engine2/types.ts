/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { HciMeans } from '../types'
import type { SttUtterance } from '../stt'
import type { SttBlocker } from '../kodecStt'
import type { StartupFailReason, StartupMessageKey, StartupStage, StartupSubStage } from '../startup/types'
import type { ConflictDetail, ConflictReason } from './conflict'


















export interface StepMedia {
  
  pid: string
  
  kind: 'asset' | 'text' | 'mix' | string
  location: string | null
  
  body: Record<string, string> | null
}






export interface StepPhase {
  order: number
  phase: 'in' | 'out' | 'hold' | string
  seconds: number
  
  
  mediaPid: string | null
}

export type StepDelivery = { response_clock?: string; mode?: string } & Record<string, unknown>

export interface PlanStep {
  order: number
  type: string
  
  
  /** The step's public id in the Engine's script. `null` when the Engine does not send it. */
  pid?: string | null
  
  
  
  description: string | null
  category: string | null
  
  
  
  minTimeSeconds: number | null
  maxTimeSeconds: number | null
  
  targetConstellationHciId: string | null
  
  
  
  
  
  delivery: StepDelivery | null
  optional: boolean | null
  
  
  
  expectsSpeech: 'yes' | 'no' | 'any' | (string & {}) | null
  
  presentationSeconds: number | null
  
  rounds: number | null
  
  
  
  phases: StepPhase[]
  media: StepMedia[]
}
export interface ProtocolPlan {
  flowMode: 'fixed' | 'free'
  
  
  
  
  mechanicName: string
  steps: PlanStep[]
  
  
  position: number | null
  
  
  
  
  timeBetweenSessionsSeconds: number | null
}


export interface SessionAttempt {
  status: string
  createdAt: string
  
  
  
  
  
  
  
  
  
  
  
  
  captureId: string | null
}











export interface Baseline2Info {
  lastUpdatedAt: string | null
  /** `true` only for a baseline that has not expired and whose status is valid. */
  isValid: boolean
  expiryDays: number | null
}

export type ProtocolStatus =
  
  
  
  
  | 'authenticating' | 'streaming-open' | 'capturing' | 'transcribing'
  | 'step-started' | 'step-complete'
  | 'processing' | 'results-ready' | 'interpretation-ready'
  | 'complete' | 'timeout' | 'cancelled' | 'invalidated'


export interface ProtocolStatusEvent { status: ProtocolStatus; stepOrder?: number }

/** What `client.analyze(userProtocolId, protocolMechanicId)` resolves to. */
export interface AnalyzeAnswer {
  /** The interpretation's text; `null` when the answer carries none (never `''`). */
  interpretation: string | null
  /** Whether the Engine served the stored interpretation (`true`) or generated it now (`false`); `null` when it does not say. */
  fromCache: boolean | null
  /** The Engine's answer, whole. */
  raw: unknown
  /**
   * `true` when the Engine is still analysing this session (its `202 ANALYSIS_IN_PROGRESS`): `interpretation` is
   * `null` because it is not ready yet, not because there is none. Ask again after `retryAfterMs`, or wait for the
   * interpretation's announcement on the stream.
   */
  inProgress: boolean
  /** With `inProgress`, the wait the Engine asks for before asking again, in ms; `null` when it does not say. */
  retryAfterMs: number | null
}

export type ProtocolErrorCode =
  
  
  
  
  
  
  
  
  
  
  
  
  | 'E_HTTP'
  | 'E_RESULTS_TIMEOUT' | 'E_RESULTS_EMPTY' | 'E_INTERPRETATION_TIMEOUT'
  
  
  | 'E_RESULTS_FORBIDDEN'
  
  
  | 'E_ANALYSIS_IN_PROGRESS'
  | 'E_PROCESSING' | 'E_FRAMES_DISCARDED' | 'E_UPLOAD_FAILED' | 'E_STEP_LOST'
  
  
  | 'E_MEDIA_UNKNOWN' | 'E_STEP_SEQUENCE'
  
  
  
  
  
  | 'E_CAPTURE_LOST'
  
  
  
  | 'E_RECORDING_LOST'
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  | 'E_AXES_MISSING' | 'E_NARRATIVE_REJECTED' | 'E_TAXONOMY_REJECTED' | 'E_TENANT_UNKNOWN' | 'E_ANALYSIS_FAILED'
  
  
  
  
  | 'E_CONFLICT'



export interface ProtocolError {
  code: ProtocolErrorCode
  message: string
  recoverable: boolean
  stepOrder?: number
  
  
  reason?: ConflictReason | (string & {})
  
  
  
  conflict?: ConflictDetail
}


export interface ProtocolResultEvent {
  userProtocolId: string
  protocolMechanicId: string
  hcis: HciMeans                          
  hcisByStep: Record<string, HciMeans>    
  
  
  
  frameCount: number
  raw: unknown
}
export interface ProtocolInterpretationEvent {
  userProtocolId: string
  protocolMechanicId: string
  interpretation: string
  structured?: unknown
  metadata?: Record<string, unknown>
  
  
  fromCache?: boolean
  raw: unknown
}

export type InterpretationMode = 'engine' | 'stream'



export interface ProtocolProgressEvent {
  phase: 'triage' | 'emotional' | 'ps' | 'scientific' | 'synthesis' | 'done' | (string & {})
  route: 'analyze/stream'
}

















export interface ProtocolInterpretationDetailsEvent {
  userProtocolId: string
  protocolMechanicId: string
  structured?: unknown
  metadata?: Record<string, unknown>
  raw: unknown
}











export interface ProtocolWarningEvent {
  code: string
  /** @deprecated The Engine no longer computes it and stops sending `hci.warning`; warnings with criteria come as micro-interventions (`interruption.offered`). Still delivered while it arrives. */
  hci?: string
  message: string
  stepOrder?: number
  captureId?: string
  cut?: unknown
  blocker?: SttBlocker
  stage?: StartupStage
  subStage?: StartupSubStage
  reason?: StartupFailReason | 'release' | 'pagehide' | 'replaced' | 'abort' | 'unusable' | 'stale' | 'already-adopted'
  part?: 'face' | 'speech'
  fields?: string[] | null
  messageKey?: StartupMessageKey
  userMessage?: string
}



export type Availability =
  | { canCapture: true }
  | { canCapture: false; reason: 'cadence'; availableAt: Date }
  | { canCapture: false; reason: 'cadence-unknown' }
  | { canCapture: false; reason: 'dirty'; since: Date }
  | { canCapture: false; reason: 'complete' }



export interface PositionState {
  protocolMechanicId: string
  
  
  
  
  
  position: number | null
  
  
  mechanicName: string | null
  completed: boolean
}





export interface ProtocolState {
  
  
  
  
  next: { protocolMechanicId: string; mechanicName: string | null; position: number | null } | null
  availability: Availability
  positions: PositionState[]
  progress: { completed: number; total: number }
  baselineWarning: string | null
  asOf: Date | null
}








export interface TranscriptEvent {
  
  
  
  startMs: number | null
  endMs: number | null
  
  
  spokenMs: number
  text: string
  
  
  
  
  
  
  stepOrder: number
  
  
  
  
  items?: SttUtterance[]
}



export interface Taxonomy2 {
  contextId: string
  subcontextId?: string
  hciId?: string
  situationId?: string
}
