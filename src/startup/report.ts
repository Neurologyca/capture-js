/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { CaptureAbortedError } from '../engine2/errors'
import { SDK_VERSION } from '../version'
import { isCutByCaptureAbort } from './prepareOutcome'
import type { StartupTracker } from './tracker'
import type {
  DeviceCheck, PartialReason, PreparedBlock, PrepareLevel, StartupOutcome, StartupReport, StartupStage, StartupStageRecord,
} from './types'

const UA_VERSION = /(Version|CriOS|FxiOS|EdgiOS)\/[\d.]+/

export function uaVersionToken(ua: string | null): string | null {
  return ua === null ? null : (UA_VERSION.exec(ua)?.[0] ?? null)
}

export function startupOutcome(input: {
  settled: 'resolved' | 'rejected' | 'unfinished'
  error?: unknown
  speechRequested: boolean
  stages: StartupStageRecord[]
}): { outcome: StartupOutcome; partialReason: PartialReason | null } {
  if (input.settled === 'unfinished') return { outcome: 'unfinished', partialReason: null }
  if (input.settled === 'rejected') {
    return { outcome: input.error instanceof CaptureAbortedError ? 'aborted' : 'failed', partialReason: null }
  }
  const speech = input.stages.find((s) => s.stage === 'speech')
  if (input.speechRequested && speech) {
    if (speech.status === 'failed') {
      return { outcome: 'partial', partialReason: speech.reason === 'timeout' ? 'speech-timeout' : 'speech-error' }
    }
    if (speech.status === 'skipped' && speech.blocker !== null && speech.blocker !== 'not-requested') {
      return { outcome: 'partial', partialReason: 'speech-unavailable' }
    }
  }
  return { outcome: 'ready', partialReason: null }
}

function transcriptionOf(speechRequested: boolean, speech: StartupStageRecord | undefined): StartupReport['transcription'] {
  if (!speechRequested || !speech) return 'not-requested'
  if (speech.status === 'done') return 'ready'
  if (speech.status === 'failed') return 'failed'
  if (speech.status === 'skipped') return speech.blocker !== null && speech.blocker !== 'not-requested' ? 'unavailable' : 'not-requested'
  return 'pending'
}



const NOT_A_FAILURE: ReadonlySet<PartialReason> = new Set<PartialReason>(['speech-unavailable', 'speech-not-prepared', 'speech-gate-timeout'])

export function shouldSendReport(r: Pick<StartupReport, 'outcome' | 'partialReason' | 'cutBy'>, on: 'all' | 'failures'): boolean {
  if (on === 'all') return true
  if (r.outcome === 'ready') return false
  
  
  if (isCutByCaptureAbort(r)) return false
  return !(r.outcome === 'partial' && r.partialReason !== null && NOT_A_FAILURE.has(r.partialReason))
}








export function reportSchema(r: Omit<StartupReport, 'schema'>): 1 | 2 {
  if (r.kind === 'baseline' && r.prepared !== null) return 2
  if (r.prepared !== null && (r.prepared.origin !== undefined || r.prepared.prepareId === null)) return 2
  
  if (r.prepared !== null && r.prepared.faceReloaded !== undefined) return 2
  return r.kind === 'prepare' && r.kept === true ? 2 : 1
}

export function buildStartupReport(input: {
  tracker: StartupTracker
  kind: StartupReport['kind']
  mode: StartupReport['mode']
  level: PrepareLevel | null
  cutBy: 'capture' | null
  prepared: PreparedBlock | null
  
  kept?: boolean
  estimatedSpeechMs: number | null
  seq: number
  outcome: StartupOutcome
  partialReason: PartialReason | null
  startedAtWall: number
  totalMs: number
  kodecVersion: string | null
  speechRequested: boolean
  device: DeviceCheck[]
  capture: StartupReport['capture']
  learned: StartupReport['learned']
  transcriptionGate: StartupReport['transcriptionGate']
  userAgent: string | null
  includeUserAgent: boolean
  context: Record<string, string> | null
  
  only?: readonly StartupStage[]
  
  transcription?: StartupReport['transcription']
}): StartupReport {
  const only = input.only
  
  const stages = input.tracker.records().filter((s) => !only || only.includes(s.parent ?? (s.stage as StartupStage)))
  const ua = input.includeUserAgent ? input.userAgent : null
  const report: Omit<StartupReport, 'schema'> = {
    startupId: input.tracker.startupId,
    seq: input.seq,
    kind: input.kind,
    mode: input.mode,
    level: input.level,
    cutBy: input.cutBy,
    prepared: input.prepared ? { ...input.prepared, ...(input.prepared.origin ? { origin: { ...input.prepared.origin } } : {}) } : null,
    ...(input.kind === 'prepare' && input.kept === true ? { kept: true } : {}),
    sdkVersion: SDK_VERSION,
    kodecVersion: input.kodecVersion,
    at: new Date(input.startedAtWall).toISOString(),
    totalMs: input.totalMs,
    outcome: input.outcome,
    partialReason: input.partialReason,
    capture: input.capture,
    transcription: input.transcription ?? transcriptionOf(input.speechRequested, stages.find((s) => s.stage === 'speech')),
    estimatedSpeechMs: input.estimatedSpeechMs,
    stages,
    device: input.device,
    learned: input.learned,
    transcriptionGate: input.transcriptionGate,
    userAgent: ua,
    uaVersionToken: uaVersionToken(ua),
    context: input.context ? { ...input.context } : null,
  }
  return { schema: reportSchema(report), ...report }
}
