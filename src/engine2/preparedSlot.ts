/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */










import type { PartCut } from '../startup/prepareOutcome'
import type { PreparedOrigin, PrepareResult } from '../startup/types'

export interface KodecPreparedLike {
  readonly ready: Promise<void>
  readonly outcome: 'ready' | 'partial' | 'failed' | null
  readonly stages: Readonly<Record<string, unknown>>
  readonly transcription: unknown
  
  
  readonly parts?: { readonly face: KodecPartLike; readonly speech: KodecPartLike }
  release(): void
}



export interface KodecPartLike {
  readonly state: string
  readonly reason: string | null
  readonly origin: 'prepare' | 'stop' | null
}


export interface KeepResultLike {
  readonly kept: boolean
  readonly parts: { face: KodecPartLike; speech: KodecPartLike }
}




export interface KeptReturn {
  handle: KodecPreparedLike | null
  keep: KeepResultLike | null
  loan: PreparedLoan | null
}

export type PreparedPart = 'face' | 'speech'
export type PartState = 'not-requested' | 'loading' | 'loaded' | 'failed' | 'aborted' | 'consumed'
export type SlotState = 'none' | 'preparing' | 'ready' | 'lent'


export type ReleaseReason = 'release' | 'pagehide' | 'replaced' | 'abort' | 'unusable'

export interface UnusableDetail { part: PreparedPart; kodecReason: string }

export type CutCause = Exclude<PartCut, null>



export type ReceiveOutcome = 'swapped' | 'entered' | 'released' | 'closed' | 'none'


export type KeptAnswer = 'serve' | 'wait' | 'replace'

export interface HoldExtras {
  
  stallMs?: { vision: number | null; speech: number | null }
  
  
  onCut?: (part: PreparedPart, cause: CutCause, beforeSettle: boolean) => void
  
  muteStallWarnings?: (on: boolean) => void
}



export interface PreparedHold {
  readonly prepareId: string
  
  notePart(part: PreparedPart, state: 'loading' | 'loaded' | 'failed' | 'aborted'): void
  
  
  
  settle(outcome: PrepareResult['outcome'], o?: { ownAbort?: boolean }): void
  
  feedStage(detail: unknown): void
  
  cuts(): { face: PartCut; speech: PartCut }
  
  
  recheck(): void
  
  
  handle(): KodecPreparedLike
}

export interface PreparedLoan {
  
  readonly handle: KodecPreparedLike
  readonly prepareId: string
  
  readonly keep: boolean
  
  
  
  readonly keepsSpeech: boolean
  
  readonly faceDoneAtLend: boolean
  
  
  readonly faceLoadingAtLend: boolean
  
  readonly speechInHandle: boolean
  readonly stallMs: { vision: number | null; speech: number | null }
  
  
  readonly requested: { face: boolean; speech: boolean }
  
  
  
  readonly origin: { face: PreparedOrigin | null; speech: PreparedOrigin | null } | null
  
  
  
  readonly reportPrepareId: string | null
  
  muteStallWarnings(on: boolean): void
  onStage(listener: (detail: unknown) => void): () => void
  noteCut(part: PreparedPart, cause: CutCause): void
  
  
  
  
  spent(o?: { orphaned?: boolean }): void
  
  giveBack(facts: { faceConsumed: boolean }): void
  
  releaseRest(): void
  
  
  
  keepAtStop(): boolean
  
  
  
  closeSpent(o: { quiet: boolean }): void
  readonly settled: boolean
}

export interface PreparedSlotDeps {
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  
  keep?: boolean
  
  
  keepsSpeech?: () => boolean
  
  
  onReleased: (reason: ReleaseReason, hadSomething: boolean, dead?: readonly UnusableDetail[]) => void
  
  
  onUnusable?: (detail: UnusableDetail) => void
  onPageHide: () => void
}

const NO_STALL = Object.freeze({ vision: null, speech: null })

interface HoldRecord {
  handle: KodecPreparedLike
  prepareId: string
  parts: Record<PreparedPart, PartState>
  cut: { face: PartCut; speech: PartCut }
  preSettleCut: { face: PartCut; speech: PartCut }
  settled: boolean
  everLent: boolean
  
  
  kept: boolean
  
  
  fromLoan: boolean
  
  
  
  releaseOnReturn: ReleaseReason | null
  stallMs: { vision: number | null; speech: number | null }
  onCut?: HoldExtras['onCut']
  muteStallWarnings?: HoldExtras['muteStallWarnings']
  listeners: Set<(detail: unknown) => void>
  
  
  seenAlive: Record<PreparedPart, boolean>
  
  
  seenLoaded: Record<PreparedPart, boolean>
}


interface LoanCtl {
  rec: HoldRecord
  
  lent: KodecPreparedLike
  
  inert(): boolean
  
  close(): void
  
  snapshot(): boolean | null
  
  aliveAtLend: Record<PreparedPart, boolean>
  
  loadedAtLend: Record<PreparedPart, boolean>
}

const isAlive = (s: PartState): boolean => s === 'loading' || s === 'loaded'
const anyAlive = (p: Record<PreparedPart, PartState>): boolean => isAlive(p.face) || isAlive(p.speech)
const aliveOf = (p: Record<PreparedPart, PartState>): Record<PreparedPart, boolean> => ({ face: isAlive(p.face), speech: isAlive(p.speech) })
const loadedOf = (p: Record<PreparedPart, PartState>): Record<PreparedPart, boolean> => ({ face: p.face === 'loaded', speech: p.speech === 'loaded' })











const UNUSABLE_REASONS: ReadonlySet<string> = new Set(['frames-dropped', 'context-lost', 'engine-failing', 'settle-timeout', 'engine-died', 'load-failed'])


const unusable = (reason: string | null, wasLoaded: boolean): reason is string =>
  reason !== null && UNUSABLE_REASONS.has(reason) && (reason !== 'load-failed' || wasLoaded)



const FROM_KODEC: ReadonlyMap<string, PartState> = new Map<string, PartState>([
  ['none', 'not-requested'], ['loading', 'loading'], ['ready', 'loaded'], ['adopted', 'consumed'],
  ['released', 'aborted'], ['failed', 'failed'], ['skipped', 'failed'], ['cached', 'not-requested'],
])

function partFromKodec(p: unknown): PartState {
  const s = (p as { state?: unknown } | null | undefined)?.state
  return (typeof s === 'string' ? FROM_KODEC.get(s) : undefined) ?? 'failed'
}



function partsOf(h: KodecPreparedLike): Record<PreparedPart, PartState> | null {
  let p: unknown
  try { p = h.parts } catch { return null }
  if (p === null || typeof p !== 'object') return null
  const o = p as { face?: unknown; speech?: unknown }
  return { face: partFromKodec(o.face), speech: partFromKodec(o.speech) }
}


function reasonOf(parts: unknown, part: PreparedPart): string | null {
  try {
    const r = (parts as Record<string, { reason?: unknown } | undefined> | null | undefined)?.[part]?.reason
    return typeof r === 'string' ? r : null
  } catch { return null }
}

function handleParts(h: KodecPreparedLike): unknown {
  try { return h.parts } catch { return undefined }
}

function originOf(h: KodecPreparedLike, part: PreparedPart): unknown {
  try { return (h.parts as Record<string, { origin?: unknown }> | undefined)?.[part]?.origin } catch { return undefined }
}



function reportOrigin(o: unknown): PreparedOrigin | null {
  return o === 'prepare' ? 'prepare' : o === 'stop' ? 'previous-session' : null
}

export class PreparedSlot {
  private cur: HoldRecord | null = null
  private lentNow = false
  private listening = false
  
  
  private keptSeq = 0
  private readonly loans = new WeakMap<PreparedLoan, LoanCtl>()
  private readonly win: PreparedSlotDeps['win']
  private readonly onPageHideEvent = (): void => {
    
    try { this.deps.onPageHide() } finally { this.release('pagehide') }
  }

  constructor(private readonly deps: PreparedSlotDeps) {
    this.win = 'win' in deps ? deps.win : (typeof window !== 'undefined' ? window : undefined)
  }

  get state(): SlotState {
    if (this.cur === null) return 'none'
    if (this.lentNow) return 'lent'
    return this.cur.settled ? 'ready' : 'preparing'
  }

  
  get everLent(): boolean { return this.cur?.everLent ?? false }

  
  get kept(): boolean { return this.cur?.kept ?? false }

  get prepareId(): string | null { return this.cur?.prepareId ?? null }

  parts(): Record<PreparedPart, PartState> {
    if (!this.cur) return { face: 'not-requested', speech: 'not-requested' }
    this.refresh(this.cur)
    return { ...this.cur.parts }
  }

  hold(handle: KodecPreparedLike, prepareId: string, requested: { face: boolean; speech: boolean }, extras: HoldExtras = {}): PreparedHold {
    if (this.cur !== null) throw new Error(`PreparedSlot.hold: a handle is already held (${this.state})`)
    const rec: HoldRecord = {
      handle, prepareId,
      parts: { face: requested.face ? 'loading' : 'not-requested', speech: requested.speech ? 'loading' : 'not-requested' },
      cut: { face: null, speech: null },
      preSettleCut: { face: null, speech: null },
      settled: false,
      everLent: false,
      kept: false,
      fromLoan: true,
      releaseOnReturn: null,
      stallMs: extras.stallMs ? { ...extras.stallMs } : { ...NO_STALL },
      onCut: extras.onCut,
      muteStallWarnings: extras.muteStallWarnings,
      listeners: new Set(),
      seenAlive: { face: false, speech: false },
      seenLoaded: { face: false, speech: false },
    }
    this.cur = rec
    this.lentNow = false
    this.listen()
    return {
      prepareId,
      notePart: (part, state) => this.notePartOn(rec, part, state),
      settle: (outcome, o) => this.settleOn(rec, outcome, o?.ownAbort === true),
      feedStage: (detail) => {
        for (const fn of [...rec.listeners]) {
          try { fn(detail) } catch {   }
        }
      },
      cuts: () => ({ ...rec.preSettleCut }),
      recheck: () => {
        if (rec !== this.cur || this.lentNow || !rec.settled) return
        this.refresh(rec)
        if (!anyAlive(rec.parts)) this.dropSilently(rec)
      },
      handle: () => rec.handle,
    }
  }

  release(reason: ReleaseReason): void {
    const rec = this.cur
    if (rec === null) return
    if (this.lentNow) {
      
      if (this.deps.keep === true && rec.releaseOnReturn === null) rec.releaseOnReturn = reason
      return
    }
    this.refresh(rec)
    const hadSomething = anyAlive(rec.parts)
    this.forget()
    
    
    
    
    try { this.deps.onReleased(reason, hadSomething) } finally { rec.handle.release() }
  }

  lend(): PreparedLoan | null {
    const rec = this.cur
    if (rec === null || this.lentNow) return null
    if (this.checkUnusable(rec)) return null
    this.refresh(rec)
    this.lentNow = true
    rec.everLent = true
    return this.makeLoan(rec)
  }

  reusableFor(requested: { face: boolean; speech: boolean }): boolean {
    const rec = this.cur
    if (rec === null || rec.everLent || this.state !== 'ready') return false
    if (this.checkUnusable(rec)) return false
    this.refresh(rec)
    return (!requested.face || rec.parts.face === 'loaded') && (!requested.speech || rec.parts.speech === 'loaded')
  }

  
  
  
  
  keptAnswer(requested: { face: boolean; speech: boolean }, askable: { face: boolean; speech: boolean }): KeptAnswer | null {
    const rec = this.cur
    if (rec === null || !rec.kept || this.lentNow) return null
    if (this.checkUnusable(rec)) return null
    this.refresh(rec)
    let answer: KeptAnswer = 'serve'
    for (const part of ['face', 'speech'] as const) {
      if (!requested[part]) continue
      const s = rec.parts[part]
      if (s === 'loaded') continue
      if (s === 'loading') answer = 'wait'
      else if (askable[part]) return 'replace'
    }
    return answer
  }

  
  
  heldTranscription(): unknown {
    try { return this.cur?.handle.transcription ?? null } catch { return null }
  }

  
  
  onHeldStage(fn: (detail: unknown) => void): () => void {
    const rec = this.cur
    if (rec === null) return () => {}
    rec.listeners.add(fn)
    return () => { rec.listeners.delete(fn) }
  }

  
  
  whenSettled(): Promise<void> {
    const rec = this.cur
    if (rec === null) return Promise.resolve()
    return Promise.resolve(rec.handle.ready).then(() => {}, () => {})
  }

  
  
  receive(r: KeptReturn): ReceiveOutcome {
    const h = r.handle
    if (this.deps.keep !== true) {
      if (h) { try { h.release() } catch {   } }
      return h ? 'released' : 'none'
    }
    const ctl = r.loan ? this.loans.get(r.loan) : undefined
    const live = ctl !== undefined && !ctl.inert()
    if (live && ctl.rec === this.cur) {
      
      
      const lost = ctl.rec.releaseOnReturn === null ? this.lostAtStop(ctl, r) : []
      try {
        return this.receiveOwn(ctl.rec, ctl, r)
      } finally {
        for (const d of lost) this.warnUnusable(d)
      }
    }
    
    
    if (live && ctl.rec.releaseOnReturn !== null) {
      try { ctl.lent.release() } catch {   }
      ctl.close()
      if (!h) return 'closed'
    }
    return h ? this.enterOrRelease(h) : 'none'
  }

  
  private receiveOwn(rec: HoldRecord, ctl: LoanCtl, r: KeptReturn): ReceiveOutcome {
    const h = r.handle
    if (h) { this.swap(rec, ctl, h); return 'swapped' }
    const mark = rec.releaseOnReturn
    if (mark !== null) {
      
      
      
      const snap = ctl.snapshot()
      const had = snap === true || r.keep?.kept === true || (snap === null && this.liveAlive(rec))
      try { this.deps.onReleased(mark, had) } finally {
        try { ctl.lent.release() } catch {   }
        ctl.close()
        if (this.cur === rec) this.forget()
      }
      return 'closed'
    }
    const k = r.keep
    if (k && k.kept === false && k.parts?.face?.reason !== 'not-running' && k.parts?.speech?.reason !== 'not-running') {
      
      ctl.close()
      this.dropSilently(rec)
      return 'closed'
    }
    
    return 'none'
  }

  
  
  
  
  
  
  private lostAtStop(ctl: LoanCtl, r: KeptReturn): UnusableDetail[] {
    if (this.deps.keep !== true) return []
    const back = r.handle ? partsOf(r.handle) : null
    const out: UnusableDetail[] = []
    for (const part of ['face', 'speech'] as const) {
      if (!ctl.aliveAtLend[part] || (back !== null && isAlive(back[part]))) continue
      const said = reasonOf(r.keep?.parts, part)
      const reason = said !== null && said !== 'not-requested' ? said : reasonOf(handleParts(ctl.lent), part)
      
      const wasLoaded = ctl.loadedAtLend[part] || ctl.rec.seenLoaded[part] || ctl.rec.parts[part] === 'loaded'
      if (!unusable(reason, wasLoaded)) continue
      out.push({ part, kodecReason: reason })
    }
    return out
  }

  
  
  
  
  
  private checkUnusable(rec: HoldRecord): boolean {
    if (this.deps.keep !== true || !rec.kept || rec !== this.cur || this.lentNow || !rec.settled) return false
    const before = { ...rec.seenAlive }
    this.refresh(rec)
    const parts = handleParts(rec.handle)
    const dead: UnusableDetail[] = []
    for (const part of ['face', 'speech'] as const) {
      if (!before[part] || rec.parts[part] !== 'failed') continue
      const reason = reasonOf(parts, part)
      if (!unusable(reason, rec.seenLoaded[part])) continue
      rec.seenAlive[part] = false
      dead.push({ part, kodecReason: reason })
    }
    if (dead.length === 0) return false
    if (anyAlive(rec.parts)) {
      for (const d of dead) this.warnUnusable(d)
      return false
    }
    this.forget()
    try { this.deps.onReleased('unusable', true, dead) } finally { rec.handle.release() }
    return true
  }

  private warnUnusable(d: UnusableDetail): void {
    try { this.deps.onUnusable?.(d) } catch {   }
  }

  private notePartOn(rec: HoldRecord, part: PreparedPart, state: 'loading' | 'loaded' | 'failed' | 'aborted'): void {
    const now = rec.parts[part]
    if (now === 'not-requested' || now === 'consumed' || rec.cut[part] !== null) return
    rec.parts[part] = state
    if (state === 'loaded') rec.seenLoaded[part] = true
  }

  private settleOn(rec: HoldRecord, outcome: PrepareResult['outcome'], ownAbort: boolean): void {
    if (rec.settled) return
    rec.settled = true
    
    
    
    
    if (rec !== this.cur) return
    if (this.lentNow) {
      if (outcome === 'aborted' && ownAbort) this.release('abort')
      return
    }
    if (outcome === 'aborted') { this.release('abort'); return }
    this.refresh(rec)
    
    
    
    const keep = outcome === 'failed' && !rec.kept ? rec.parts.speech === 'loaded' : anyAlive(rec.parts)
    if (!keep) this.dropSilently(rec)
  }

  
  
  
  private swap(rec: HoldRecord, ctl: LoanCtl, h1: KodecPreparedLike): void {
    ctl.close()
    rec.handle = h1
    rec.kept = true
    rec.fromLoan = true
    const p = partsOf(h1)
    if (p) rec.parts = p
    rec.seenAlive = aliveOf(rec.parts)
    rec.seenLoaded = loadedOf(rec.parts)
    
    for (const part of ['face', 'speech'] as const) if (originOf(h1, part) === 'stop') rec.cut[part] = null
    this.lentNow = false
    try { ctl.lent.release() } catch {   }
    this.watchReady(rec, h1)
    this.backInSlot(rec, false)
  }

  
  private enterOrRelease(h: KodecPreparedLike): ReceiveOutcome {
    const cur = this.cur
    const parts = partsOf(h) ?? { face: 'not-requested' as PartState, speech: 'not-requested' as PartState }
    if (cur !== null) this.refresh(cur)
    
    const replaces = cur !== null && !cur.fromLoan && !this.lentNow && !isAlive(cur.parts.speech) && isAlive(parts.speech)
    if ((cur === null || replaces) && anyAlive(parts)) {
      if (cur !== null) this.dropSilently(cur)
      const rec: HoldRecord = {
        handle: h, prepareId: `kept-${++this.keptSeq}`, parts,
        cut: { face: null, speech: null }, preSettleCut: { face: null, speech: null },
        settled: true, everLent: false, kept: true, fromLoan: false, releaseOnReturn: null,
        stallMs: { ...NO_STALL }, listeners: new Set(), seenAlive: aliveOf(parts), seenLoaded: loadedOf(parts),
      }
      this.cur = rec
      this.lentNow = false
      this.listen()
      this.watchReady(rec, h)
      return 'entered'
    }
    
    try { h.release() } catch {   }
    return 'released'
  }

  
  private watchReady(rec: HoldRecord, h: KodecPreparedLike): void {
    const reread = (): void => {
      if (rec !== this.cur || rec.handle !== h || this.lentNow || !rec.settled) return
      if (this.checkUnusable(rec)) return
      this.refresh(rec)
      if (!anyAlive(rec.parts)) this.dropSilently(rec)
    }
    Promise.resolve(h.ready).then(reread, reread)
  }

  
  private refresh(rec: HoldRecord): void {
    if (this.deps.keep !== true) return
    const p = partsOf(rec.handle)
    if (!p) return
    rec.parts = p
    for (const part of ['face', 'speech'] as const) {
      if (isAlive(p[part])) rec.seenAlive[part] = true
      if (p[part] === 'loaded') rec.seenLoaded[part] = true
    }
  }

  private liveAlive(rec: HoldRecord): boolean {
    this.refresh(rec)
    return anyAlive(rec.parts)
  }

  private makeLoan(rec: HoldRecord): PreparedLoan {
    let settled = false
    let givenBack = false
    
    let restReleased = false
    const mine: Set<(detail: unknown) => void> = new Set()
    const keep = this.deps.keep === true
    
    const lent = rec.handle
    let snapshot: boolean | null = null
    let keepsSpeech = false
    if (keep) { try { keepsSpeech = this.deps.keepsSpeech?.() === true } catch { keepsSpeech = false } }
    
    const keptLend = keep && rec.kept
    const origin = keptLend
      ? { face: isAlive(rec.parts.face) ? reportOrigin(originOf(lent, 'face')) : null, speech: isAlive(rec.parts.speech) ? reportOrigin(originOf(lent, 'speech')) : null }
      : null
    
    let muted = false
    
    
    
    const detach = (): void => {
      if (muted) {
        muted = false
        try { rec.muteStallWarnings?.(false) } catch {   }
      }
      givenBack = true
      for (const fn of mine) rec.listeners.delete(fn)
      mine.clear()
    }
    const close = (): void => {
      settled = true
      if (!givenBack) detach()
    }
    const loan: PreparedLoan = {
      handle: lent,
      prepareId: rec.prepareId,
      keep,
      keepsSpeech,
      faceDoneAtLend: rec.parts.face === 'loaded',
      faceLoadingAtLend: rec.parts.face === 'loading',
      speechInHandle: isAlive(rec.parts.speech),
      stallMs: { ...rec.stallMs },
      
      requested: keptLend
        ? { face: isAlive(rec.parts.face), speech: isAlive(rec.parts.speech) }
        : { face: rec.parts.face !== 'not-requested', speech: rec.parts.speech !== 'not-requested' },
      origin,
      reportPrepareId: origin === null ? rec.prepareId : (origin.face === 'prepare' || origin.speech === 'prepare' ? rec.prepareId : null),
      muteStallWarnings: (on) => {
        
        if (givenBack) return
        muted = on
        try { rec.muteStallWarnings?.(on) } catch {   }
      },
      onStage: (listener) => {
        rec.listeners.add(listener)
        mine.add(listener)
        return () => { rec.listeners.delete(listener); mine.delete(listener) }
      },
      noteCut: (part, cause) => {
        
        const was = rec.parts[part]
        if (givenBack || was === 'not-requested' || was === 'consumed' || was === 'failed' || was === 'aborted') return
        const before = !rec.settled
        rec.cut[part] = cause
        if (before) rec.preSettleCut[part] = cause
        
        rec.parts[part] = cause === 'capture-timeout' ? 'failed' : 'aborted'
        rec.onCut?.(part, cause, before)
      },
      spent: (o) => {
        if (settled) return
        settled = true
        
        if (keep && o?.orphaned !== true) return
        if (this.cur === rec) this.forget()
      },
      giveBack: (facts) => {
        if (settled) return
        settled = true
        detach()
        if (this.cur !== rec) return
        if (keep) { rec.kept = true; rec.seenAlive = aliveOf(rec.parts) }
        if (facts.faceConsumed && rec.parts.face !== 'not-requested') rec.parts.face = 'consumed'
        if (restReleased) {
          for (const part of ['face', 'speech'] as const) if (isAlive(rec.parts[part])) rec.parts[part] = 'aborted'
        }
        
        this.backInSlot(rec, restReleased)
      },
      releaseRest: () => {
        if (givenBack) return
        restReleased = true
        
        lent.release()
      },
      keepAtStop: () => {
        
        const p = keep ? partsOf(lent) : null
        snapshot = p ? anyAlive(p) : anyAlive(rec.parts)
        return rec.releaseOnReturn === null
      },
      closeSpent: (o) => {
        if (givenBack) return
        const ours = this.cur === rec
        const mark = rec.releaseOnReturn
        const had = snapshot ?? (ours ? this.liveAlive(rec) : false)
        
        
        try {
          if (ours && mark !== null && had && !o.quiet) this.deps.onReleased(mark, true)
        } finally {
          try { lent.release() } catch {   }
          close()
          
          if (ours && this.cur === rec) this.forget()
        }
      },
      get settled() { return settled },
    }
    this.loans.set(loan, { rec, lent, inert: () => givenBack, close, snapshot: () => snapshot, aliveAtLend: aliveOf(rec.parts), loadedAtLend: loadedOf(rec.parts) })
    return loan
  }

  
  
  private backInSlot(rec: HoldRecord, restReleased: boolean): void {
    this.lentNow = false
    this.refresh(rec)
    const alive = anyAlive(rec.parts)
    if (alive && rec.releaseOnReturn !== null) { this.release(rec.releaseOnReturn); return }
    if (!alive) {
      if (restReleased) this.forget()
      else this.dropSilently(rec)
    }
  }

  
  private dropSilently(rec: HoldRecord): void {
    if (this.cur === rec) this.forget()
    rec.handle.release()
  }

  private forget(): void {
    this.cur = null
    this.lentNow = false
    this.unlisten()
  }

  private listen(): void {
    if (this.listening || !this.win) return
    this.win.addEventListener('pagehide', this.onPageHideEvent)
    this.listening = true
  }

  private unlisten(): void {
    if (!this.listening || !this.win) return
    this.win.removeEventListener('pagehide', this.onPageHideEvent)
    this.listening = false
  }
}
