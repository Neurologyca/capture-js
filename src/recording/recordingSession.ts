/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


import type { CaptureProtocolOpts, ProtocolSessionHandle, ProtocolStepHandle, StepRunOpts, StepStartOpts } from '../engine2/protocolSession'
import type { Engine2Transport } from '../engine2/transport'
import type { PlanStep, ProtocolError, ProtocolWarningEvent, Taxonomy2 } from '../engine2/types'
import { TERMINAL_ATTEMPT_STATUSES } from '../engine2/protocolState'
import { releaseIfOwnSending } from '../engine2/ownRelease'
import { mintCaptureId, normalizeCaptureId, assertCaptureIdOption } from '../engine2/captureId'
import { assertDiscardPendingOption } from '../engine2/positionOptions'
import { START_OPTIONS, RUN_OPTIONS, assertKnownStepOptions, assertRunDuration, resolveMediaPid } from '../engine2/stepOptions'
import { checkEnd, checkRunDuration, emitStepWarning, timingOf, type StepDurationsMode } from '../engine2/stepTiming'
import { assertCadenceDue } from '../engine2/cadenceGuard'
import { raceAbort } from '../startup/race'
import { validateTaxonomy } from '../engine2/taxonomy'
import { ProtocolConflictError } from '../engine2/conflict'
import {
  CaptureAbortedError, CaptureIdInUseError, FlowUnsupportedError, PlanIncompleteError, RecordingLostError, SessionDirtyError,
  SessionInvalidError, StepSequenceError, UnknownOptionError, protocolError,
} from '../engine2/errors'
import { beginStartup, failAborted, failCameraStart, failStartup, stageInFlight, type StartupRun, type StartupSeams } from '../startup/run'
import type { ResolvedStartup, StartupStage, StartupStageEvent } from '../startup/types'
import { LATE_CHUNK_GRACE_MS, pickMime, startRecording, type RecorderFactory, type RecordingHandle } from './mediaRecorderAdapter'
import { RECORDING_ORIGIN_PRECISION_MS } from './recorderClock'
import { memoryChunkStore, sharedChunkStore, sweepExpiredBounded, type ChunkStore } from './chunkStore'
import { browserOrientation, waitForPortrait, type OrientationSource } from './orientation'
import { trackStimulus } from './stimulusTimeline'
import { openRecordingSource, RECORDING_MAX_FPS, type MakeStream, type OpenVideo } from './recordingSource'
import { validateManifest, type ManifestStep, type RecordingManifest, type StimulusSample } from './manifest'

export interface RecordingResult {
  blob: Blob
  manifest: RecordingManifest
  
  
  storage: 'indexeddb' | 'memory'
  
  release(): Promise<void>
}


export interface RecordingSessionHandle extends Omit<ProtocolSessionHandle, 'stop'> {
  stop(): Promise<RecordingResult>
  
  trackStimulus(order: number, el: HTMLMediaElement): void
  readonly result: Promise<RecordingResult>
}
export interface RecordingDeps {
  transport: Pick<Engine2Transport, 'getPlan' | 'getSessions' | 'getProtocol' | 'postContext' | 'noticeRecordingEnded' | 'cancelSession' | 'lastServerDate' | 'requestTimeoutMs'>
  taxonomy: Taxonomy2
  
  subcontextByMechanic?: Record<string, string>
  videoBitsPerSecond?: number
  prerollMs?: number
  
  
  
  postrollMs?: number
  
  
  reserve?: boolean
  sdkVersion: string
  
  
  
  signal?: AbortSignal
  
  stepDurations?: StepDurationsMode
  onWarning?: (w: ProtocolWarningEvent) => void
  
  
  onError?: (e: ProtocolError) => void
  onRecording?: (r: RecordingResult) => void
  /** @internal */ getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>
  /** @internal */
  _openVideo?: OpenVideo
  /** @internal */
  _makeStream?: MakeStream
  /** @internal */ recorderFactory?: RecorderFactory
  /** @internal */ chunkStore?: ChunkStore
  
  
  handheld?: boolean
  
  
  maxFps?: number
  /** @internal */ orientation?: OrientationSource
  /** @internal */ now?: { perf(): number; wall(): number }
  /** @internal */ sleep?: (ms: number) => Promise<void>
  /** @internal */ doc?: Document
  /** @internal */ lateChunkGraceMs?: number
  /** @internal */ ioTimeoutMs?: number
  /** @internal */ endNoticeTimeoutMs?: number
  /** @internal */ noticeSettleMaxMs?: number
  
  startup?: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  /** @internal */ _startup?: StartupSeams
}







const DEFAULT_BPS = 4_000_000


const DEFAULT_PREROLL_MS = 2000

const PREROLL_TOP_UPS = 10



const DEFAULT_POSTROLL_MS = 2000


export const IO_TIMEOUT_MS = 5000




export const END_NOTICE_TIMEOUT_MS = 10_000





export const NOTICE_SETTLE_MARGIN_MS = 1_000

const FALLBACK_REQUEST_TIMEOUT_MS = 15_000


function within(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms) })
  return Promise.race([p.then(() => true), late]).finally(() => clearTimeout(timer))
}

type RecordedSource = Parameters<typeof openRecordingSource>[0]



const RECORDING_STAGES: readonly StartupStage[] = ['engine-setup', 'device', 'camera', 'engine-session']





interface StartSignals {
  
  readonly signal: AbortSignal | undefined
  
  phase: StartupStage
  aborted(): Error | null
  
  onPublicAbort: () => void
  release(): void
}
function startSignals(internal: AbortSignal | undefined, pub: AbortSignal | undefined, run: StartupRun | null): StartSignals {
  const cut = new AbortController()
  let abortedIn: StartupStage | null = null
  const stageNow = (): StartupStage => (run ? stageInFlight(run, RECORDING_STAGES) : undefined) ?? s.phase
  const onInternal = () => cut.abort()
  const onPublic = () => { abortedIn ??= stageNow(); cut.abort(); s.onPublicAbort() }
  const s: StartSignals = {
    signal: internal || pub ? cut.signal : undefined,
    phase: 'engine-setup',
    aborted: () => internal?.aborted ? new RecordingLostError('the recording was aborted before it started')
      : pub?.aborted ? new CaptureAbortedError(abortedIn ?? stageNow()) : null,
    onPublicAbort: () => {},
    release: () => {
      internal?.removeEventListener('abort', onInternal)
      pub?.removeEventListener('abort', onPublic)
    },
  }
  if (internal?.aborted || pub?.aborted) cut.abort()
  internal?.addEventListener('abort', onInternal, { once: true })
  pub?.addEventListener('abort', onPublic, { once: true })
  return s
}


function recordedSource(deps: RecordingDeps, opts: CaptureProtocolOpts): RecordedSource {
  
  assertCaptureIdOption(opts.captureId, 'captureProtocol')
  assertDiscardPendingOption(opts.discardPending, 'captureProtocol')
  if (opts.discardPending === true && !deps.reserve) {
    throw new UnknownOptionError('captureProtocol: discardPending needs recording.reserve — without a reservation the recording mode never asks the Engine for the position, so there is nothing to discard with.')
  }
  
  
  const source = opts.source
  if (source?.type !== 'webcam' && source?.type !== 'stream' && source?.type !== 'video') {
    throw new UnknownOptionError(`captureProtocol: the recording mode records the device camera, a stream or a <video> (source { type: 'webcam' | 'stream' | 'video' }); got ${JSON.stringify(source?.type)}.`)
  }
  return source
}

export async function createRecordingSession(deps: RecordingDeps, opts: CaptureProtocolOpts): Promise<RecordingSessionHandle> {
  const source = recordedSource(deps, opts)
  
  const run = deps.startup ? beginStartup({
    kind: 'capture', mode: 'record', level: null, startup: deps.startup, onStartupStage: deps.onStartupStage, onWarning: deps.onWarning,
    now: () => (deps.now ? deps.now.perf() : Date.now()), wallNow: () => (deps.now ? deps.now.wall() : Date.now()),
    speechRequested: false, kodecVersion: null, stages: RECORDING_STAGES, seams: deps._startup,
    
    device: { canRecordMp4: () => { try { pickMime(deps.recorderFactory); return true } catch { return false } } },
  }) : null
  run?.tracker.running('engine-setup')
  const start = startSignals(deps.signal, opts.signal, run)
  try {
    return await openRecordingSession(deps, opts, source, run, start)
  } catch (e) {
    
    if (run) failStartup(run, e)
    throw e
  } finally {
    start.release()
  }
}

async function openRecordingSession(deps: RecordingDeps, opts: CaptureProtocolOpts, source: RecordedSource,
  run: StartupRun | null, start: StartSignals): Promise<RecordingSessionHandle> {
  const t = deps.transport
  const up = opts.userProtocolId, pm = opts.protocolMechanicId
  
  
  const isCamera = source.type === 'webcam'
  
  
  const said = isCamera
    ? { video: 'the camera', audio: 'the microphone', noAudio: 'there is no microphone track' }
    : source.type === 'video'
      ? { video: 'the <video>', audio: "the <video>'s soundtrack", noAudio: "the <video> gives no soundtrack (the file has no audio track; or, without captureStream, the element is muted or its audio context stayed suspended)" }
      : { video: "the stream's video track", audio: "the stream's audio track", noAudio: 'the stream has no audio track' }
  const signal = deps.signal
  const checkAbort = () => { const e = start.aborted(); if (e) throw e }
  
  
  
  const read = <T>(p: Promise<T>): Promise<T> => raceAbort(p, start.signal, () => start.aborted() ?? new CaptureAbortedError('engine-setup'))
  
  const failStart = (e: unknown): void => {
    if (!run) return
    if (e instanceof CaptureAbortedError) { failAborted(run, e); return }
    if (stageInFlight(run, ['camera'])) { failCameraStart(run, e); return }
    if (stageInFlight(run, ['engine-session'])) run.tracker.failed('engine-session', 'error')
    run.finish('rejected', e)
  }
  checkAbort()
  const captureId = opts.captureId != null ? normalizeCaptureId(opts.captureId) : mintCaptureId()
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const prerollMs = deps.prerollMs ?? DEFAULT_PREROLL_MS
  const postrollMs = deps.postrollMs ?? DEFAULT_POSTROLL_MS
  const bps = deps.videoBitsPerSecond ?? DEFAULT_BPS
  const io = deps.ioTimeoutMs ?? IO_TIMEOUT_MS
  const wallNow = deps.now?.wall ?? (() => Date.now())

  
  
  
  
  
  pickMime(deps.recorderFactory)

  
  
  
  const attempts = await read(t.getSessions(up, pm))
  
  
  
  
  
  
  const serverDate = t.lastServerDate
  const rawSkewMs = serverDate ? serverDate.getTime() - wallNow() : null
  const serverClockSkewMs = rawSkewMs != null && Number.isFinite(rawSkewMs) ? rawSkewMs : null
  const open = attempts.find((a) => !TERMINAL_ATTEMPT_STATUSES.has(a.status))
  
  
  
  
  
  
  if (open && !(deps.reserve && open.status === 'sending')) {
    if (open.status !== 'sending' && open.status !== 'processing') {
      
      deps.onWarning?.({
        code: 'session.unknown-state',
        message: `the pair has an attempt in the unrecognised state "${open.status}". Treating it as open ` +
          'and refusing to record. If this state is terminal, the SDK needs to learn it.',
      })
    }
    throw new SessionDirtyError(`the pair (${up}, ${pm}) already has an unfinished attempt (${open.status}, created ${open.createdAt}); ` +
      'a recording never closes another attempt.')
  }

  
  const plan = await read(t.getPlan(up, pm))
  if (plan.flowMode !== 'fixed') throw new FlowUnsupportedError(`mechanic ${pm} has flowMode="${plan.flowMode}"; only "fixed" is supported`)
  if (plan.steps.length === 0) throw new FlowUnsupportedError(`mechanic ${pm} returned an empty plan`)
  const orderOf: PlanStep[] = [...plan.steps].sort((a, b) => a.order - b.order)

  
  await read(assertCadenceDue(t, up, pm, plan, opts))

  
  
  const mapped = deps.subcontextByMechanic?.[plan.mechanicName]
  const taxonomy: Taxonomy2 = { ...deps.taxonomy, ...(mapped ? { subcontextId: mapped } : {}), ...(opts.taxonomy ?? {}) }
  validateTaxonomy(taxonomy)
  checkAbort()
  
  
  
  
  let notInterpreted = false
  try { notInterpreted = (await read(t.getProtocol(up))).interpreted === false } catch {
    
    checkAbort()
     
  }
  if (notInterpreted) deps.onWarning?.({ code: 'protocol.not-interpreted', message: 'the Engine says this protocol is not interpreted (interpreted: false): no taxonomy is sent and no analysis asked for, even if triggerAnalysis or a taxonomy were passed; interpretation will be null' })

  
  
  
  
  
  
  
  const opened = deps.chunkStore ? { store: deps.chunkStore, fallbackReason: null } : sharedChunkStore()
  let preStore: ChunkStore = opened.store
  if (opened.fallbackReason) deps.onWarning?.({ code: 'recording.storage-memory', message: opened.fallbackReason })
  
  
  
  {
    let unopened: string | null = null
    try {
      if (!(await within(preStore.ready(), io))) unopened = `no answer within ${io} ms`
    } catch (e) {
      unopened = e instanceof Error ? e.message : String(e)
    }
    if (unopened !== null) {
      deps.onWarning?.({
        code: 'recording.storage-blocked',
        message: `the recordings database could not be opened (${unopened}): the recording is kept in memory, so it is lost ` +
          'if the tab dies and listPendingRecordings() will not find it. A tab with an older SDK open on this site is the usual cause.',
      })
      preStore = memoryChunkStore()
    }
  }
  
  await sweepExpiredBounded(preStore, { nowMs: Date.now(), timeoutMs: io, onWarning: deps.onWarning })
  
  
  
  
  
  
  {
    let inUse = false
    try { await within(preStore.has(captureId).then((b) => { inUse = b }), io) } catch {   }
    if (inUse) {
      throw new CaptureIdInUseError(`captureId ${captureId} already has a recording stored in this browser (uploaded or not). Recording under it would mix the two. Use a new captureId. If listPendingRecordings() returns this capture, upload it or call its release() to discard the local copy. Leftover pieces with no recording expire after 72 h.`)
    }
  }
  checkAbort()
  
  
  
  run?.tracker.done('engine-setup')
  if (isCamera) {
    start.phase = 'camera'
    run?.tracker.running('camera')
  } else {
    run?.tracker.skipped('camera', 'not-requested')
    start.phase = 'engine-session'
    run?.tracker.running('engine-session')
  }

  
  
  
  
  
  const override = typeof deps.handheld === 'boolean' ? deps.handheld : undefined
  const base = deps.orientation ?? browserOrientation(undefined, undefined, override)
  const orient: OrientationSource = override === undefined ? base : { ...base, handheld: override }
  if (isCamera && orient.handheld !== false) {
    if (!orient.isPortrait()) deps.onWarning?.({ code: 'recording.rotate-to-portrait', message: 'turn the phone upright to start recording (portrait only)' })
    try {
      await waitForPortrait(orient, start.signal)
    } catch (e) {
      const err = start.aborted() ?? e
      failStart(err)
      throw err
    }
  }
  const gum = deps.getUserMedia ?? ((c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c))
  let recSource: Awaited<ReturnType<typeof openRecordingSource>>
  try {
    recSource = await openRecordingSource(source, gum, start.signal, deps._openVideo, deps._makeStream, deps.maxFps ?? RECORDING_MAX_FPS)
  } catch (e) {
    
    const err = start.aborted() ?? e
    failStart(err)
    throw err
  }
  
  if (isCamera && !start.aborted()) {
    run?.tracker.done('camera')
    start.phase = 'engine-session'
    run?.tracker.running('engine-session')
  }
  const stream = recSource.stream
  const vtrack = stream.getVideoTracks()[0]
  
  
  const endTrack = recSource.endsWith ?? vtrack
  const stopTracks = () => recSource.stopTracks()

  const atrack = stream.getAudioTracks()[0] as MediaStreamTrack | undefined
  
  
  if (recSource.fpsCapped === false) {
    const cap = deps.maxFps ?? RECORDING_MAX_FPS
    deps.onWarning?.({ code: 'recording.fps-high', message: `the stream's video could not be capped at ${cap} fps (the browser refused the constraint, or the track still reports more); it is recorded as it comes, and the processor replays every frame, so the Engine will take longer: give a stream at ${cap} fps or less` })
  }

  
  
  
  
  
  
  
  let early: { e: Error; byAbort: boolean } | null = null
  
  let stopping = false
  
  
  
  let sealed = false
  let onLoss = (e: Error, byAbort: boolean) => { early ??= { e, byAbort } }
  
  
  
  
  
  
  
  
  
  
  
  
  let sourceEndedWarned = false
  
  let sourceEndedAtMs: number | null = null
  let mediaNow: (() => number) | null = null
  let wakeOnSourceEnd!: () => void
  const sourceEndedP = new Promise<void>((r) => { wakeOnSourceEnd = r })
  const sourceEnded = () => {
    if (stopping || sourceEndedWarned) return
    sourceEndedWarned = true
    sourceEndedAtMs = mediaNow ? mediaNow() : 0
    wakeOnSourceEnd()
    deps.onWarning?.({ code: 'source.ended', message: 'the recorded source ended (the file or stream finished) before stop(): the open step closes at that instant (call end() if you drive it), and no later step can be recorded' })
  }
  const onElementEnded = () => sourceEnded()
  if (source.type === 'video') source.el.addEventListener('ended', onElementEnded)
  const onEnded = () => {
    if (!stopping && !isCamera) { sourceEnded(); return }
    if (!stopping) { onLoss(new RecordingLostError('the camera video track ended during the recording'), false); return }
    
    if (!done && !sealed) deps.onWarning?.({ code: 'recording.video-ended-after-steps', message: `${said.video} ended after the last step, during the post-roll or the drain: the steps are complete, the tail of the recording is not` })
  }
  endTrack?.addEventListener('ended', onEnded)
  
  let audioEndedEarly = false
  let onAudioEnded = () => { audioEndedEarly = true }
  const onAudioEndedEvent = () => onAudioEnded()
  atrack?.addEventListener('ended', onAudioEndedEvent)
  
  signal?.addEventListener('abort', () => onLoss(new RecordingLostError('the recording was aborted'), true), { once: true })
  start.onPublicAbort = () => onLoss(start.aborted() ?? new CaptureAbortedError('engine-session'), true)
  const bail = () => {
    checkAbort()
    if (early) throw early.e
  }

  let reservedCapturedAt: number | null = null
  
  let noticeInFlight: Promise<void> | null = null
  
  const noticeAbort = new AbortController()
  let reserved = false
  
  
  
  
  
  const stays = 'The reservation stays until it expires (72 h after the end notice, or the steps\' durations + 5 min ' +
    'without it); another capture gets POSITION_RESERVED unless the person confirms discarding it (discardPending).'
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const release = async () => {
    if (!reserved) return
    reserved = false
    const r = await releaseIfOwnSending(t, up, pm, captureId)
    const keep = `did not release the reservation of the pair (${up}, ${pm}): `
    switch (r.reason) {
      case 'cancelled':
        return
      case 'check-failed':
        
        
        
        deps.onWarning?.({
          code: 'recording.release-failed',
          message: `${keep}could not check who holds the position (${r.error?.message}), and an unchecked release could close another capture. ${stays}`,
        })
        return
      case 'nothing-open':
        deps.onWarning?.({
          code: 'recording.release-skipped',
          
          
          message: r.error
            ? `${keep}the Engine answered the cancel with ${r.error.message}: this recording's reservation closed ` +
              'between the check and the cancel, and nothing of it is left open. Nothing was cancelled.'
            : `${keep}the Engine shows nothing open at the position, so ` +
            'this recording\'s reservation already expired or was closed. Nothing was cancelled.',
        })
        return
      case 'not-ours':
        deps.onWarning?.({
          code: 'recording.release-skipped',
          message: `${keep}the attempt open at the position (${r.open?.status}, ` +
            `captureId ${r.open?.captureId ?? 'none'}) is not this recording's (${captureId}). This recording's reservation already ` +
            'expired or was discarded and another capture holds the position; releasing would close that capture, so nothing was cancelled.',
        })
        return
      case 'not-sending':
        deps.onWarning?.({
          code: 'recording.release-skipped',
          message: `${keep}the attempt open at the position is this recording's but in "${r.open?.status}": at least one ` +
            'step finished sending, and cancelling it would destroy a capture the Engine owns. Nothing was cancelled.',
        })
        return
      case 'cancel-failed':
        deps.onWarning?.({
          code: 'recording.release-failed',
          message: `could not release the reservation of the pair (${up}, ${pm}): ${r.error?.message}. ${stays}`,
        })
        return
    }
  }

  
  
  let store: ChunkStore | null = null
  let rec: RecordingHandle | null = null
  
  
  
  
  let chunksDiscarded = false
  let doc: Document
  
  let preview: HTMLVideoElement | null = null
  const releasePreview = () => { if (preview) (preview as HTMLVideoElement & { srcObject: MediaStream | null }).srcObject = null }
  try {
    bail()
    
    doc = deps.doc ?? document
    
    
    if (opts.onStarted) { preview = previewOf(doc, stream); opts.onStarted(preview) }
    
    store = preStore
    bail()
    if (deps.reserve) {
      
      
      
      
      if (serverClockSkewMs == null) {
        deps.onWarning?.({
          code: 'recording.clock-skew-unknown',
          message: 'the server\'s clock is unknown (no usable Date header), so the reservation and its end notice carry the phone\'s clock uncorrected: ' +
            'a phone more than 5 min fast is refused (400) and a slow one may be refused as out of order (409 CAPTURE_OUT_OF_ORDER)',
        })
      }
      const capturedAt = Math.round(wallNow() + (serverClockSkewMs ?? 0))
      const reservation = { captureId, capturedAt }
      const sent = notInterpreted ? null : taxonomy
      if (opts.discardPending === true) await t.postContext(up, pm, sent, reservation, { discardPending: true })
      else await t.postContext(up, pm, sent, reservation)
      reservedCapturedAt = capturedAt
      reserved = true
      bail()
    }
    
    const s = store
    rec = startRecording(stream, {
      videoBitsPerSecond: bps, factory: deps.recorderFactory, now: deps.now, lateChunkGraceMs: deps.lateChunkGraceMs,
      onLateChunkDropped: (bytes) => deps.onWarning?.({ code: 'recording.late-chunk-dropped', message: `a recorder chunk of ${bytes} bytes arrived after the late-chunk grace and was dropped: the end of the recording may be shorter than stopMediaMs` }),
      onChunk: (i, b) => (chunksDiscarded ? Promise.resolve() : s.put(captureId, i, b)),
    })
  } catch (e) {
    failStart(e)
    
    if (source.type === 'video') source.el.removeEventListener('ended', onElementEnded)
    endTrack?.removeEventListener('ended', onEnded)
    atrack?.removeEventListener('ended', onAudioEndedEvent)
    stopTracks()
    releasePreview()
    const r = rec as RecordingHandle | null
    const st = store as ChunkStore | null
    chunksDiscarded = true
    if (r) await within(r.stop(), io).catch(() => false)
    if (st && r) await within(st.delete(captureId), io).catch(() => false)
    await release()
    throw e
  }
  const recorder: RecordingHandle = rec
  const chunks: ChunkStore = store
  const clock = recorder.clock
  mediaNow = () => clock.mediaMs()
  const steps: ManifestStep[] = []
  const hidden: RecordingManifest['hidden'] = []
  const orientationChanges: RecordingManifest['orientationChanges'] = []
  const stimulus = new Map<number, { samples: StimulusSample[]; stop(): void }>()
  let openStep: Omit<ManifestStep, 'endMediaMs' | 'endedBy'> | null = null
  
  let hiddenSince: number | null = doc.visibilityState === 'hidden' ? clock.mediaMs() : null
  
  let done = false
  let lostWith: Error | null = null
  
  let drainGivenUp = false
  
  
  let handed = false

  let settle!: { ok: (r: RecordingResult) => void; ko: (e: unknown) => void }
  const result = new Promise<RecordingResult>((ok, ko) => { settle = { ok, ko } })
  result.catch(() => {})   

  
  
  const onVis = () => {
    if (sealed) return
    if (doc.visibilityState === 'hidden') hiddenSince ??= clock.mediaMs()
    else if (hiddenSince != null) { hidden.push({ atMediaMs: hiddenSince, durationMs: clock.mediaMs() - hiddenSince }); hiddenSince = null }
  }
  doc.addEventListener('visibilitychange', onVis)
  const offOrient = orient.onChange(() => {
    if (sealed) return
    const angle = orient.angle()
    orientationChanges.push({ atMediaMs: clock.mediaMs(), angle })
    deps.onWarning?.({ code: 'recording.orientation-changed', message: `the phone was rotated during the recording (angle ${angle}); it is declared in the manifest` })
  })

  
  const audioGaps: RecordingManifest['audioGaps'] = []
  let mutedSince: number | null = null
  let audioEnded = false
  const closeMute = (at: number) => {
    if (mutedSince == null) return
    audioGaps.push({ atMediaMs: mutedSince, durationMs: at - mutedSince, reason: 'muted' })
    mutedSince = null
  }
  
  
  const audioLost = (atMediaMs: number, why: string, quiet = false) => {
    if (audioEnded || sealed) return
    audioEnded = true
    closeMute(atMediaMs)
    audioGaps.push({ atMediaMs, durationMs: null, reason: 'ended' })
    if (quiet) return
    deps.onWarning?.({
      code: 'recording.audio-lost',
      message: `${why}: the recording continues without sound from ${atMediaMs} ms of recording; it is declared in manifest.audioGaps`,
    })
  }
  
  
  const openMute = (at: number) => {
    if (audioEnded || mutedSince != null) return
    mutedSince = at
    
    deps.onWarning?.({ code: 'recording.audio-muted', message: `${said.audio} stopped giving sound at ${at} ms of recording; the recording continues and the gap is declared in manifest.audioGaps` })
  }
  
  
  
  const fileOver = () => source.type === 'video' && (source.el.ended || sourceEndedWarned)
  const onMute = () => { if (!sealed && !fileOver()) openMute(clock.mediaMs()) }
  
  
  const onUnmute = () => closeMute(clock.mediaMs())
  if (!atrack) audioLost(0, said.noAudio)
  else if (audioEndedEarly || atrack.readyState === 'ended') audioLost(0, `${said.audio} ended before the recording started`, fileOver())
  else if (atrack.muted) openMute(0)
  
  
  
  
  
  
  onAudioEnded = () => {
    const at = clock.mediaMs()
    audioLost(at, `${said.audio} ended`, fileOver())
  }
  atrack?.addEventListener('mute', onMute)
  atrack?.addEventListener('unmute', onUnmute)

  
  
  
  const videoGaps: RecordingManifest['videoGaps'] = []
  let videoMutedSince: number | null = null
  const openVideoMute = (at: number) => {
    if (videoMutedSince != null) return
    videoMutedSince = at
    deps.onWarning?.({ code: 'recording.video-muted', message: `${said.video} stopped giving frames at ${at} ms of recording; the recording continues and the gap is declared in manifest.videoGaps` })
  }
  const closeVideoMute = (at: number) => {
    if (videoMutedSince == null) return
    videoGaps.push({ atMediaMs: videoMutedSince, durationMs: at - videoMutedSince, reason: 'muted' })
    videoMutedSince = null
  }
  const onVideoMute = () => { if (!sealed) openVideoMute(clock.mediaMs()) }
  const onVideoUnmute = () => closeVideoMute(clock.mediaMs())
  if (vtrack?.muted) openVideoMute(0)
  vtrack?.addEventListener('mute', onVideoMute)
  vtrack?.addEventListener('unmute', onVideoUnmute)

  let tornDown = false
  const teardown = () => {
    if (tornDown) return
    tornDown = true
    doc.removeEventListener('visibilitychange', onVis); offOrient()
    for (const st of stimulus.values()) st.stop()
    endTrack?.removeEventListener('ended', onEnded)
    if (source.type === 'video') source.el.removeEventListener('ended', onElementEnded)
    atrack?.removeEventListener('ended', onAudioEndedEvent)
    atrack?.removeEventListener('mute', onMute); atrack?.removeEventListener('unmute', onUnmute)
    vtrack?.removeEventListener('mute', onVideoMute); vtrack?.removeEventListener('unmute', onVideoUnmute)
    stopTracks()
    releasePreview()
  }
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const noticeSettleMs = deps.noticeSettleMaxMs ?? (t.requestTimeoutMs ?? FALLBACK_REQUEST_TIMEOUT_MS) + NOTICE_SETTLE_MARGIN_MS
  const discard = async () => {
    await within(chunks.delete(captureId), io).catch(() => false)
    if (noticeInFlight) {
      const n = noticeInFlight
      void within(n, noticeSettleMs).catch(() => false).then(() => release())
      return
    }
    await release()
  }
  
  
  
  let wakeRuns!: () => void
  const over = new Promise<void>((r) => { wakeRuns = r })
  let losing: Promise<void> | null = null
  const lose = (err: unknown, o: { byAbort?: boolean } = {}): Promise<void> => {
    if (done) return losing ?? Promise.resolve()
    done = true
    chunksDiscarded = true
    const e = err instanceof Error ? err : new RecordingLostError('the recording was lost')
    lostWith = e
    wakeRuns()
    noticeAbort.abort()
    
    if (!handed) failStart(e)
    
    
    teardown()
    const silent = o.byAbort === true || !handed || stopping
    losing = (async () => {
      
      
      if (!drainGivenUp) await within(recorder.stop(), io).catch(() => false)
      await discard()
      settle.ko(e)
    })()
    
    if (!silent) deps.onError?.(protocolError('E_RECORDING_LOST', e.message, { recoverable: false }))
    return losing
  }
  const overError = () => lostWith ?? new RecordingLostError('the recording is over')
  onLoss = (e, byAbort) => { void lose(e, { byAbort }) }
  
  const parked = early as { e: Error; byAbort: boolean } | null
  if (parked) onLoss(parked.e, parked.byAbort)
  recorder.lost.catch((e) => { void lose(e) })

  
  
  await Promise.race([sleep(prerollMs), over])
  for (let i = 0; !done && clock.mediaMs() < prerollMs && i < PREROLL_TOP_UPS; i++) {
    await Promise.race([sleep(prerollMs - clock.mediaMs()), over])
  }
  
  if (!done && !isCamera && (endTrack?.readyState === 'ended' || vtrack?.readyState === 'ended')) sourceEnded()
  if (!done && isCamera && vtrack?.readyState === 'ended') {
    void lose(new RecordingLostError('a camera track had already ended when the recording started'))
  }
  
  if (run && !done) await Promise.race([run.deviceSettled(), over])
  if (done) { await losing; throw overError() }
  const declaredPrerollMs = clock.mediaMs()
  
  const settings = (vtrack?.getSettings?.() ?? {}) as MediaTrackSettings
  const screenAngle = orient.angle()
  const nn = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null)

  
  
  const startStep = async (order: number, mediaPid: unknown,
    precheck?: (step: PlanStep) => ProtocolWarningEvent | null): Promise<ProtocolWarningEvent | null> => {
    if (done) throw overError()
    if (stopping) throw new StepSequenceError('the recording is stopping')
    if (sourceEndedAtMs != null) throw new SessionInvalidError(`step ${order} cannot open: the recorded source ended (the file or stream finished), so no further step can be recorded. Call abort().`)
    if (openStep) throw new StepSequenceError(`step ${openStep.order} is still open`)
    const next = orderOf[steps.length]
    if (!next || next.order !== order) {
      throw new StepSequenceError(
        steps.some((s) => s.order === order) ? `step ${order} already ran`
          : orderOf.some((s) => s.order === order) ? `step ${order} out of order (expected ${next?.order})`
            : `step ${order} is not in this mechanic's plan`,
      )
    }
    
    const pid = resolveMediaPid(next, mediaPid)
    const durationWarning = precheck ? precheck(next) : null
    openStep = { order, type: next.type, startMediaMs: clock.mediaMs(), mediaPid: pid }
    return durationWarning
  }
  const endStep = async (order: number, endedBy: ManifestStep['endedBy']) => {
    if (done) throw overError()
    if (!openStep || openStep.order !== order) throw new StepSequenceError(`step ${order} is not the open step`)
    
    const endMediaMs = sourceEndedAtMs != null ? Math.min(clock.mediaMs(), sourceEndedAtMs) : clock.mediaMs()
    
    
    if (endMediaMs <= openStep.startMediaMs) {
      throw new StepSequenceError(`step ${order} cannot end at the instant it started (${endMediaMs} ms of recording): nothing of it was recorded yet; call end() again`)
    }
    
    
    
    let durationWarning: ProtocolWarningEvent | null = null
    if (endedBy === 'gesture') {
      const planned = orderOf.find((s) => s.order === order)
      if (planned) durationWarning = checkEnd(planned, endMediaMs - openStep.startMediaMs, deps.stepDurations ?? 'warn')
    }
    
    
    const bySource = sourceEndedAtMs != null && endMediaMs === sourceEndedAtMs
    steps.push({ ...openStep, endMediaMs, endedBy: bySource ? 'source' : endedBy })
    stimulus.get(order)?.stop()
    openStep = null
    emitStepWarning(deps.onWarning, durationWarning)
  }
  
  
  const step = (order: number): ProtocolStepHandle => ({
    start: async (o?: StepStartOpts) => {
      assertKnownStepOptions(o, START_OPTIONS, `${order}.start()`)
      await startStep(order, o?.mediaPid)
    },
    
    
    end: () => endStep(order, 'gesture'),
    run: async (o: StepRunOpts) => {
      assertKnownStepOptions(o, RUN_OPTIONS, `${order}.run()`)
      assertRunDuration(o, order)
      
      
      
      const durationWarning = await startStep(order, o.mediaPid, (st) => checkRunDuration(st, o.durationMs, deps.stepDurations ?? 'warn'))
      emitStepWarning(deps.onWarning, durationWarning)
      await Promise.race([sleep(o.durationMs), over, sourceEndedP])
      await endStep(order, 'timer')
    },
  })

  
  
  
  
  
  const endNoticeMs = deps.endNoticeTimeoutMs ?? END_NOTICE_TIMEOUT_MS
  const noticeEnd = async (stopMediaMs: number): Promise<void> => {
    if (reservedCapturedAt == null) return
    const recordingEndedAt = Math.round(clock.originWallMs + stopMediaMs + (serverClockSkewMs ?? 0))
    const failed = (why: string) => deps.onWarning?.({
      code: 'recording.end-notice-failed',
      message: `the Engine was not told that the recording ended (${why}). The recording is delivered anyway; its reservation ` +
        'may expire at the mechanic\'s length + 5 min (30 min if a step declares no duration) instead of 72 h after the end ' +
        '(a notice that timed out here may still land and extend it), and the ' +
        'processor\'s own /context records the end when it runs.',
    })
    
    
    
    if (recordingEndedAt < reservedCapturedAt) { failed(`recordingEndedAt ${recordingEndedAt} is earlier than the reservation's capturedAt ${reservedCapturedAt}; not sent`); return }
    try {
      const raw = t.noticeRecordingEnded(up, pm, { captureId, recordingEndedAt }, { signal: noticeAbort.signal })
      noticeInFlight = raw.then(() => {}, () => {})
      const sent = within(raw, endNoticeMs)
      sent.catch(() => {})
      const r = await Promise.race([sent, over.then(() => 'over' as const)])
      if (r === false) failed(`no answer within ${endNoticeMs} ms`)
    } catch (e) {
      
      
      
      
      
      if (e instanceof ProtocolConflictError && e.reason === 'POSITION_RESERVED') {
        deps.onWarning?.({
          code: 'recording.end-notice-failed',
          message: 'the Engine answered 409 POSITION_RESERVED to the end notice: this recording\'s reservation ran out during the ' +
            'recording and another capture now holds the position. The recording is delivered anyway, but it cannot be processed ' +
            'while that capture holds the position (POSITION_RESERVED), nor at all if that capture completes it (POSITION_ALREADY_COMPLETED).',
        })
        return
      }
      if (e instanceof ProtocolConflictError && e.reason === 'CAPTURE_DISCARDED') {
        deps.onWarning?.({
          code: 'recording.capture-discarded',
          message: 'the Engine answered 409 CAPTURE_DISCARDED to the end notice: someone confirmed starting this position again and ' +
            'this recording was discarded. It is delivered anyway, but processing it will be refused (E_CAPTURE_DISCARDED); it can be deleted.',
        })
        return
      }
      
      
      
      
      if (e instanceof ProtocolConflictError && e.reason === 'CAPTURE_CANCELLED') {
        deps.onWarning?.({
          code: 'recording.end-notice-failed',
          message: 'the Engine answered 409 CAPTURE_CANCELLED to the end notice: this capture’s reservation had already been cancelled ' +
            '(or refused as out of order), so the notice reserves nothing and is not retried. The recording is delivered; processing it ' +
            'reserves the position again, unless the capture is older than the latest analysed session (CAPTURE_OUT_OF_ORDER).',
        })
        return
      }
      failed(e instanceof Error ? e.message : String(e))
    }
  }
  const doStop = async () => {
    stopping = true
    
    
    const postrollTarget = steps[steps.length - 1].endMediaMs + postrollMs
    for (let i = 0; !done && clock.mediaMs() < postrollTarget && i <= PREROLL_TOP_UPS; i++) {
      await Promise.race([sleep(postrollTarget - clock.mediaMs()), over])
    }
    if (done) { await losing; throw overError() }
    sealed = true
    
    const stopMediaMs = clock.mediaMs()
    if (hiddenSince != null) { hidden.push({ atMediaMs: hiddenSince, durationMs: stopMediaMs - hiddenSince }); hiddenSince = null }
    
    closeMute(stopMediaMs)
    closeVideoMute(stopMediaMs)
    let blob: Blob
    try {
      
      
      
      const drainMs = (deps.lateChunkGraceMs ?? LATE_CHUNK_GRACE_MS) + io
      if (!(await within(Promise.race([recorder.stop(), recorder.lost]), drainMs))) {
        drainGivenUp = true
        throw new RecordingLostError(`the recorder did not finish within ${drainMs} ms of stop()`)
      }
      teardown()
      let assembled: Blob | null = null
      if (!(await within(chunks.assemble(captureId, recorder.mimeType).then((b) => { assembled = b }), io))) {
        throw new RecordingLostError(`the recording could not be read back from storage within ${io} ms`)
      }
      blob = assembled as unknown as Blob
      
      if (done) throw overError()
    } catch (e) {
      
      await lose(e)
      throw overError()
    }
    const manifest: RecordingManifest = {
      version: 1, captureId, userProtocolId: up, protocolMechanicId: pm,
      recordingStartedAtMs: clock.originWallMs, recordingStartedAtPrecisionMs: RECORDING_ORIGIN_PRECISION_MS,
      prerollMs: declaredPrerollMs,
      stopMediaMs,
      serverClockSkewMs,
      steps,
      orientation: { screenAngle, trackWidth: nn(settings.width), trackHeight: nn(settings.height),
        facingMode: settings.facingMode === 'user' || settings.facingMode === 'environment' ? settings.facingMode : null },
      recorder: { mimeType: recorder.mimeType, requestedVideoBitsPerSecond: bps, width: nn(settings.width), height: nn(settings.height), frameRate: nn(settings.frameRate) },
      hidden, orientationChanges, audioGaps, videoGaps,
      stimulus: [...stimulus.entries()].map(([order, st]) => ({ order, samples: st.samples })),
      
      client: { sdkVersion: deps.sdkVersion, userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        handheld: orient.handheld,
        input: source.type === 'webcam' ? 'camera' : source.type,
        modeDecision: { mode: 'record', by: 'integrator', reason: null, probeFps: null } },
      ...(opts.triggerAnalysis === false || notInterpreted ? { triggerAnalysis: false as const } : {}),
      ...(notInterpreted ? { interpreted: false as const } : {}),
    }
    const problems = validateManifest(manifest)
    if (problems.length) {
      
      await lose(new RecordingLostError(`the recording manifest is invalid: ${problems.join('; ')}`))
      throw overError()
    }
    await noticeEnd(stopMediaMs)
    
    
    
    
    
    
    if (done) { await losing; throw overError() }
    
    
    
    if (chunks.kind === 'indexeddb') {
      const row = { captureId, manifest, mimeType: recorder.mimeType, size: blob.size, completedAt: wallNow() }
      let unwritten: string | null = null
      try {
        if (!(await within(chunks.putRecording(row), io))) unwritten = `no answer within ${io} ms`
      } catch (e) {
        unwritten = e instanceof Error ? e.message : String(e)
      }
      if (unwritten !== null) {
        deps.onWarning?.({
          code: 'recording.not-resumable',
          message: `the recording's row could not be written (${unwritten}): it is delivered, but if this tab closes before it is ` +
            'uploaded, listPendingRecordings() will not find it.',
        })
      }
      if (done) { await losing; throw overError() }
    }
    done = true
    const r: RecordingResult = {
      blob, manifest, storage: chunks.kind,
      
      
      release: async () => {
        await chunks.delete(captureId)
        void sweepExpiredBounded(chunks, { nowMs: Date.now(), timeoutMs: io, onWarning: deps.onWarning })
      },
    }
    settle.ok(r)
    
    
    try {
      deps.onRecording?.(r)
    } catch (e) {
      deps.onWarning?.({ code: 'recording.callback-failed', message: `onRecording threw: ${e instanceof Error ? e.message : String(e)}. The recording is still in result` })
    }
  }
  
  
  let stopped: Promise<RecordingResult> | null = null
  const stop = (): Promise<RecordingResult> => {
    if (stopped) return stopped
    if (done) return Promise.reject(overError())
    if (steps.length < orderOf.length || openStep) {
      return Promise.reject(new PlanIncompleteError(`${steps.length} of ${orderOf.length} steps recorded`))
    }
    return (stopped = doStop().then(() => result))
  }

  
  
  start.release()
  run?.tracker.done('engine-session')
  run?.finish('resolved')
  handed = true
  const handle = {
    plan, correlationId: `recording:${captureId}`, captureId,
    step, stop, abort: () => lose(new RecordingLostError('the recording was aborted'), { byAbort: true }),
    
    
    trackStimulus: (order: number, el: HTMLMediaElement) => {
      if (stopping || done) return
      stimulus.get(order)?.stop(); stimulus.set(order, trackStimulus(el, () => clock.mediaMs()))
    },
    
    stepTiming: () => {
      if (done || !openStep) return null
      const planned = orderOf.find((s) => s.order === openStep!.order)
      return planned ? timingOf(planned, clock.mediaMs() - openStep.startMediaMs) : null
    },
    result,
  }
  return handle as RecordingSessionHandle
}

function previewOf(doc: Document, stream: MediaStream): HTMLVideoElement {
  const v = doc.createElement('video')
  v.muted = true
  v.autoplay = true
  
  v.setAttribute('playsinline', '')
  ;(v as HTMLVideoElement & { srcObject: MediaStream | null }).srcObject = stream
  return v
}
