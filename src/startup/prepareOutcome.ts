/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



import type { PartialReason, PrepareLevel, PrepareResult, StartupFailReason, StartupReport } from './types'

export type FaceVerdict = PrepareResult['face']
export type SpeechVerdict = PrepareResult['transcription']




export type PartCut = 'capture-timeout' | 'capture-abort' | null

type StageSnapshot = { status: string; reason?: string | null; blocker?: string | null }

export interface PartVerdicts {
  face: FaceVerdict
  faceReason: StartupFailReason | null
  transcription: SpeechVerdict
  
  
  speechReason: StartupFailReason | null
  speechSkip: 'unavailable' | 'not-prepared' | null
  
  
  vetoProvisional: boolean | null
  
  cut: { face: PartCut; speech: PartCut }
}

const SPEECH_STAGES = ['stt-library', 'stt-weights', 'stt-runtime', 'stt-session', 'vad'] as const

const CACHE_SPEECH_STAGES = ['stt-library', 'stt-weights', 'stt-runtime'] as const


const NOT_PREPARED_BLOCKERS = new Set(['unsupported', 'no-quota'])
const FAIL_REASONS = new Set<StartupFailReason>(['timeout', 'network', 'aborted', 'refused', 'unsupported', 'integrity', 'error'])

export interface PartVerdictsInput {
  level: PrepareLevel
  requested: { face: boolean; speech: boolean }
  
  speechAskedOfKodec: boolean
  stages: Readonly<Record<string, StageSnapshot>>
  transcription: { possible: boolean; pending: 'provisional-video-veto' | null; blocker: string | null } | null
  gateTimedOut: boolean
  
  aborted: boolean
  
  cut?: { face: PartCut; speech: PartCut }
  
  
  final: boolean
}



function failReason(r: string | null | undefined, aborted: boolean): StartupFailReason {
  if (r === 'aborted') return aborted ? 'aborted' : 'error'
  return r && FAIL_REASONS.has(r as StartupFailReason) ? (r as StartupFailReason) : 'error'
}

function faceVerdict(input: PartVerdictsInput, cut: PartCut): Pick<PartVerdicts, 'face' | 'faceReason'> {
  if (cut === 'capture-timeout') return { face: 'failed', faceReason: 'timeout' }
  if (cut === 'capture-abort') return { face: 'aborted', faceReason: null }
  const stage = input.stages['face-model']
  if (stage?.status === 'done') return { face: input.level === 'cache' ? 'cached' : 'ready', faceReason: null }
  if (stage?.status === 'failed') {
    const reason = failReason(stage.reason, input.aborted)
    return reason === 'aborted' ? { face: 'aborted', faceReason: null } : { face: 'failed', faceReason: reason }
  }
  
  
  return input.aborted ? { face: 'aborted', faceReason: null } : { face: 'failed', faceReason: 'error' }
}

function speechVerdict(input: PartVerdictsInput, cut: PartCut): Pick<PartVerdicts, 'transcription' | 'speechReason' | 'speechSkip'> {
  const none = { speechReason: null, speechSkip: null }
  if (!input.requested.speech) return { transcription: 'not-requested', ...none }
  if (!input.speechAskedOfKodec) return { transcription: 'not-prepared', speechReason: null, speechSkip: 'not-prepared' }
  
  if (input.gateTimedOut) return { transcription: 'not-prepared', speechReason: 'timeout', speechSkip: 'not-prepared' }
  if (cut === 'capture-timeout') return { transcription: 'failed', speechReason: 'timeout', speechSkip: null }
  if (cut === 'capture-abort') return { transcription: 'aborted', ...none }
  const present = SPEECH_STAGES.map((s) => input.stages[s]).filter((s): s is StageSnapshot => s !== undefined)
  const failed = present.find((s) => s.status === 'failed')
  if (failed) {
    const reason = failReason(failed.reason, input.aborted)
    return reason === 'aborted' ? { transcription: 'aborted', ...none } : { transcription: 'failed', speechReason: reason, speechSkip: null }
  }
  let skipped = present.filter((s) => s.status === 'skipped' && s.blocker !== 'not-requested')
  if (input.level === 'cache') {
    
    
    
    
    
    
    
    
    
    
    
    const notPrepared = (s: StageSnapshot | undefined): boolean => s?.status === 'skipped' && NOT_PREPARED_BLOCKERS.has(s.blocker ?? '')
    const weights = input.stages['stt-weights']
    
    
    
    if (notPrepared(weights) || (weights === undefined && notPrepared(input.stages['stt-library']))) {
      return { transcription: 'not-prepared', speechReason: null, speechSkip: 'not-prepared' }
    }
    skipped = skipped.filter((s) => !notPrepared(s))
  }
  
  
  const refused = input.transcription !== null && input.transcription.possible === false && input.transcription.pending === null
  if (skipped.length > 0 || refused) return { transcription: 'unavailable', speechReason: null, speechSkip: 'unavailable' }
  const expected = input.level === 'cache' ? CACHE_SPEECH_STAGES : SPEECH_STAGES
  const settled = expected.every((name) => {
    const s = input.stages[name]
    if (s === undefined) return false
    if (s.status === 'done' || (s.status === 'skipped' && s.blocker === 'not-requested')) return true
    
    
    return input.level === 'cache' && name !== 'stt-weights' && s.status === 'skipped' && NOT_PREPARED_BLOCKERS.has(s.blocker ?? '')
  })
  if (settled) {
    
    
    if (input.level === 'cache') return { transcription: 'cached', ...none }
    return { transcription: input.transcription?.pending === 'provisional-video-veto' ? 'pending' : 'ready', ...none }
  }
  
  
  
  if (input.aborted) return { transcription: 'aborted', ...none }
  if (!input.final) return { transcription: 'pending', ...none }
  return { transcription: 'failed', speechReason: 'error', speechSkip: null }
}



export function partVerdicts(input: PartVerdictsInput): PartVerdicts {
  const cut = {
    face: input.requested.face ? (input.cut?.face ?? null) : null,
    speech: input.requested.speech ? (input.cut?.speech ?? null) : null,
  }
  const face = input.requested.face ? faceVerdict(input, cut.face) : { face: 'not-requested' as const, faceReason: null }
  const vetoProvisional = input.requested.speech && input.transcription !== null
    ? input.transcription.pending === 'provisional-video-veto'
    : null
  return { ...face, ...speechVerdict(input, cut.speech), vetoProvisional, cut }
}



export function prepareOutcome(
  v: PartVerdicts, requested: { face: boolean; speech: boolean }, aborted: boolean,
): { outcome: PrepareResult['outcome']; partialReason: PartialReason | null; cutBy: 'capture' | null } {
  
  if (aborted) return { outcome: 'aborted', partialReason: null, cutBy: null }
  const cutBy = v.cut.face !== null || v.cut.speech !== null ? 'capture' as const : null
  const asked = [requested.face ? v.cut.face : undefined, requested.speech ? v.cut.speech : undefined].filter((c) => c !== undefined)
  if (asked.length > 0 && asked.every((c) => c === 'capture-abort')) return { outcome: 'aborted', partialReason: null, cutBy: 'capture' }
  if (requested.face && v.face === 'failed') return { outcome: 'failed', partialReason: null, cutBy }
  if (!requested.speech) return { outcome: 'ready', partialReason: null, cutBy }
  const faceStands = requested.face && (v.face === 'ready' || v.face === 'cached')
  switch (v.transcription) {
    case 'failed':
      return { outcome: faceStands ? 'partial' : 'failed', partialReason: v.speechReason === 'timeout' ? 'speech-timeout' : 'speech-error', cutBy }
    case 'unavailable':
      return { outcome: 'partial', partialReason: 'speech-unavailable', cutBy }
    case 'not-prepared':
      return { outcome: 'partial', partialReason: v.speechReason === 'timeout' ? 'speech-gate-timeout' : 'speech-not-prepared', cutBy }
    default:
      return { outcome: 'ready', partialReason: null, cutBy }
  }
}



export function isCutByCaptureAbort(r: { outcome: string; cutBy: 'capture' | null }): boolean {
  return r.outcome === 'aborted' && r.cutBy === 'capture'
}



export function reportTranscriptionOf(t: SpeechVerdict, final: boolean): StartupReport['transcription'] {
  if (t === 'aborted') return 'failed'
  if (t === 'pending') return final ? 'ready' : 'pending'
  return t
}
