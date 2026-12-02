/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */










import {
  createProtocolSession, _sessionState, type CaptureProtocolOpts, type ProtocolSessionHandle, type SessionDeps,
} from '../engine2/protocolSession'
import { assertNoCredentialsInBaseUrl, buildTransport, openInSlot, owns, warnIfInsecureBaseUrl, warnIfNoWarningSink } from '../engine2/clientBasics'
import { urlTokenProvider } from '../providers'
import { STEP_END_TOLERANCE_MS, validateManifest, type RecordingManifest } from '../recording/manifest'
import { TERMINAL_ATTEMPT_STATUSES } from '../engine2/protocolState'
import { normalizeCaptureId, sameCaptureId } from '../engine2/captureId'
import {
  AlreadyProcessedError, OwnAttemptProcessingError, FramesEndedEarlyError, FramesOutOfOrderError, FrameRotatedError, ManifestInvalidError,
  NoFacePrerollError, PositionBusyError, ReplayAbortedError, UnknownOptionError, protocolError,
} from '../engine2/errors'
import { ReplayFrameSource, type ReplayKodecOptions } from './replayFrameSource'
import { createReplayStt, type ReplayTranscript } from './replayStt'
import { mediaTimeForFrame } from './stimulusTime'
import { kodecAcceptsPts } from './ptsGuard'
import { tapTransport } from './sendTap'
import { cancelRefusal, mapPipelineError, mapSetupError } from './errorMap'
import { ReplayStats, finalizeReplayReport } from './replayStats'
import { SDK_VERSION } from '../version'
import { MAX_FRAMES_PER_PARTIAL, type SendOutcome } from '../engine2/stepBatcher'
import type { Engine2Transport } from '../engine2/transport'
import type { SessionReport } from '../sessionReport'
import type { TokenProvider } from '../types'
import type { ProtocolError, ProtocolPlan, ProtocolResultEvent, ProtocolWarningEvent, Taxonomy2 } from '../engine2/types'




export const REPLAY_MAX_BUFFERED = 600




export const REPLAY_STEP_DEADLINE_MS = 150_000

export const REPLAY_OUTCOME_DEADLINE_MS = 600_000

export const REPLAY_FIRST_FRAME_TIMEOUT_MS = 2_147_483_647

export interface ReplayConfig {
  
  getToken?: TokenProvider
  tokenUrl?: string
  engineBaseUrl: string
  taxonomy: Taxonomy2
  onWarning?: (w: ProtocolWarningEvent) => void
  
  onError?: (e: ProtocolError) => void
  
  transcribeSteps?: string[]
  outcomeDeadlineMs?: number
  sttFlushDeadlineMs?: number
  stepDeadlineMs?: number
  
  /** Default `true` (stop() waits for the interpretation the closing Final asked the Engine for, reading it with
   *  /analyze only if its announcement does not arrive). `false`: stop() closes with
   *  the results and calls no /analyze*; the caller (the processor) waits for the interpretation itself. */
  awaitInterpretation?: boolean
  /** @internal */ _transport?: Engine2Transport
  /** @internal */ _KodecCtor?: (endpoint: string, opts: Record<string, unknown>) => unknown
  
  
  
  /** @internal */ _engineP3?: boolean
  /** @internal */ _sleep?: (ms: number) => Promise<void>
  /** @internal */ _now?: () => number
}

export interface ReplayInput {
  manifest: RecordingManifest
  
  durationMs: number
  
  
  frames: AsyncIterable<{ frame: VideoFrame; ptsMs: number }>
  
  ptsOffsetMs?: number
  transcript: ReplayTranscript
  kodec: ReplayKodecOptions
  /**
   * Cancels the replay: it rejects with E_ABORTED, the session is aborted (kodec stopped, the
   * in-flight slot released) and, unless the Engine already owns the capture, the position is
   * cancelled. Every wait the SDK owns is raced against it: the next frame, kodec's processFrame,
   * the room in the buffer, a step's end() and stop().
   *
   * What it CANNOT interrupt: a hang that is synchronous — inside kodec, or inside your frames
   * iterator — never yields the thread, so nothing runs until it returns (kill the page then).
   * An abort while the session's /context (or another startup request) is in flight waits for that
   * request to finish: the transport bounds it (15 s per request by default), then the session is
   * aborted and cancelled.
   * And once the last Final was accepted, the Engine owns the capture: an abort during stop()
   * still rejects and releases everything locally, but it does not cancel the position
   * (`abort.too-late`), because that would destroy a capture the Engine is completing.
   * The same holds while the last Final is still ON THE WIRE (an abort during the last step's
   * end(), `abort.final-in-flight`): nobody knows whether the Engine took it, so the position is
   * not cancelled either; results may or may not come, and if they do not, the position stays
   * locked until the Engine's abandonment sweep.
   */
  signal?: AbortSignal
}

export interface ReplayResult { captureId: string; report: SessionReport; results: ProtocolResultEvent }

const FACTORY = 'replayRecording'
const REPLAY_CONFIG_OPTIONS: Record<keyof ReplayConfig, true> = {
  getToken: true, tokenUrl: true, engineBaseUrl: true, taxonomy: true, onWarning: true, onError: true,
  transcribeSteps: true, outcomeDeadlineMs: true, sttFlushDeadlineMs: true, stepDeadlineMs: true,
  awaitInterpretation: true,
  _transport: true, _KodecCtor: true, _engineP3: true, _sleep: true, _now: true,
}
const KODEC_OPTIONS: Record<keyof ReplayKodecOptions, true> = { delegate: true, visionUrl: true, wasmUrl: true, faceModel: true }



const MAX_TIMER_MS = 2 ** 31 - 1
const isTimerMs = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_TIMER_MS





/** @internal */
export function assertReplayTuning(t: {
  maxBuffered: number; stepDeadlineMs?: number; sttFlushDeadlineMs?: number; outcomeDeadlineMs?: number
}): void {
  if (!(Number.isInteger(t.maxBuffered) && t.maxBuffered > MAX_FRAMES_PER_PARTIAL)) {
    throw new UnknownOptionError(`${FACTORY}: the no-drop buffer must be an integer above ${MAX_FRAMES_PER_PARTIAL} frames (one cut-size packet), got ${String(t.maxBuffered)}`)
  }
  for (const k of ['stepDeadlineMs', 'sttFlushDeadlineMs', 'outcomeDeadlineMs'] as const) {
    const v = t[k]
    if (v !== undefined && !isTimerMs(v)) {
      throw new UnknownOptionError(`${FACTORY}: ${k} must be a number of ms above 0 and below 2^31 (got ${typeof v === 'number' ? String(v) : JSON.stringify(v)})`)
    }
  }
}

function assertConfig(config: ReplayConfig): TokenProvider {
  
  
  if (!config || typeof config !== 'object') throw new UnknownOptionError(`${FACTORY}: config must be an object`)
  for (const [k, v] of Object.entries(config as unknown as Record<string, unknown>)) {
    if (v === undefined || owns(REPLAY_CONFIG_OPTIONS, k)) continue
    throw new UnknownOptionError(`${FACTORY}: unknown option "${k}". Valid options: ${Object.keys(REPLAY_CONFIG_OPTIONS).filter((x) => !x.startsWith('_')).join(', ')}.`)
  }
  if (config.awaitInterpretation !== undefined && typeof config.awaitInterpretation !== 'boolean') {
    throw new UnknownOptionError(`${FACTORY}: awaitInterpretation must be a boolean (got ${JSON.stringify(config.awaitInterpretation)})`)
  }
  if ((config.getToken == null) === (config.tokenUrl == null)) {
    throw new UnknownOptionError(`${FACTORY}: pass exactly one of getToken or tokenUrl.`)
  }
  assertReplayTuning({
    maxBuffered: REPLAY_MAX_BUFFERED,
    stepDeadlineMs: config.stepDeadlineMs,
    sttFlushDeadlineMs: config.sttFlushDeadlineMs,
    outcomeDeadlineMs: config.outcomeDeadlineMs,
  })
  if (typeof config.engineBaseUrl !== 'string' || config.engineBaseUrl === '') {
    throw new UnknownOptionError(`${FACTORY}: engineBaseUrl is required`)
  }
  
  assertNoCredentialsInBaseUrl(config.engineBaseUrl, FACTORY, 'engineBaseUrl')
  if (!config.taxonomy || typeof config.taxonomy.contextId !== 'string' || config.taxonomy.contextId === '') {
    throw new UnknownOptionError(`${FACTORY}: taxonomy.contextId is required (without it the interpretation service resolves the target by phrase, silently)`)
  }
  return config.getToken ?? urlTokenProvider(config.tokenUrl!)
}

function assertInput(input: ReplayInput): number {
  if (!input || typeof input !== 'object') throw new UnknownOptionError(`${FACTORY}: input must be an object`)
  if (!input.manifest || typeof input.manifest !== 'object') throw new UnknownOptionError(`${FACTORY}: input.manifest is required`)
  if (typeof input.durationMs !== 'number' || !Number.isFinite(input.durationMs) || input.durationMs <= 0) {
    
    throw new UnknownOptionError(`${FACTORY}: input.durationMs must be a positive number of ms (from the last decoded frame), got ${String(input.durationMs)}`)
  }
  const tr = input.transcript as Partial<ReplayTranscript> | undefined
  if (!tr || typeof tr !== 'object' || !Array.isArray(tr.segments) || typeof tr.model !== 'string' || typeof tr.language !== 'string') {
    throw new UnknownOptionError(`${FACTORY}: input.transcript must be { segments: [], model: string, language: string }`)
  }
  
  
  
  
  tr.segments.forEach((g: unknown, i: number) => {
    const seg = g as Partial<Record<'startMs' | 'endMs' | 'text', unknown>> | null
    const fin = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
    if (!seg || typeof seg !== 'object' || typeof seg.text !== 'string' || !fin(seg.startMs) || !fin(seg.endMs)) {
      throw new UnknownOptionError(`${FACTORY}: input.transcript.segments[${i}] must be { startMs: finite number, endMs: finite number, text: string } (ms of the manifest clock), got ${JSON.stringify(g)}`)
    }
  })
  if (input.signal != null && typeof (input.signal as { aborted?: unknown }).aborted !== 'boolean') {
    throw new UnknownOptionError(`${FACTORY}: input.signal must be an AbortSignal`)
  }
  const k = input.kodec as unknown as Record<string, unknown> | undefined
  if (!k || typeof k !== 'object') throw new UnknownOptionError(`${FACTORY}: input.kodec is required ({ delegate: 'GPU' | 'CPU' })`)
  for (const key of Object.keys(k)) {
    if (!owns(KODEC_OPTIONS, key)) throw new UnknownOptionError(`${FACTORY}: input.kodec has an unknown option "${key}". Valid: ${Object.keys(KODEC_OPTIONS).join(', ')}.`)
  }
  if (k.delegate !== 'GPU' && k.delegate !== 'CPU') {
    throw new UnknownOptionError(`${FACTORY}: input.kodec.delegate must be "GPU" or "CPU" (got ${JSON.stringify(k.delegate)})`)
  }
  const off = input.ptsOffsetMs ?? 0
  if (typeof off !== 'number' || !Number.isFinite(off)) throw new UnknownOptionError(`${FACTORY}: ptsOffsetMs must be a finite number`)
  return off
}


async function precheckPosition(t: Engine2Transport, up: string, pm: string, captureId: string, onWarning: ((w: ProtocolWarningEvent) => void) | undefined, engineP3: boolean): Promise<void> {
  const attempts = await t.getSessions(up, pm)
  const own = attempts.filter((a) => sameCaptureId(a.captureId, captureId))
  if (own.some((a) => a.status === 'completed')) {
    throw new AlreadyProcessedError(`${FACTORY}: capture ${captureId} is already "completed" on (${up}, ${pm}); a capture is never processed twice (H9).`)
  }
  
  
  if (own.some((a) => a.status === 'superseded')) {
    throw new AlreadyProcessedError(`${FACTORY}: capture ${captureId} is "superseded" on (${up}, ${pm}): the Engine already closed it in favour of another attempt; a capture is never processed twice.`)
  }
  if (own.some((a) => a.status === 'processing')) {
    
    throw new OwnAttemptProcessingError(`${FACTORY}: capture ${captureId} is in "processing" on (${up}, ${pm}): at least one step's Final reached the Engine. It may be computing, or cut between steps (the Engine paints a cut attempt "abandoned" 300 s after its last packet). Retry in ~6 min; nothing was touched.`)
  }
  
  
  const open = attempts.find((a) => !TERMINAL_ATTEMPT_STATUSES.has(a.status))
  if (!open) return
  const ours = sameCaptureId(open.captureId, captureId)
  
  
  
  if (!ours && open.status === 'sending' && engineP3) return
  if (!ours || open.status !== 'sending') {
    throw new PositionBusyError(`${FACTORY}: (${up}, ${pm}) has an attempt in "${open.status}" of ${ours ? 'this capture' : `another capture (${open.captureId ?? 'no captureId'})`}; a replay never touches it.`)
  }
  
  
  
  const c = await t.cancelSession(up, pm, captureId)          
  
  if (!c.cancelled) {
    
    if (c.reason === 'other_capture_open') throw new PositionBusyError(`${FACTORY}: another capture took the position between the check and the cancel (other_capture_open); nothing was touched.`)
    throw cancelRefusal(c) ?? new PositionBusyError(`${FACTORY}: this capture's own attempt is still "sending" and could not be cancelled (${c.reason ?? 'no reason given'}).`)
  }
  
  
  
  
  onWarning?.({ code: 'replay.own-attempt-cancelled', message: `${FACTORY}: this capture's own attempt was open in "sending" — the phone's reservation, or an earlier run of the processor cut short; the Engine does not tell them apart yet. It was cancelled and the replay opens the position again.` })
}

interface Pulled { frame: VideoFrame; ptsMs: number; mediaMs: number }






function planMismatch(steps: RecordingManifest['steps'], plan: ProtocolPlan): string | null {
  const want = plan.steps.map((s) => `${s.order}:${s.type}`).join(', ')
  const got = steps.map((s) => `${s.order}:${s.type}`).join(', ')
  return want === got ? null : `the manifest does not match the Engine plan: manifest steps [${got}], plan steps [${want}]`
}

export async function replayRecording(config: ReplayConfig, input: ReplayInput): Promise<ReplayResult> {
  
  
  let it: AsyncIterator<{ frame: VideoFrame; ptsMs: number }> | null = null
  try {
    const f = (input as Partial<ReplayInput> | null | undefined)?.frames
    it = f && typeof f[Symbol.asyncIterator] === 'function' ? f[Symbol.asyncIterator]() : null
  } catch { it = null }
  try {
    return await run(config, input, it)
  } catch (e) {
    
    
    void Promise.resolve().then(() => it?.return?.()).catch(() => {})
    throw e
  }
}

async function run(config: ReplayConfig, input: ReplayInput, it: AsyncIterator<{ frame: VideoFrame; ptsMs: number }> | null): Promise<ReplayResult> {
  const getToken = assertConfig(config)
  const ptsOffsetMs = assertInput(input)
  if (!it) throw new UnknownOptionError(`${FACTORY}: input.frames must be an AsyncIterable of { frame, ptsMs }`)
  const m = input.manifest
  let problems: string[]
  try {
    
    
    problems = validateManifest(m, { durationMs: input.durationMs + ptsOffsetMs })
  } catch (e) {
    throw new ManifestInvalidError(`${FACTORY}: the manifest could not be read: ${String(e)}`, [String(e)])
  }
  
  
  if (m.steps.length > 0 && m.steps[0].startMediaMs - ptsOffsetMs <= 0) {
    problems.push(`no pre-roll: step ${m.steps[0].order} starts at ${m.steps[0].startMediaMs} ms of media, at or before the file's first frame (ptsOffsetMs ${ptsOffsetMs})`)
  }
  if (problems.length > 0) {
    throw new ManifestInvalidError(`${FACTORY}: the manifest does not validate against the decoded duration (${input.durationMs} ms of file, ${input.durationMs + ptsOffsetMs} ms of media): ${problems.join('; ')}`, problems)
  }
  
  
  
  
  const clockSkewKnown = m.serverClockSkewMs != null
  const skew = m.serverClockSkewMs ?? 0
  
  
  
  
  
  const capturedAt = Math.round(m.recordingStartedAtMs + skew)
  const recordingEndedAt = Math.round(m.recordingStartedAtMs + m.stopMediaMs + skew)
  if (recordingEndedAt < capturedAt) {
    const why = `recordingEndedAt (${recordingEndedAt}) would be earlier than capturedAt (${capturedAt}): stopMediaMs ${m.stopMediaMs} is negative`
    throw new ManifestInvalidError(`${FACTORY}: ${why}`, [why])
  }
  const signal = input.signal
  if (signal?.aborted) throw new ReplayAbortedError(`${FACTORY}: aborted before it started`)
  const onWarning = config.onWarning
  
  
  warnIfNoWarningSink(
    onWarning,
    `[@neurologyca/capture] ${FACTORY} was called without onWarning: every warning this SDK emits ` +
    '(replay.clock-skew-unknown, replay.own-attempt-cancelled, abort.too-late, abort.final-in-flight…) ' +
    'will be discarded. Pass onWarning.',
  )
  warnIfInsecureBaseUrl(config.engineBaseUrl, onWarning)
  const startedAt = performance.now()
  const engineP3 = config._engineP3 === true
  const tap = tapTransport(buildTransport({ _transport: config._transport, getToken, onWarning }, config.engineBaseUrl))
  const up = m.userProtocolId
  const pm = m.protocolMechanicId
  const captureId = normalizeCaptureId(m.captureId)
  const steps = m.steps

  if (!clockSkewKnown) {
    onWarning?.({ code: 'replay.clock-skew-unknown', message: `${FACTORY}: the manifest has no serverClockSkewMs; capturedAt is the phone's uncorrected recordingStartedAtMs.` })
  }

  
  
  
  
  
  
  
  const abortError = (): ReplayAbortedError => new ReplayAbortedError(`${FACTORY}: aborted by the caller's signal`)
  let onAbort: (() => void) | null = null
  const aborted: Promise<never> | null = signal
    ? new Promise<never>((_, reject) => {
      onAbort = () => reject(abortError())
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    })
    : null
  aborted?.catch(() => {})
  const unlisten = (): void => { if (onAbort) signal!.removeEventListener('abort', onAbort) }
  const race = <T>(p: Promise<T>): Promise<T> => {
    if (!aborted) return p
    p.catch(() => {})
    return Promise.race([p, aborted])
  }
  const checkAbort = (): void => { if (signal?.aborted) throw abortError() }

  
  
  
  
  
  
  
  
  
  try {
    await race(precheckPosition(tap.transport, up, pm, captureId, onWarning, engineP3))
    checkAbort()
    
    
    const plan = await race(tap.transport.getPlan(up, pm))
    checkAbort()
    if (plan.flowMode === 'fixed' && plan.steps.length > 0) {
      const mismatch = planMismatch(steps, plan)
      if (mismatch) throw new ManifestInvalidError(`${FACTORY}: ${mismatch}`, [mismatch])
    }
  } catch (e) { unlisten(); throw mapSetupError(e, engineP3) }

  
  const st = {
    windowsEpoch: capturedAt,
    poseSeen: false,
    lastPosed: false,
    
    prerollFed: 0,
    failure: null as ProtocolError | null,
    
    
    failureOutcome: null as SendOutcome | null,
    results: null as ProtocolResultEvent | null,
    report: null as SessionReport | null,
    
    firstPts: null as number | null,
    lastPts: -Infinity,
    
    unfed: null as VideoFrame | null,
    
    
    feeding: null as VideoFrame | null,
    
    finished: false,
    
    
    
    sessionError: null as unknown,
    
    source: null as ReplayFrameSource | null,
  }
  const firstFrame = new AbortController()
  const stats = new ReplayStats(steps)
  const stt = createReplayStt({ transcript: input.transcript, steps, capturedAt, transcribeSteps: config.transcribeSteps, windowsNow: () => st.windowsEpoch })
  let resolveSource!: (s: ReplayFrameSource) => void
  const sourceReady = new Promise<ReplayFrameSource>((r) => { resolveSource = r })

  const deps: SessionDeps = {
    transport: tap.transport,
    taxonomy: config.taxonomy,
    transcribe: { language: input.transcript.language },
    transcribeSteps: config.transcribeSteps,
    outcomeDeadlineMs: config.outcomeDeadlineMs ?? REPLAY_OUTCOME_DEADLINE_MS,
    
    
    stepDurations: 'off',
    onWarning,
    
    onError: (e) => {
      const outcome = tap.lastFailure()
      if (!st.failure) { st.failure = e; st.failureOutcome = outcome }
      config.onError?.(e)
    },
    onResult: (r) => { st.results = r },
    onReport: (r) => { st.report = r },
    makeSource: (cb) => {
      const s = new ReplayFrameSource({
        ...cb,
        onFrame: (f, x) => {
          st.lastPosed = f.headPose != null; if (st.lastPosed) st.poseSeen = true
          const t = mediaTimeForFrame(m, f.clientTsMs - capturedAt)
          cb.onFrame(t === null ? f : { ...f, mediaTimeMs: t }, x)
        },
      }, { kodec: input.kodec, originEpochMs: capturedAt + ptsOffsetMs, _KodecCtor: config._KodecCtor })
      st.source = s
      resolveSource(s)
      return s
    },
    
    
    
    
    makeStt: () => stt.provider,
    _windowsNow: () => st.windowsEpoch,
    _firstFrameTimeoutMs: REPLAY_FIRST_FRAME_TIMEOUT_MS,
    _firstFrameSignal: firstFrame.signal,
    _replayBatching: { maxBuffered: REPLAY_MAX_BUFFERED },
    _stepDeadlineMs: config.stepDeadlineMs ?? REPLAY_STEP_DEADLINE_MS,
    _sttFlushDeadlineMs: config.sttFlushDeadlineMs,
    _refuseSending: true,
    ...(engineP3 ? { _foreignSendingToEngine: true } : {}),
    _sliceExtras: { sttModel: input.transcript.model, language: input.transcript.language },
    ...(engineP3 ? { _processorContext: { capturedAt, recordingEndedAt } } : {}),
    
    
    
    _matchCaptureId: captureId,
    
    
    ...(m.interpreted === false ? { _notInterpreted: true } : {}),
    
    
    
    
    _skipProtocolRead: true,
    
    ...(config.awaitInterpretation === false ? { _noAnalyzeAtStop: true } : {}),
    _sleep: config._sleep,
    _now: config._now,
    
    
    _qualityMode: 'replay',
  }
  
  
  
  
  const opts: CaptureProtocolOpts = { userProtocolId: up, protocolMechanicId: pm, captureId, source: { type: 'frames' }, dangerouslyIgnoreCadence: true,
    ...(m.triggerAnalysis === false ? { triggerAnalysis: false } : {}) }

  
  
  
  const failIfPipeline = (): void => { if (st.failure) throw mapPipelineError(st.failure, st.failureOutcome, engineP3) }
  const frames = it
  const pull = async (): Promise<Pulled | null> => {
    const np = frames.next()
    
    
    const owner = { abandoned: false, frame: null as VideoFrame | null }
    const close = (f: VideoFrame): void => { try { f.close() } catch {   } }
    np.then((x) => { if (x.done) return; if (owner.abandoned) close(x.value.frame); else owner.frame = x.value.frame }, () => {})
    let n: IteratorResult<{ frame: VideoFrame; ptsMs: number }>
    try { n = await race(np) } catch (e) {
      owner.abandoned = true
      if (owner.frame) close(owner.frame)
      throw e
    }
    if (n.done) return null
    const { frame, ptsMs } = n.value
    st.unfed = frame
    
    
    if (typeof ptsMs !== 'number' || !Number.isFinite(ptsMs) || ptsMs < 0 || !kodecAcceptsPts(st.firstPts, st.lastPts, ptsMs)) {
      throw new FramesOutOfOrderError(`${FACTORY}: frame ptsMs ${String(ptsMs)} after ${st.lastPts}: frame timestamps must increase by more than 0.001 ms (remux the file first)`) 
    }
    const r = frame as unknown as { rotation?: number; flip?: boolean }
    if ((r.rotation ?? 0) !== 0 || r.flip === true) {
      throw new FrameRotatedError(`${FACTORY}: the frame at ptsMs ${ptsMs} has rotation ${r.rotation ?? 0} / flip ${r.flip === true}; rotate it before replaying (kodec never rotates).`) 
    }
    st.firstPts ??= ptsMs
    st.lastPts = ptsMs
    return { frame, ptsMs, mediaMs: ptsOffsetMs + ptsMs }
  }
  const feed = async (source: ReplayFrameSource, f: Pulled, order: number | null): Promise<void> => {
    st.lastPosed = false
    st.unfed = null                                  
    st.feeding = f.frame
    const t0 = performance.now()
    const p = source.feed(f.frame, f.ptsMs)
    p.then(() => { if (st.feeding === f.frame) st.feeding = null }, () => { if (st.feeding === f.frame) st.feeding = null })
    const r = await race(p)
    
    
    
    stats.noteFed(order, performance.now() - t0, r === null ? 'null' : st.lastPosed ? 'posed' : 'poseless')
  }

  let sessionP: Promise<{ session: ProtocolSessionHandle; wrapped: ProtocolSessionHandle }> | null = null
  let slot: { session: ProtocolSessionHandle; wrapped: ProtocolSessionHandle } | null = null
  try {
    sessionP = openInSlot(opts, () => createProtocolSession(deps, opts))
    sessionP.then(null, (e) => { st.sessionError ??= e })   
    const refusedFirst = sessionP.then(() => { throw new Error('unreachable: the session opened before its frame source started') })
    refusedFirst.catch(() => {})
    const source = await race(Promise.race([sourceReady, refusedFirst]))
    await race(Promise.race([source.started, refusedFirst]))

    
    let cur = await pull()
    while (cur && cur.mediaMs < steps[0].startMediaMs) {
      checkAbort()
      await feed(source, cur, null)
      st.prerollFed++
      cur = await pull()
    }
    
    
    
    
    if (!cur) throw new FramesEndedEarlyError(`${FACTORY}: the frames ended ${st.prerollFed === 0 ? 'before the first one (an empty stream)' : `inside the pre-roll, after ${st.prerollFed} frame(s), at ${st.lastPts + ptsOffsetMs} ms of media`}, before step ${steps[0].order} at ${steps[0].startMediaMs} ms`)
    
    
    
    
    
    if (!st.poseSeen) {
      
      firstFrame.abort(new NoFacePrerollError(st.prerollFed === 0
        ? `${FACTORY}: the pre-roll delivered no frame at all: the first frame is at ${cur.mediaMs} ms of media, at or after step ${steps[0].order} (${steps[0].startMediaMs} ms). Nothing measured a face; check the decoder and that ptsMs is relative to the file's first frame. No session was opened.`
        : `${FACTORY}: no frame with a head pose in the whole pre-roll (${st.prerollFed} frame(s), until ${steps[0].startMediaMs} ms of media); no session was opened.`))
    }
    slot = await race(sessionP)

    
    
    const mismatch = planMismatch(steps, slot.wrapped.plan)
    if (mismatch) throw new ManifestInvalidError(`${FACTORY}: ${mismatch}`, [mismatch])

    const state = _sessionState(slot.session)
    const h = slot.wrapped
    let openIdx: number | null = null
    let nextIdx = 0
    while (cur) {
      
      for (;;) {
        if (openIdx !== null && cur.mediaMs >= steps[openIdx].endMediaMs) {
          const s = steps[openIdx]
          stats.noteEnd(s.order, cur.mediaMs)
          
          
          
          
          st.windowsEpoch = capturedAt + s.endMediaMs
          await race(h.step(s.order).end())
          openIdx = null
          failIfPipeline(); checkAbort()
          continue
        }
        if (openIdx === null && nextIdx < steps.length && cur.mediaMs >= steps[nextIdx].startMediaMs) {
          const s = steps[nextIdx]
          stats.noteStart(s.order, cur.mediaMs)
          st.windowsEpoch = capturedAt + s.startMediaMs      
          await race(h.step(s.order).start({ mediaPid: s.mediaPid }))
          openIdx = nextIdx++
          continue
        }
        break
      }
      if (openIdx !== null) await race(state.waitForCapacity())
      failIfPipeline(); checkAbort()
      
      await feed(source, cur, openIdx !== null ? steps[openIdx].order : null)
      cur = await pull()
    }
    
    
    
    if (openIdx !== null && openIdx === steps.length - 1 && nextIdx === steps.length &&
        steps[openIdx].endMediaMs - (st.lastPts + ptsOffsetMs) <= STEP_END_TOLERANCE_MS) {
      const s = steps[openIdx]
      stats.noteEnd(s.order, st.lastPts + ptsOffsetMs)
      st.windowsEpoch = capturedAt + s.endMediaMs
      await race(h.step(s.order).end())
      openIdx = null
    }
    if (openIdx !== null || nextIdx < steps.length) {
      throw new FramesEndedEarlyError(`${FACTORY}: the frames ended at ${st.lastPts + ptsOffsetMs} ms of media, before the end of step ${steps[openIdx ?? nextIdx].order}`)
    }

    
    
    failIfPipeline(); checkAbort()
    
    
    
    
    
    
    await race(h.stop())
    st.finished = true
    if (!st.results) {
      throw mapPipelineError(st.failure ?? protocolError('E_RESULTS_EMPTY', `${FACTORY}: the session ended without results`), st.failure ? st.failureOutcome : null, engineP3)
    }
    if (!st.report) throw new Error('unreachable: stop() resolved without emitting the session report')
    const replay = stats.build({
      sentByStep: tap.sentByStep(),
      transcription: { ...stt.counts(), model: input.transcript.model, language: input.transcript.language },
      totalMs: performance.now() - startedAt,
      origin: { captureId, sdkVersion: SDK_VERSION, delegate: input.kodec.delegate, ptsOffsetMs, clockSkewKnown },
    })
    return { captureId, report: finalizeReplayReport(st.report, replay, m), results: st.results }
  } catch (e) {
    
    
    try { st.unfed?.close() } catch {   }
    st.unfed = null
    
    if (st.feeding) st.source?.releaseFrame(st.feeding)
    st.feeding = null
    let own: unknown
    if (!slot && sessionP) {
      firstFrame.abort(e)
      if (signal?.aborted) {
        
        
        
        
        
        
        
        own = st.sessionError
        if (st.source) st.source.stop()
        else void sourceReady.then((s) => s.stop())
        try { slot = await sessionP } catch {   }
      } else {
        try { slot = await sessionP } catch {   }
        
        
        own = st.sessionError
      }
    } else {
      own = st.sessionError
    }
    if (slot && !st.finished) { try { await slot.wrapped.abort() } catch {   } }
    throw mapSetupError(own ?? e, engineP3)
  } finally {
    unlisten()
  }
}
