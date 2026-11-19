/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
















import type { FrameSource } from '../frameSource'
import type { KodecSttTarget } from '../kodecStt'
import { preparedBlockOf, type PreparedPartFacts } from '../startup/preparedBlock'
import type { StartupRun } from '../startup/run'
import type { CutCause, PreparedLoan, PreparedPart } from './preparedSlot'
import type { ProtocolWarningEvent } from './types'

const SPEECH_STAGES: ReadonlySet<string> = new Set(['stt-library', 'stt-weights', 'stt-runtime', 'stt-session', 'vad'])

export type PreparedNoticeCode = 'prepared-stale' | 'prepared-already-adopted'

export interface SessionLoanDeps {
  loan: PreparedLoan
  run: StartupRun | null
  
  
  speechAdoptable: boolean
  
  
  faceOnly?: boolean
}

export class SessionLoan {
  private source: FrameSource | null = null
  private startPending = false
  private sttWaiting = false
  private torn = false
  
  
  private deferred = false
  
  private startSettled: Promise<void> = Promise.resolve()
  
  
  private faceAdoptedAtAbort = false
  private spentHere = false
  
  private orphaned = false
  private forwarding = true
  private visionStallSet = false
  
  private restReleased = false
  
  private sttStartOpen = false
  
  private speechReleaseDue = false
  
  
  private failedPath = false
  
  private faceReloaded = false
  private unsubscribe: (() => void) | null
  private readonly terminal: Record<PreparedPart, boolean> = { face: false, speech: false }
  private readonly facts: Record<PreparedPart, PreparedPartFacts> = {
    face: { adopted: false, stale: false, alreadyAdopted: false },
    speech: { adopted: false, stale: false, alreadyAdopted: false },
  }

  constructor(private readonly deps: SessionLoanDeps) {
    const { loan, run } = deps
    this.unsubscribe = loan.onStage((d) => this.onStage(d))
    
    loan.muteStallWarnings(true)
    if (run && loan.faceLoadingAtLend && loan.stallMs.vision !== null) {
      run.tracker.noteStallInForce('vision', loan.stallMs.vision)
      this.visionStallSet = true
    }
    this.noteBlock()
  }

  get loan(): PreparedLoan { return this.deps.loan }

  
  track(source: FrameSource, starting: Promise<void>): Promise<void> {
    this.source = source
    this.startPending = true
    const settle = (): void => {
      this.startPending = false
      this.restoreVisionStall()
      this.settleFromSource()
      
      if (this.torn) this.unsubscribe?.()
    }
    starting.then(settle, settle)
    this.startSettled = starting.then(() => {}, () => {})
    return starting
  }

  
  
  
  
  
  afterTeardown(capMs: number): Promise<void> {
    if (!this.deferred) return Promise.resolve()
    let timer: ReturnType<typeof setTimeout> | undefined
    const cap = new Promise<void>((r) => { timer = setTimeout(r, capMs) })
    return Promise.race([this.startSettled, cap]).finally(() => clearTimeout(timer))
  }

  
  
  noteAbort(): void {
    if (this.source?.faceAdoptedSoFar === true) this.faceAdoptedAtAbort = true
    this.noteBlock()
  }

  
  sttStarting(): void {
    if (!this.spentHere) return
    this.sttWaiting = true
    const ms = this.deps.loan.stallMs.speech
    if (this.deps.run && this.deps.loan.speechInHandle && ms !== null) this.deps.run.tracker.noteStallInForce('speech', ms)
  }

  
  
  sttStartIs(starting: Promise<void>): void {
    this.sttStartOpen = true
    const settled = (): void => {
      this.sttStartOpen = false
      if (!this.speechReleaseDue) return
      this.speechReleaseDue = false
      
      
      if (this.kodecAdoptedSpeech()) return
      this.releaseUnadoptedSpeech()
    }
    starting.then(settled, settled)
  }

  
  
  sttRefusedByPrecheck(): void {
    this.releaseUnadoptedSpeech()
  }

  
  sttSettled(): void {
    if (!this.sttWaiting) { this.stopForwarding(); return }
    this.sttWaiting = false
    this.facts.speech.adopted = this.kodecAdoptedSpeech()
    this.noteBlock()
    this.stopForwarding()
    
    
    
    if (!this.facts.speech.adopted) {
      if (this.sttStartOpen) this.speechReleaseDue = true
      else this.releaseUnadoptedSpeech()
    }
  }

  
  private kodecAdoptedSpeech(): boolean {
    const k = (this.source as { kodec?: KodecSttTarget | null } | null)?.kodec
    return k?.transcriptionStats?.modelLoad?.prepared === true
  }

  
  noSpeech(): void { this.stopForwarding() }

  
  
  noteFaceReloaded(): void {
    this.faceReloaded = true
    this.noteBlock()
  }

  
  notice(code: PreparedNoticeCode, part: PreparedPart): void {
    if (code === 'prepared-stale') this.facts[part].stale = true
    else this.facts[part].alreadyAdopted = true
    this.noteBlock()
  }

  
  
  
  teardown(): void {
    if (this.torn) return
    this.torn = true
    this.stopForwarding()
    const loan = this.deps.loan
    if (!loan.settled) {
      
      
      
      
      
      
      
      
      
      if (this.startPending && this.source?.ownsLoadClock === true && this.source.preparedFaceConsumed === true) {
        this.deferred = true
      } else this.settleFromSource()
    }
    if (this.spentHere && !this.orphaned) {
      
      
      
      
      
      if (loan.keep) {
        this.restReleased = true
        try { loan.closeSpent({ quiet: this.failedPath }) } catch {   }
      } else this.releaseRest()
    }
    if (!this.deferred) this.unsubscribe?.()
  }

  
  failed(): void {
    if (!this.torn) this.failedPath = true
    this.teardown()
  }

  private settleFromSource(): void {
    const loan = this.deps.loan
    if (loan.settled) return
    const s = this.source
    if (s?.kodecRunning === true) {
      
      
      
      loan.spent(this.torn ? { orphaned: true } : undefined)
      this.spentHere = true
      if (this.torn) this.orphaned = true
      
      
      if (this.torn) this.releaseRest()
      
      
      else if (!this.deps.speechAdoptable) this.releaseUnadoptedSpeech()
    } else if (s?.kodecStartFulfilled === true) {
      
      
      
      
      
      
      
      this.releaseRest()
      loan.giveBack({ faceConsumed: true })
    } else {
      loan.giveBack({ faceConsumed: s?.preparedFaceConsumed === true })
    }
    this.noteBlock()
  }

  private releaseRest(): void {
    if (this.restReleased) return
    this.restReleased = true
    try { this.deps.loan.releaseRest() } catch {   }
  }

  
  
  
  
  
  private releaseUnadoptedSpeech(): void {
    
    
    if (!this.spentHere || !this.deps.loan.speechInHandle) return
    
    
    if (this.deps.loan.keepsSpeech) return
    this.releaseRest()
  }

  private onStage(detail: unknown): void {
    if (detail === null || typeof detail !== 'object') return
    const d = detail as Record<string, unknown>
    const stage = d.stage
    const part: PreparedPart | null = stage === 'face-model' ? 'face' : typeof stage === 'string' && SPEECH_STAGES.has(stage) ? 'speech' : null
    if (part !== null && d.status === 'failed' && !this.terminal[part]) {
      this.terminal[part] = true
      const cause = this.cutCause(part, d)
      if (cause !== null) this.deps.loan.noteCut(part, cause)
    } else if (part === 'face' && d.status === 'done') {
      this.terminal.face = true
    }
    if (part === 'face' && (d.status === 'done' || d.status === 'failed')) this.restoreVisionStall()
    
    const speechStage = typeof stage === 'string' && SPEECH_STAGES.has(stage)
    if (this.forwarding && this.deps.run && !(this.deps.faceOnly === true && speechStage)) {
      try { this.deps.run.tracker.loadStage(detail) } catch {   }
    }
  }

  
  
  
  private cutCause(part: PreparedPart, d: Record<string, unknown>): CutCause | null {
    
    if (part === 'face' && !this.deps.loan.faceLoadingAtLend) return null
    if (d.cutBy === 'adopter') return d.adopterReason === 'timeout' ? 'capture-timeout' : 'capture-abort'
    if (d.cutBy === 'prepare' && this.restReleased && d.reason === 'aborted') return 'capture-abort'
    return null
  }

  private stopForwarding(): void {
    if (!this.forwarding) return
    this.forwarding = false
    this.restoreVisionStall()
    this.deps.loan.muteStallWarnings(false)
  }

  private restoreVisionStall(): void {
    if (!this.visionStallSet) return
    this.visionStallSet = false
    this.deps.run?.tracker.noteStallInForce('vision', null)
  }

  private noteBlock(): void {
    const run = this.deps.run
    if (!run) return
    const loan = this.deps.loan
    const block = preparedBlockOf({
      
      loan: { prepareId: loan.reportPrepareId, origin: loan.origin }, requested: loan.requested,
      
      face: { ...this.facts.face, adopted: this.source?.facePrepared === true || this.source?.faceAdoptionNoted === true || this.faceAdoptedAtAbort },
      speech: this.facts.speech,
      faceReloaded: this.faceReloaded,
    })
    if (block) { try { run.notePrepared(block) } catch {   } }
  }
}


export function preparedNoticeFields(detail: unknown): string[] | null {
  const f = (detail as { fields?: unknown } | null)?.fields
  return Array.isArray(f) ? f.filter((x): x is string => typeof x === 'string') : null
}






export function preparedFaceLostWarning(detail: unknown): ProtocolWarningEvent {
  const x = detail as { dropped?: unknown; cause?: unknown } | null
  if (x?.cause === 'context-lost') {
    return {
      code: 'prepare.face-lost', part: 'face', fields: null,
      message: 'the prepared face models lost their GPU context: they are being loaded again, once',
    }
  }
  const d = x?.dropped
  const n = typeof d === 'number' && Number.isFinite(d) ? ` ${d}` : ''
  return {
    code: 'prepare.face-lost', part: 'face', fields: null,
    message: `the prepared face models rejected their first${n} frames: they are being loaded again, once`,
  }
}






export function faceContextLostWarning(): ProtocolWarningEvent {
  return {
    code: 'face.context-lost', part: 'face', fields: null,
    message: 'face analysis lost its GPU context: it is being loaded again, once',
  }
}





export function isFaceReloadFailure(detail: unknown): boolean {
  const d = detail as { code?: unknown; cause?: unknown } | null
  return d?.code === 'capture-failed' && (d.cause === 'prepared-face-lost' || d.cause === 'face-context-lost')
}


export function preparedNoticeWarning(code: PreparedNoticeCode, part: PreparedPart, fields: string[] | null): ProtocolWarningEvent {
  if (code === 'prepared-stale') {
    return {
      code: 'prepare.stale', part, fields, reason: 'stale',
      message: `the prepared ${part === 'face' ? 'face models were' : 'speech model was'} loaded with different options`
        + `${fields && fields.length > 0 ? ` (${fields.join(', ')})` : ''}: released, and this capture loads what it needs`,
    }
  }
  return {
    code: 'prepare.stale', part, fields: null, reason: 'already-adopted',
    message: 'the prepared models were already taken by an earlier capture: this capture loads what it needs',
  }
}
