/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */











import { Kodec, canTranscribe as kodecCanTranscribe, VERSION as KODEC_VERSION } from '@neurologyca/kodec'
import type { KodecTuning, ModelSelection } from '../frameSource'
import { kodecSpeechOptions, kodecVisionOptions } from '../kodecLoadOptions'
import type { TranscribeConfig } from '../stt'
import {
  isCutByCaptureAbort, partVerdicts, prepareOutcome, reportTranscriptionOf, type PartVerdicts,
} from '../startup/prepareOutcome'
import { beginStartup, type StartupRun, type StartupSeams } from '../startup/run'
import type {
  CacheState, PrepareCacheStatus, PrepareOptions, PrepareResult, ResolvedStartup, StartupFailReason, StartupMessageKey,
  StartupReport, StartupStage, StartupStageEvent,
} from '../startup/types'
import { PrepareError } from './errors'
import { assertPrepareOptions, resolvePrepareCall, samePrepareCall, type ResolvedPrepareCall } from './prepareOptions'
import {
  PreparedSlot, type KodecPreparedLike, type PartState, type PreparedHold, type PreparedLoan, type PreparedSlotDeps,
  type KeptReturn, type ReleaseReason, type SlotState, type UnusableDetail,
} from './preparedSlot'
import { makeKodecProbe } from './startupKodecProbe'
import type { ProtocolWarningEvent } from './types'

/** @internal */
export interface PrepareSeams {
  kodecPrepare?: (o: Record<string, unknown>) => KodecPreparedLike
  kodecCacheStatus?: (o: Record<string, unknown>) => Promise<PrepareCacheStatus>
  
  canTranscribe?: (o: Record<string, unknown>) => Promise<unknown>
  
  speechPrefetchHeldBack?: () => unknown
  
  keepHeldBack?: () => unknown
  startup?: StartupSeams
  
  win?: PreparedSlotDeps['win']
}

export interface PreparerDeps {
  
  transcribe: TranscribeConfig | null
  speechProvider: 'kodec' | 'none' | 'custom'
  
  speechEnable?: Record<string, unknown>
  models?: ModelSelection
  kodec?: KodecTuning
  startup: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  now: () => number
  wallNow: () => number
  seams?: PrepareSeams
  
  keep?: boolean
}


export interface PreparationInFlight {
  readonly call: ResolvedPrepareCall
  readonly promise: Promise<PrepareResult>
  readonly prepareId: string
  
  readonly settled: boolean
  
  readonly outcome: PrepareResult['outcome'] | null
}

export interface Preparer {
  prepare(opts?: PrepareOptions): Promise<PrepareResult>
  
  release(): void
  
  cacheStatus(): Promise<PrepareCacheStatus>
  lend(): PreparedLoan | null
  
  
  
  lendForBaseline(): PreparedLoan | null
  
  slotState(): SlotState
  everLent(): boolean
  reusableFor(models: { face: boolean; speech: boolean }): boolean
  current(): PreparationInFlight | null
  
  muteStallWarnings(on: boolean): void
  
  
  captureBegan(): void
  captureEnded(): void
  
  capturesInFlight(): number
  
  
  openKeeper(): SessionKeeper | null
}




export interface SessionKeeper {
  
  
  keepAtStop(loan: PreparedLoan | null): boolean
  
  returnKept(r: KeptReturn): void
  close(): void
}

type StageSnapshot = { status: string; reason: string | null; blocker: string | null }
type KodecTranscription = {
  possible: boolean
  pending: 'provisional-video-veto' | null
  blocker: string | null
  effectiveExecutor: 'webgpu' | 'wasm' | null
  
  artifactItWouldUse: 'webgpu' | 'plain' | 'explicit' | null
}

type Executor = 'webgpu' | 'wasm' | null

interface CacheRead {
  
  current(): PrepareCacheStatus | null
  
  needsExecutor: boolean
  firstLanded: Promise<void>
  
  
  
  settled: Promise<void>
}


const MAX_TIMEOUT_MS = 2_147_483_647
const PREPARE_STAGES: readonly StartupStage[] = ['device', 'face-model', 'speech']
const DIAGNOSIS_STAGES: readonly StartupStage[] = ['device']
const SPEECH_STAGES: ReadonlySet<string> = new Set(['stt-library', 'stt-weights', 'stt-runtime', 'stt-session', 'vad'])
const FAIL_REASONS: ReadonlySet<string> = new Set(['timeout', 'network', 'error'])
const CACHE_STATES: ReadonlySet<string> = new Set(['cached', 'not-cached', 'unknown'])
const ARTIFACTS: ReadonlySet<string> = new Set(['webgpu', 'plain', 'explicit'])
const CACHE_KEYS = ['speechWeights', 'sttRuntime', 'faceModel', 'sttLibrary', 'visionRuntime'] as const
const allUnknown = (): PrepareCacheStatus =>
  ({ speechWeights: 'unknown', sttRuntime: 'unknown', faceModel: 'unknown', sttLibrary: 'unknown', visionRuntime: 'unknown' })


function limitsOf(g: { totalMs: number | null; stallMs: number | null }): { timeoutMs?: number; stallMs?: number } {
  return {
    ...(g.totalMs !== null ? { timeoutMs: Math.min(g.totalMs, MAX_TIMEOUT_MS) } : {}),
    ...(g.stallMs !== null ? { stallMs: Math.min(g.stallMs, MAX_TIMEOUT_MS) } : {}),
  }
}


function cacheStatusOptions(t: TranscribeConfig | null): Record<string, unknown> {
  if (!t) return {}
  return {
    ...(t.model ? { model: t.model } : {}),
    ...(t.dtype !== undefined ? { dtype: t.dtype } : {}),
    ...(t.device !== undefined ? { device: t.device } : {}),
    ...(t.selfHost?.modelHost ? { modelHost: t.selfHost.modelHost } : {}),
    ...(t.selfHost?.transformersUrl ? { transformersUrl: t.selfHost.transformersUrl } : {}),
    ...(t.transformers !== undefined ? { transformers: t.transformers } : {}),
    ...(t.selfHost?.wasmPaths ? { wasmPaths: t.selfHost.wasmPaths } : {}),
  }
}

























async function executorForCache(
  t: TranscribeConfig | null, models: ModelSelection | undefined, ask: (o: Record<string, unknown>) => Promise<unknown>,
): Promise<'webgpu' | 'wasm' | null> {
  if (!t || t.device !== undefined) return null
  try {
    const r = await ask({
      ...(models ? { models } : {}),
      ...(t.model ? { model: t.model } : {}),
      ...(t.dtype !== undefined ? { dtype: t.dtype } : {}),
      ...(t.allowWasmWorker !== undefined ? { allowWasmWorker: t.allowWasmWorker } : {}),
      ...(t.selfHost?.wasmPaths ? { wasmPaths: t.selfHost.wasmPaths } : {}),
    })
    const o = r !== null && typeof r === 'object' ? r as Record<string, unknown> : null
    const e = o?.effectiveExecutor ?? o?.executorAfterVeto
    return e === 'webgpu' || e === 'wasm' ? e : null
  } catch {
    return null
  }
}


function normalizeCache(c: unknown): PrepareCacheStatus {
  const out = allUnknown()
  if (c === null || typeof c !== 'object') return out
  for (const k of CACHE_KEYS) {
    const v = (c as Record<string, unknown>)[k]
    if (typeof v === 'string' && CACHE_STATES.has(v)) out[k] = v as CacheState
  }
  return out
}

function readTranscription(t: unknown): KodecTranscription | null {
  if (t === null || typeof t !== 'object') return null
  const o = t as Record<string, unknown>
  if (typeof o.possible !== 'boolean') return null
  return {
    possible: o.possible,
    pending: o.pending === 'provisional-video-veto' ? 'provisional-video-veto' : null,
    blocker: typeof o.blocker === 'string' ? o.blocker : null,
    effectiveExecutor: o.effectiveExecutor === 'webgpu' || o.effectiveExecutor === 'wasm' ? o.effectiveExecutor : null,
    artifactItWouldUse: typeof o.artifactItWouldUse === 'string' && ARTIFACTS.has(o.artifactItWouldUse)
      ? o.artifactItWouldUse as 'webgpu' | 'plain' | 'explicit' : null,
  }
}

const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)


const faceFailReason = (r: string | null): StartupFailReason => (r !== null && FAIL_REASONS.has(r) ? r as StartupFailReason : 'error')

const faceState = (f: PartVerdicts['face']): PartState | null =>
  f === 'ready' || f === 'cached' ? 'loaded' : f === 'failed' ? 'failed' : f === 'aborted' ? 'aborted' : null


function speechState(t: PartVerdicts['transcription'], gateTimer: boolean): PartState | null {
  if (gateTimer) return 'loading'
  if (t === 'ready' || t === 'pending' || t === 'cached') return 'loaded'
  if (t === 'aborted') return 'aborted'
  if (t === 'not-requested') return null
  return 'failed'
}



function messageKeyOf(o: ReturnType<typeof prepareOutcome>, v: PartVerdicts, faceAsked: boolean): StartupMessageKey | null {
  switch (o.outcome) {
    case 'ready': return 'startup.ready'
    case 'aborted': return isCutByCaptureAbort(o) ? null : 'prepare.aborted'
    case 'failed':
      if (faceAsked && v.face === 'failed') return v.faceReason === 'timeout' ? 'face-model.timeout' : v.faceReason === 'integrity' ? 'face-model.integrity' : 'face-model.error'
      return v.speechReason === 'timeout' ? 'prepare.speech-timeout' : 'prepare.speech-error'
    case 'partial':
      return o.partialReason === 'speech-timeout' ? 'prepare.speech-timeout'
        : o.partialReason === 'speech-error' ? 'prepare.speech-error'
          : o.partialReason === 'speech-unavailable' ? 'speech.unavailable' : null
  }
}

interface Flight extends PreparationInFlight {
  run: StartupRun
  
  released(reason: ReleaseReason): void
  
  
  pageHide(): void
  
  holdsHandle(): boolean
  
  cutByCapture(): void
  readonly delivered: boolean
  
  readonly result: PrepareResult | null
}



type Started = PreparationInFlight







function servedVerdicts(requested: { face: boolean; speech: boolean }, speechKept: boolean, tr: KodecTranscription | null): PartVerdicts {
  const refused = tr !== null && tr.possible === false && tr.pending === null
  const speech = !requested.speech ? 'not-requested' as const
    : !speechKept ? 'not-prepared' as const
      : refused ? 'unavailable' as const
        : tr?.pending === 'provisional-video-veto' ? 'pending' as const : 'ready' as const
  return {
    face: requested.face ? 'ready' : 'not-requested', faceReason: null,
    transcription: speech, speechReason: null,
    speechSkip: speech === 'not-prepared' ? 'not-prepared' : speech === 'unavailable' ? 'unavailable' : null,
    vetoProvisional: requested.speech && tr !== null ? tr.pending === 'provisional-video-veto' : null,
    cut: { face: null, speech: null },
  }
}




function unusableWarning(dead: readonly UnusableDetail[]): ProtocolWarningEvent {
  const name = (d: UnusableDetail) => (d.part === 'face' ? 'face models' : 'speech model')
  const message = dead.length === 1
    ? `the kept ${dead[0].part === 'face' ? 'face models are' : 'speech model is'} no longer usable (${dead[0].kodecReason}): released`
    : `the kept ${dead.map((d) => `${name(d)} (${d.kodecReason})`).join(' and ')} are no longer usable: released`
  return {
    code: 'prepare.released', reason: 'unusable', part: dead[0].part,
    message,
  }
}

export function createPreparer(deps: PreparerDeps): Preparer {
  const seams = deps.seams ?? {}
  const kodecPrepare = seams.kodecPrepare ?? ((o: Record<string, unknown>) => Kodec.prepare(o) as unknown as KodecPreparedLike)
  const kodecCacheStatus = seams.kodecCacheStatus ?? ((o: Record<string, unknown>) => Kodec.cacheStatus(o) as Promise<PrepareCacheStatus>)
  const prefetchHeldBack = seams.speechPrefetchHeldBack ?? ((): unknown => Kodec.speechPrefetchHeldBack())
  
  
  
  
  
  const speechMayBeFetchedAhead = (): boolean => {
    try { return prefetchHeldBack() === null } catch { return false }
  }
  
  
  
  const keepHeldBack = seams.keepHeldBack ?? ((): unknown => (Kodec as unknown as { keepHeldBack: () => unknown }).keepHeldBack())
  const speechKeptAtStop = (): boolean => {
    try {
      const r = keepHeldBack()
      return r !== null && typeof r === 'object' && 'speech' in r && (r as { speech: unknown }).speech === null
    } catch { return false }
  }
  const warn = (w: ProtocolWarningEvent): void => {
    try { deps.onWarning?.(w) } catch {   }
  }
  
  let holding: Flight | null = null
  let last: Started | null = null
  
  
  
  let lastMemory: Started | null = null
  let lastCache: Flight | null = null
  const memoryFlights = new Set<Flight>()
  let memorySeq = 0
  
  let capturesInFlight = 0
  
  const lentFlights = new WeakSet<Started>()
  const slot = new PreparedSlot({
    ...('win' in seams ? { win: seams.win } : {}),
    keep: deps.keep === true,
    keepsSpeech: speechKeptAtStop,
    onReleased: (reason, hadSomething, dead) => {
      const f = holding
      holding = null
      if (dead && dead.length > 0) warn(unusableWarning(dead))
      else if (hadSomething) warn({ code: 'prepare.released', reason, message: `the prepared models were released (${reason})` })
      f?.released(reason)
    },
    
    onUnusable: (detail) => { warn(unusableWarning([detail])) },
    onPageHide: () => { holding?.pageHide() },
  })

  
  
  
  const openKeepers = new Set<{ marked: boolean }>()
  const keeperWin = 'win' in seams ? seams.win : (typeof window !== 'undefined' ? window : undefined)
  const markKeepers = (): void => { for (const k of openKeepers) k.marked = true }
  const onKeeperPageHide = (): void => { markKeepers() }
  const openKeeper = (): SessionKeeper | null => {
    if (deps.keep !== true) return null
    const k = { marked: false }
    if (openKeepers.size === 0) keeperWin?.addEventListener('pagehide', onKeeperPageHide)
    openKeepers.add(k)
    let closed = false
    return {
      keepAtStop: (loan) => {
        
        const loanKeeps = loan ? loan.keepAtStop() : true
        return loanKeeps && !k.marked
      },
      returnKept: (r) => {
        
        
        if (slot.receive(r) === 'entered') holding = null
      },
      close: () => {
        if (closed) return
        closed = true
        openKeepers.delete(k)
        if (openKeepers.size === 0) keeperWin?.removeEventListener('pagehide', onKeeperPageHide)
      },
    }
  }

  const lend = (): PreparedLoan | null => {
    const loan = slot.lend()
    if (loan && holding && holding.prepareId === loan.prepareId) lentFlights.add(holding)
    return loan
  }

  const askGate = seams.canTranscribe ?? ((o: Record<string, unknown>): Promise<unknown> => kodecCanTranscribe(o))
  
  
  const startCacheRead = (executor: () => Promise<Executor | 'unknown'>): CacheRead => {
    const t = deps.transcribe
    const o = cacheStatusOptions(t)
    const needs = t !== null && t.device === undefined
    let first: PrepareCacheStatus | null = null
    let whole: PrepareCacheStatus | null = null
    const firstRead = Promise.resolve().then(() => kodecCacheStatus(o)).then(normalizeCache)
    const firstLanded = firstRead.then((c) => { first = c; if (!needs) whole = c }, () => {})
    const settledRead = !needs ? firstLanded : Promise.resolve().then(executor).then(async (e) => {
      if (e === 'unknown') return
      const wasm = e === 'wasm'
        ? Promise.resolve().then(() => kodecCacheStatus({ ...o, device: 'wasm' })).then(normalizeCache, () => null)
        : null
      const c = await firstRead
      const w = await wasm
      whole = e === 'wasm' ? { ...c, sttRuntime: w ? w.sttRuntime : 'unknown' } : c
    }).catch(() => {})
    return {
      current: () => whole ?? (first ? { ...first, sttRuntime: 'unknown' } : null),
      needsExecutor: needs,
      firstLanded,
      settled: settledRead,
    }
  }

  
  
  const askableFor = (models: { face: boolean; speech: boolean }): { face: boolean; speech: boolean } => ({
    face: models.face,
    speech: models.speech && deps.speechProvider === 'kodec' && deps.transcribe !== null && speechMayBeFetchedAhead(),
  })

  
  
  
  function startFlight(call: ResolvedPrepareCall, seq: number, o: { served?: boolean } = {}): Flight {
    const requested = call.models
    const diagnosisOnly = !requested.face && !requested.speech
    const run = beginStartup({
      kind: 'prepare', mode: 'live', level: call.level,
      startup: { ...deps.startup, timeouts: call.timeouts },
      onStartupStage: deps.onStartupStage, onWarning: deps.onWarning,
      now: deps.now, wallNow: deps.wallNow,
      speechRequested: requested.speech,
      kodecVersion: KODEC_VERSION,
      stages: diagnosisOnly ? DIAGNOSIS_STAGES : PREPARE_STAGES,
      
      device: { kodec: makeKodecProbe({ capture: deps.kodec?.capture, models: deps.models, transcribe: deps.transcribe }) },
      seams: seams.startup,
    })

    let settled = false
    let outcome: PrepareResult['outcome'] | null = null
    let resolveP!: (r: PrepareResult) => void
    let rejectP!: (e: unknown) => void
    const promise = new Promise<PrepareResult>((res, rej) => { resolveP = res; rejectP = rej })
    let handle: KodecPreparedLike | null = null
    let hold: PreparedHold | null = null
    
    let askSpeech = false
    let speechDecided = !requested.speech
    let kodecCalled = false
    const seen: Record<string, StageSnapshot> = {}
    let faceSettled = !requested.face
    
    let gateTimedOut = false
    let gateTimer: ReturnType<typeof setTimeout> | undefined
    
    
    let cacheNoted: PrepareCacheStatus | null = null
    
    
    
    
    let executorIn = false
    let resolveFlightExecutor!: (e: Executor | 'unknown') => void
    const flightExecutor = new Promise<Executor | 'unknown'>((r) => { resolveFlightExecutor = r })
    const resolveExecutor = (e: Executor | 'unknown'): void => {
      if (e !== 'unknown') executorIn = true
      resolveFlightExecutor(e)
    }
    
    
    
    
    const current = (): KodecPreparedLike | null => (hold ? hold.handle() : handle)
    const noteGateAnswer = (): void => {
      const tr = readTranscription(current()?.transcription)
      if (tr) resolveExecutor(tr.effectiveExecutor)
    }
    
    
    let diagnosisExecutor: Promise<void> | null = null
    const executorFromDiagnosis = (): void => {
      diagnosisExecutor = run.diagnosisSettled().then(
        (d) => resolveExecutor(d?.speechExecutor === undefined ? 'unknown' : d.speechExecutor),
        () => resolveExecutor('unknown'),
      )
    }
    let removeAbort = (): void => {}
    let delivered = false
    let deliveredResult: PrepareResult | null = null
    
    let deliverNow: ((report: StartupReport) => void) | null = null
    
    let abortLate: (() => void) | null = null
    
    
    const pageWin = 'win' in seams ? seams.win : (typeof window !== 'undefined' ? window : undefined)
    
    const onPageHideEarly = (): void => { if (!hold || settled || slot.prepareId !== hold.prepareId) flight.pageHide() }
    pageWin?.addEventListener('pagehide', onPageHideEarly)
    const stopPageHideEarly = (): void => { pageWin?.removeEventListener('pagehide', onPageHideEarly) }

    const clearGate = (): void => { if (gateTimer !== undefined) { clearTimeout(gateTimer); gateTimer = undefined } }

    const closeFace = (v: PartVerdicts): void => {
      const t = run.tracker
      if (v.face === 'not-requested') t.skipped('face-model', 'not-requested')
      else if (v.face === 'ready' || v.face === 'cached') t.done('face-model')
      
      
      else if (v.face === 'aborted') t.failed('face-model', 'aborted', { quiet: v.cut.face === 'capture-abort' })
      else t.failed('face-model', v.faceReason ?? 'error')
    }
    const closeSpeech = (v: PartVerdicts, tr: KodecTranscription | null): void => {
      const t = run.tracker
      switch (v.transcription) {
        case 'not-requested': t.skipped('speech', 'not-requested'); break
        case 'ready': case 'pending': case 'cached': t.done('speech'); break
        case 'aborted': t.failed('speech', 'aborted', { quiet: v.cut.speech === 'capture-abort' }); break
        case 'failed': t.failed('speech', v.speechReason ?? 'error'); break
        case 'not-prepared': t.skipped('speech', v.speechReason === 'timeout' ? 'gate-timeout' : 'not-prepared'); break
        case 'unavailable': {
          const child = Object.entries(seen).find(([s, d]) => SPEECH_STAGES.has(s) && d.status === 'skipped' && d.blocker !== 'not-requested')
          t.skipped('speech', child?.[1].blocker ?? tr?.blocker ?? 'unknown')
          break
        }
      }
    }

    
    
    
    
    function settleNow(aborted: boolean, how: { own?: boolean; releasedBy?: ReleaseReason; pagehide?: boolean; cutByCapture?: boolean; served?: PartVerdicts; servedGate?: KodecTranscription | null } = {}): void {
      if (settled) return
      settled = true
      clearGate()
      removeAbort()
      cacheNoted = reader.current()
      const tr = how.served ? how.servedGate ?? null : readTranscription(current()?.transcription)
      const lib = seen['stt-library']
      
      const kodecGateCut = !aborted && askSpeech && kodecCalled && tr === null && lib?.status === 'failed'
        && (lib.reason === 'timeout' || lib.reason === 'aborted')
      const v = how.served ?? partVerdicts({
        level: call.level, requested,
        
        speechAskedOfKodec: askSpeech || (aborted && !speechDecided),
        stages: seen, transcription: tr,
        gateTimedOut: gateTimedOut || kodecGateCut,
        aborted,
        ...(hold ? { cut: hold.cuts() } : {}),
        final: true,
      })
      const o = how.cutByCapture
        ? { outcome: 'aborted' as const, partialReason: null, cutBy: 'capture' as const }
        : prepareOutcome(v, requested, aborted)
      outcome = o.outcome
      
      
      if (hold && !aborted) {
        const f = requested.face ? faceState(v.face) : null
        if (f !== null) hold.notePart('face', f as 'loaded' | 'failed' | 'aborted')
        const s = askSpeech ? speechState(v.transcription, gateTimedOut) : null
        if (s !== null) hold.notePart('speech', s as 'loading' | 'loaded' | 'failed' | 'aborted')
      }

      
      const deliver = (report: StartupReport, oo: typeof o = o, vv: PartVerdicts = v): void => {
        if (delivered) return
        delivered = true
        deliverNow = null
        abortLate = null
        memoryFlights.delete(flight)
        stopPageHideEarly()
        const key = messageKeyOf(oo, vv, requested.face)
        const result: PrepareResult = {
          outcome: oo.outcome, partialReason: oo.partialReason, level: call.level,
          face: vv.face, transcription: vv.transcription,
          capture: report.capture, transcriptionGate: report.transcriptionGate,
          estimatedSpeechMs: report.estimatedSpeechMs, cache: cacheNoted, cutBy: oo.cutBy,
          stages: report.stages, device: report.device, report,
          messageKey: key, userMessage: key === null ? null : run.tracker.text(key),
        }
        deliveredResult = result
        const fails = oo.outcome === 'failed' || (oo.outcome === 'aborted' && !isCutByCaptureAbort(oo))
        if (call.throwOnFailure && fails) {
          const reason = oo.outcome === 'failed' ? 'failed' as const : 'aborted' as const
          rejectP(new PrepareError(`the preparation ended ${oo.outcome}`, { reason, result }))
        } else resolveP(result)
      }

      if (!how.pagehide) {
        
        if (!diagnosisOnly) {
          closeFace(v)
          if (!gateTimedOut) closeSpeech(v, tr)   
        }
        run.noteTranscription(reportTranscriptionOf(v.transcription, true))
        if (requested.speech) {
          if (gateTimedOut || kodecGateCut) {
            run.noteTranscriptionGate({ possible: null, pending: true, blocker: null, effectiveExecutor: null, expectedArtifact: null, vetoProvisional: null })
          } else if (tr !== null) {
            run.noteTranscriptionGate({
              possible: tr.possible, pending: false, blocker: tr.blocker, effectiveExecutor: tr.effectiveExecutor,
              expectedArtifact: tr.artifactItWouldUse,
              vetoProvisional: v.vetoProvisional,
            })
          }
        }
        if (o.cutBy === 'capture') run.noteCutBy()
        run.estimateSpeechAtFreeze(cacheNoted ? cacheNoted.speechWeights : null)
        run.noteOutcome(o.outcome, o.partialReason)
      }

      
      
      if (hold) {
        const h = hold
        if (how.pagehide) queueMicrotask(() => h.settle(o.outcome))
        
        else h.settle(o.outcome, { ownAbort: how.own === true })
      } else if (aborted && handle) {
        try { handle.release() } catch {   }
      }

      if (aborted) {
        deliver(how.pagehide ? run.abandon() as StartupReport : run.finish('rejected') as StartupReport)
        return
      }
      
      
      deliverNow = deliver
      
      abortLate = () => {
        const gone = <T extends string>(p: T): T | 'aborted' => (p === 'ready' || p === 'cached' || p === 'pending' ? 'aborted' : p)
        outcome = 'aborted'
        noteCacheLate()
        run.noteOutcome('aborted', null)
        deliver(run.finish('rejected') as StartupReport, { outcome: 'aborted', partialReason: null, cutBy: null },
          { ...v, face: gone(v.face) as PartVerdicts['face'], transcription: gone(v.transcription) as PartVerdicts['transcription'] })
      }
      void run.deviceSettled().then(async () => {
        
        
        
        
        if (!delivered && diagnosisExecutor && call.timeouts.gateMs !== null) await diagnosisExecutor
        
        
        if (!delivered && executorIn && reader.current() !== null) await reader.settled
        if (delivered) return
        noteCacheLate()
        deliver(run.finish('resolved') as StartupReport)
      })
    }

    
    
    function noteCacheLate(): void {
      const now = reader.current()
      if (now === cacheNoted) return
      cacheNoted = now
      run.estimateSpeechAtFreeze(cacheNoted ? cacheNoted.speechWeights : null)
    }

    const onGateTimer = (): void => {
      gateTimer = undefined
      if (settled) return
      
      if (readTranscription(current()?.transcription) !== null) return
      gateTimedOut = true
      run.tracker.skipped('speech', 'gate-timeout')
      if (faceSettled) settleNow(false)
    }

    const onStage = (detail: unknown): void => {
      hold?.feedStage(detail)
      if (detail === null || typeof detail !== 'object') return
      const d = detail as Record<string, unknown>
      if (typeof d.stage !== 'string' || typeof d.status !== 'string') return
      seen[d.stage] = { status: d.status, reason: strOrNull(d.reason), blocker: strOrNull(d.blocker) }
      const terminalFace = d.stage === 'face-model' && (d.status === 'done' || d.status === 'failed')
      if (terminalFace && hold && call.level === 'memory') hold.notePart('face', d.status === 'done' ? 'loaded' : 'failed')
      if (SPEECH_STAGES.has(d.stage)) { clearGate(); noteGateAnswer() }
      if (settled) return
      
      if (SPEECH_STAGES.has(d.stage) && gateTimedOut) return
      run.tracker.loadStage(detail)
      if (terminalFace) {
        faceSettled = true
        
        const cut = hold?.cuts().face ?? null
        if (d.status === 'done') run.tracker.done('face-model')
        else if (cut === 'capture-abort') run.tracker.failed('face-model', 'aborted', { quiet: true })
        else if (cut === 'capture-timeout') run.tracker.failed('face-model', 'timeout')
        else run.tracker.failed('face-model', faceFailReason(strOrNull(d.reason)))
        if (gateTimedOut) settleNow(false)
      }
    }

    const onReady = (): void => {
      if (!settled) { settleNow(false); return }
      
      if (gateTimedOut && hold && askSpeech) {
        const v = partVerdicts({
          level: call.level, requested, speechAskedOfKodec: true, stages: seen,
          transcription: readTranscription(current()?.transcription), gateTimedOut: false, aborted: false, cut: hold.cuts(), final: true,
        })
        const s = speechState(v.transcription, false)
        if (s !== null) hold.notePart('speech', s as 'loaded' | 'failed' | 'aborted')
        hold.recheck()
      }
    }

    const flight: Flight = {
      run,
      call,
      promise,
      prepareId: run.tracker.startupId,
      get settled() { return settled },
      get outcome() { return outcome },
      released: (reason) => {
        if (!settled) { settleNow(true, { releasedBy: reason }); return }
        abortLate?.()
      },
      cutByCapture: () => settleNow(true, { cutByCapture: true }),
      get delivered() { return delivered },
      pageHide: () => {
        if (!settled) { settleNow(true, { pagehide: true }); return }
        if (!delivered && deliverNow) deliverNow(run.abandon() as StartupReport)
      },
      holdsHandle: () => hold !== null,
      get result() { return deliveredResult },
    }
    
    
    if (call.level === 'cache') { last = flight; lastCache = flight } else {
      memoryFlights.add(flight)
      if (seq === memorySeq) { last = flight; lastMemory = flight }
    }

    
    const reader = startCacheRead(() => flightExecutor)

    const signal = call.signal
    if (signal) {
      
      if (signal.aborted) { settleNow(true, { own: true }); return flight }
      const onAbort = (): void => settleNow(true, { own: true })
      signal.addEventListener('abort', onAbort, { once: true })
      removeAbort = () => signal.removeEventListener('abort', onAbort)
    }

    
    
    const overtaken = (): boolean => call.level === 'memory' && seq !== memorySeq
    const launch = async (): Promise<void> => {
      if (overtaken()) { settleNow(true, { releasedBy: 'replaced' }); return }
      if (diagnosisOnly) {
        executorFromDiagnosis()
        await run.diagnosisSettled()
        if (!settled) settleNow(false)
        return
      }
      if (requested.speech) {
        
        
        
        askSpeech = speechMayBeFetchedAhead()
        speechDecided = true
      }
      
      if (!askSpeech || !deps.transcribe) executorFromDiagnosis()
      
      if (!requested.face && !askSpeech) { settleNow(false); return }
      if (call.level === 'memory') {
        if (overtaken()) { settleNow(true, { releasedBy: 'replaced' }); return }
        
        
        
        if (slot.state === 'lent' || capturesInFlight > 0) { settleNow(true, { cutByCapture: true }); return }
        slot.release('replaced')
        if (settled) return
      }
      const opts: Record<string, unknown> = {
        face: requested.face ? limitsOf(call.timeouts.vision) : false,
        vision: kodecVisionOptions({ models: deps.models, kodec: deps.kodec }),
        speech: askSpeech && deps.transcribe
          ? { ...kodecSpeechOptions(deps.transcribe, deps.speechEnable), ...limitsOf(call.timeouts.speech) }
          : false,
        level: call.level,
        ...(signal ? { signal } : {}),
        onStage,
      }
      if (requested.face) run.tracker.running('face-model')
      try {
        handle = kodecPrepare(opts)
      } catch {
        
        handle = null
        settleNow(false)
        return
      }
      
      
      if (settled) {
        try { handle.release() } catch {   }
        return
      }
      kodecCalled = true
      noteGateAnswer()
      if (call.level === 'memory') {
        try {
          hold = slot.hold(handle, run.tracker.startupId, { face: requested.face, speech: askSpeech }, {
            stallMs: { vision: call.timeouts.vision.stallMs, speech: call.timeouts.speech.stallMs },
            muteStallWarnings: (on) => run.tracker.muteStallWarnings(on),
          })
          holding = flight
        } catch {
          
          settleNow(true, { releasedBy: 'replaced' })
          return
        }
        
        const face = seen['face-model']
        if (face && (face.status === 'done' || face.status === 'failed')) hold.notePart('face', face.status === 'done' ? 'loaded' : 'failed')
      }
      if (askSpeech && call.timeouts.gateMs !== null) gateTimer = setTimeout(onGateTimer, Math.min(call.timeouts.gateMs, MAX_TIMEOUT_MS))
      const ready = handle.ready
      Promise.resolve(ready).then(onReady, onReady)
    }
    
    
    
    
    
    const serve = (gateOut = false): void => {
      speechDecided = true
      executorFromDiagnosis()
      const speechKept = !gateOut && requested.speech && slot.parts().speech === 'loaded'
      
      const gate = speechKept ? readTranscription(slot.heldTranscription()) : null
      run.noteKept()
      if (gateOut) {
        gateTimedOut = true
        run.tracker.skipped('speech', 'gate-timeout')
        settleNow(false, { served: { ...servedVerdicts(requested, false, null), speechReason: 'timeout' }, servedGate: null })
        return
      }
      settleNow(false, { served: servedVerdicts(requested, speechKept, gate), servedGate: gate })
    }
    
    
    
    
    
    
    
    const launchServed = async (): Promise<void> => {
      let waitedOn: string | null = null
      let gateOut = false
      let wake: (() => void) | null = null
      const gateMute = (): boolean => readTranscription(slot.heldTranscription()) === null
      for (;;) {
        if (settled) return
        if (overtaken()) { settleNow(true, { releasedBy: 'replaced' }); return }
        const asked = gateOut ? { face: requested.face, speech: false } : requested
        let a = slot.keptAnswer(asked, askableFor(asked))
        if (a === 'wait' && waitedOn !== null && waitedOn === slot.prepareId) a = 'replace'
        if (a === 'serve') { serve(gateOut); return }
        if (a === 'wait') {
          if (!gateOut && gateTimer === undefined && requested.speech && call.timeouts.gateMs !== null
            && slot.parts().speech === 'loading' && gateMute()) {
            gateTimer = setTimeout(() => {
              gateTimer = undefined
              if (settled || !gateMute()) return
              gateOut = true
              wake?.()
            }, Math.min(call.timeouts.gateMs, MAX_TIMEOUT_MS))
          }
          const id: string | null = slot.prepareId
          let unhear = (): void => {}
          const woke = await new Promise<'settled' | 'other'>((res) => {
            wake = () => res('other')
            if (gateOut) unhear = slot.onHeldStage(() => res('other'))
            void slot.whenSettled().then(() => res('settled'))
          })
          wake = null
          unhear()
          if (woke === 'settled') waitedOn = id
          continue
        }
        
        
        clearGate()
        endWaiting('replaced', flight)
        return launch()
      }
    }
    ;(o.served ? launchServed() : launch()).catch(() => { if (!settled) settleNow(false) })
    return flight
  }

  
  
  
  
  
  
  const endWaiting = (reason: ReleaseReason, except?: Flight): void => {
    const lent = slot.state === 'lent'
    for (const f of [...memoryFlights]) {
      if (f === except || f.delivered || (lent && f.holdsHandle())) continue
      if (f.settled || !f.holdsHandle()) f.released(reason)
    }
  }

  
  
  function reuse(call: ResolvedPrepareCall, h: Flight, r: PrepareResult): Promise<PrepareResult> {
    const result: PrepareResult = {
      ...r,
      outcome: 'ready', partialReason: null, cutBy: null,
      face: call.models.face ? r.face : 'not-requested',
      transcription: call.models.speech ? r.transcription : 'not-requested',
      messageKey: 'startup.ready', userMessage: h.run.tracker.text('startup.ready'),
    }
    const promise = Promise.resolve(result)
    const started: Started = { call, promise, prepareId: h.prepareId, settled: true, outcome: 'ready' }
    last = started
    lastMemory = started
    return promise
  }

  return {
    prepare(opts) {
      try {
        assertPrepareOptions(opts, { speechProvider: deps.speechProvider })
        const call = resolvePrepareCall(opts, deps.startup)
        
        if (capturesInFlight > 0 || slot.state === 'lent') {
          throw new PrepareError('a capture of this client is in progress: prepare again once it ends', { reason: 'capture-in-progress', result: null })
        }
        if (call.level === 'cache') {
          
          if (lastCache && !lastCache.settled && samePrepareCall(lastCache.call, call)) return lastCache.promise
          return startFlight(call, 0).promise
        }
        const prev = lastMemory
        
        
        
        
        if (prev && samePrepareCall(prev.call, call)) {
          if (!prev.settled && !lentFlights.has(prev)) return prev.promise
          if (prev.outcome === 'ready' && slot.state === 'ready' && slot.prepareId === prev.prepareId && !slot.everLent) return prev.promise
        }
        
        const h = holding
        if (prev && prev.settled && prev.outcome !== 'ready' && h && h.settled && h.result && slot.prepareId === h.prepareId
          && slot.reusableFor(call.models) && !call.signal?.aborted) {
          return reuse(call, h, h.result)
        }
        
        
        if (deps.keep === true) {
          const kept = slot.keptAnswer(call.models, askableFor(call.models))
          if (kept === 'serve' || kept === 'wait') {
            const seq = ++memorySeq
            const diagnosisOnly = !call.models.face && !call.models.speech
            return startFlight(call, seq, diagnosisOnly ? {} : { served: true }).promise
          }
        }
        
        const seq = ++memorySeq
        endWaiting('replaced')
        slot.release('replaced')
        return startFlight(call, seq).promise
      } catch (e) {
        return Promise.reject(e)
      }
    },
    release() {
      markKeepers()
      endWaiting('release')
      slot.release('release')
    },
    captureBegan() {
      capturesInFlight += 1
      
      for (const f of [...memoryFlights]) if (!f.settled && !f.holdsHandle()) f.cutByCapture()
    },
    captureEnded() { if (capturesInFlight > 0) capturesInFlight -= 1 },
    capturesInFlight: () => capturesInFlight,
    openKeeper,
    
    
    
    cacheStatus() {
      const gateMs = deps.startup.timeouts.gateMs
      let gateIn = false
      const r = startCacheRead(() => executorForCache(deps.transcribe, deps.models, askGate).then((e) => { gateIn = true; return e }))
      return new Promise<PrepareCacheStatus>((resolve) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const answer = (): void => { if (timer !== undefined) clearTimeout(timer); resolve(r.current() ?? allUnknown()) }
        void r.settled.then(answer)
        if (gateMs === null) void r.firstLanded.then(() => { if (r.needsExecutor && !gateIn) answer() })
        else timer = setTimeout(answer, Math.min(gateMs, MAX_TIMEOUT_MS))
      })
    },
    lend,
    lendForBaseline: () => {
      if (deps.keep !== true) return null
      const speech = slot.parts().speech
      if ((speech === 'loading' || speech === 'loaded') && !speechKeptAtStop()) return null
      return lend()
    },
    slotState: () => slot.state,
    everLent: () => slot.everLent,
    reusableFor: (models) => slot.reusableFor(models),
    current: () => last,
    muteStallWarnings(on) { holding?.run.tracker.muteStallWarnings(on) },
  }
}
