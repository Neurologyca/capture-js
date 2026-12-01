/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */












import { Engine2Transport, HttpError } from './transport'
import { owns, type WrappedHandle } from './clientBasics'
import { IO_TIMEOUT_MS, type RecordingDeps, type RecordingSessionHandle } from '../recording/recordingSession'
import { openChunkStore, sweepExpiredBounded, type ChunkStore } from '../recording/chunkStore'
import { SDK_VERSION } from '../version'
import { resolveStartup } from '../startup/options'
import { pickMime } from '../recording/mediaRecorderAdapter'
import type { RecordingPrepareDeps } from '../startup/recordPrepare'
import type { ResolvedStartup } from '../startup/types'
import { parseResults } from './results'
import { AnalysisFailedError, UnknownOptionError } from './errors'
import { conflictFrom } from './conflict'
import { resolveTaxonomy, type TenantConfig } from './tenantConfig'
import { computeAvailability, resolveCadenceAnchor } from './protocolState'
import { inspectMetadata } from './metadata'
import { readAnalysisInProgress } from './analysisInProgress'
import type { CaptureProtocolOpts, ProtocolSessionHandle } from './protocolSession'
import type { ProtocolClientConfig, ProtocolClientHandle } from './protocolClient'
import type { TranscribeConfig } from '../stt'
import type { Availability, PositionState, ProtocolError, ProtocolState, ProtocolWarningEvent, Taxonomy2 } from './types'


export { OUTCOME_DEADLINE_MS, owns, warnIfInsecureBaseUrl, warnIfNoWarningSink, warnIfTokenMissing, assertBaseUrl, assertContextId, buildTransport, openInSlot } from './clientBasics'
export type { WrappedHandle } from './clientBasics'




export const CAPTURE_OPTIONS: Record<keyof CaptureProtocolOpts, true> = {
  userProtocolId: true, protocolMechanicId: true, source: true, taxonomy: true, onStarted: true,
  dangerouslyIgnoreCadence: true, sleepBand: true, triggerAnalysis: true, captureId: true,
  discardPending: true, mediaClock: true, gaze: true, interpretation: true, signal: true, transcribe: true,
  results: true, stepOrder: true, qualityFlags: true, onQualityFlags: true,
}



export const RECORDING_CAPTURE_OPTIONS: Record<Exclude<keyof CaptureProtocolOpts, 'transcribe' | 'qualityFlags' | 'onQualityFlags'>, true> = (() => {
  const { transcribe: _live, qualityFlags: _q, onQualityFlags: _oq, ...rest } = CAPTURE_OPTIONS
  return rest
})()



export const CLIENT_OPTIONS: Record<keyof ProtocolClientConfig, true> = {
  tenant: true, baseUrl: true, getToken: true, taxonomy: true, correlationId: true, query: true,
  batchMs: true, fps: true, transcribe: true, transcribeSteps: true, analyzeTimeoutMs: true, outcomeDeadlineMs: true,
  sleepBand: true, stepDurations: true, requestTimeoutMs: true, credentials: true, onStatus: true, onResult: true, onInterpretation: true,
  onInterpretationDetails: true, onProgress: true, onWarning: true, onError: true, onTranscript: true, onLive: true,
  onSignals: true, onLandmarks: true, onCodecEvent: true, onReport: true, models: true,
  channels: true, kodec: true, _makeSource: true, makeStt: true, _sleep: true, _now: true,
  _firstFrameTimeoutMs: true, _transport: true, startup: true, onStartupStage: true,
  mode: true, onRecording: true, recording: true, _recording: true,
  _kodecPrepare: true, _kodecCacheStatus: true, _kodecSpeechPrefetchHeldBack: true, _KodecCtor: true,
  keepPrepared: true, qualityFlags: true,
}






export function assertKnownFactoryOptions(
  config: object, factory: string, own: object, elsewhere: (key: string) => string | null,
): void {
  for (const [key, value] of Object.entries(config as Record<string, unknown>)) {
    if (value === undefined || owns(own, key)) continue
    const where = elsewhere(key)
    if (where !== null) throw new UnknownOptionError(where)
    throw new UnknownOptionError(
      `${factory}: unknown option "${key}". Valid options: ${Object.keys(own).filter((k) => !k.startsWith('_')).join(', ')}.`,
    )
  }
}







export function assertKnownCaptureOptions(
  opts: CaptureProtocolOpts,
  factory = 'createProtocolClient',
  clientOptions: object = CLIENT_OPTIONS,
  captureOptions: object = CAPTURE_OPTIONS,
): void {
  for (const [key, value] of Object.entries(opts as unknown as Record<string, unknown>)) {
    if (value === undefined || owns(captureOptions, key)) continue
    if (owns(clientOptions, key)) {
      throw new UnknownOptionError(
        `captureProtocol: "${key}" is not an option of the capture — it belongs to ` +
        `${factory}({ ${key} }), and passed here it would be ignored.`,
      )
    }
    throw new UnknownOptionError(
      `captureProtocol: unknown option "${key}". Valid options: ${Object.keys(captureOptions).join(', ')}.`,
    )
  }
  assertInterpretationOption(opts)
  assertResultsOption(opts)
  assertStepOrderOption(opts)
  assertTranscribeOption(opts)
}


function assertStepOrderOption(opts: CaptureProtocolOpts): void {
  const order = (opts as { stepOrder?: unknown }).stepOrder
  if (order === undefined || order === 'strict' || order === 'any') return
  throw new UnknownOptionError(`captureProtocol: stepOrder must be 'strict' or 'any' (got ${describeValue(order)}).`)
}




function assertResultsOption(opts: CaptureProtocolOpts): void {
  const mode = (opts as { results?: unknown }).results
  if (mode === undefined) return
  if (mode !== 'fetch' && mode !== 'skip') {
    throw new UnknownOptionError(`captureProtocol: results must be 'fetch' or 'skip' (got ${describeValue(mode)}).`)
  }
  if (mode === 'skip' && opts.triggerAnalysis !== false) {
    throw new UnknownOptionError(
      "captureProtocol: results: 'skip' needs triggerAnalysis: false — without reading /results the capture cannot wait " +
      'for an interpretation. Pass triggerAnalysis: false, or drop results.',
    )
  }
}




function assertTranscribeOption(opts: CaptureProtocolOpts): void {
  const value = (opts as { transcribe?: unknown }).transcribe
  if (value === undefined || value === false) return
  throw new UnknownOptionError(
    `captureProtocol: transcribe accepts only false (this capture without the microphone or transcription); got ` +
    `${describeValue(value)}. The transcription is configured on the client: createProtocolClient({ transcribe }).`,
  )
}



function describeValue(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return `a value of type ${typeof value}`
  }
}


function assertInterpretationOption(opts: CaptureProtocolOpts): void {
  const mode = opts.interpretation
  if (mode === undefined) return
  if (mode !== 'engine' && mode !== 'stream') {
    throw new UnknownOptionError(`captureProtocol: interpretation must be 'engine' or 'stream' (got ${JSON.stringify(mode)}).`)
  }
  if (opts.triggerAnalysis === false) {
    throw new UnknownOptionError(
      'captureProtocol: interpretation has no effect with triggerAnalysis: false — no interpretation is generated ' +
      'for this capture. Drop one of the two.',
    )
  }
}






export function assertLiveOnlyOptionsInRecordMode(opts: CaptureProtocolOpts): void {
  
  
  if (opts.transcribe !== undefined) {
    throw new UnknownOptionError(
      'captureProtocol: "transcribe" works only in a live capture — a recording transcribes nothing on the device; ' +
      'its transcription is decided when it is processed.',
    )
  }
  
  if (opts.interpretation !== undefined) {
    throw new UnknownOptionError(
      'captureProtocol: "interpretation" works only in a live capture — a recording is interpreted by the Engine ' +
      'when it is processed.',
    )
  }
  
  if (opts.results !== undefined) {
    throw new UnknownOptionError(
      'captureProtocol: "results" works only in a live capture — a recording is closed and read when it is processed.',
    )
  }
  
  if (opts.stepOrder !== undefined) {
    throw new UnknownOptionError(
      'captureProtocol: "stepOrder" works only in a live capture for now — a recording follows the plan\'s order; ' +
      'the record mode will support it later.',
    )
  }
  
  for (const key of ['qualityFlags', 'onQualityFlags'] as const) {
    if (opts[key] !== undefined) {
      throw new UnknownOptionError(
        `captureProtocol: "${key}" works only in a live capture — a recording is processed later, with nobody in front of it.`,
      )
    }
  }
  if (opts.gaze === undefined) return
  throw new UnknownOptionError(
    'captureProtocol: "gaze" works only in a live capture — a recording is processed later, with no ' +
    'screen to calibrate against.',
  )
}







export interface RecordingOptions {
  videoBitsPerSecond?: number
  prerollMs?: number
  postrollMs?: number
  reserve?: boolean
  handheld?: boolean
  maxFps?: number
}

export type RecordingSeams = Partial<Pick<RecordingDeps, 'getUserMedia' | 'recorderFactory' | 'chunkStore' | 'orientation' | 'now' | 'sleep' | 'doc' | 'lateChunkGraceMs' | 'ioTimeoutMs' | 'signal' | '_startup'>>





const RECORDING_OPTIONS: Record<keyof RecordingOptions, true> = {
  videoBitsPerSecond: true, prerollMs: true, postrollMs: true, reserve: true, handheld: true, maxFps: true,
}




export const MIN_VIDEO_BITRATE = 1
export const MAX_VIDEO_BITRATE = 50_000_000


export const MIN_RECORDING_FPS = 1
export const MAX_RECORDING_FPS = 120
export function assertValidRecordingOptions(rec: unknown, factory = 'createProtocolClient'): void {
  if (rec === undefined) return
  if (typeof rec !== 'object' || rec === null || Array.isArray(rec)) {
    throw new UnknownOptionError(`${factory}: recording must be an object (got ${rec === null ? 'null' : Array.isArray(rec) ? 'an array' : typeof rec})`)
  }
  for (const [key, value] of Object.entries(rec)) {
    if (!owns(RECORDING_OPTIONS, key)) {
      throw new UnknownOptionError(
        `${factory}: recording has an unknown option "${key}". Valid options: ${Object.keys(RECORDING_OPTIONS).join(', ')}.`,
      )
    }
    if (value === undefined) continue
    if (key === 'reserve' || key === 'handheld') {
      if (typeof value !== 'boolean') {
        throw new UnknownOptionError(`${factory}: recording.${key} must be a boolean (got ${JSON.stringify(value)})`)
      }
    } else if (key === 'maxFps') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN_RECORDING_FPS || value > MAX_RECORDING_FPS) {
        throw new UnknownOptionError(`${factory}: recording.maxFps must be a number of frames per second from ${MIN_RECORDING_FPS} to ${MAX_RECORDING_FPS} (got ${JSON.stringify(value)})`)
      }
    } else if (key === 'videoBitsPerSecond') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_VIDEO_BITRATE || value > MAX_VIDEO_BITRATE) {
        throw new UnknownOptionError(
          `${factory}: recording.videoBitsPerSecond must be a whole number of bits per second from ${MIN_VIDEO_BITRATE} to ${MAX_VIDEO_BITRATE} (got ${JSON.stringify(value)})`)
      }
    } else if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new UnknownOptionError(`${factory}: recording.${key} must be a finite number of at least 0 (got ${JSON.stringify(value)})`)
    }
  }
}

export function assertAnalyzeTimeout(analyzeTimeoutMs: number | undefined, factory = 'createProtocolClient'): void {
  if (analyzeTimeoutMs != null && analyzeTimeoutMs < 180_000) {
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    throw new Error(
      `${factory}: analyzeTimeoutMs must be at least 180000 (got ${analyzeTimeoutMs}). ` +
      "A successful /analyze can take ~120 s end to end, most of it the interpretation's own " +
      "generation against the interpretation service's own ceiling, and there is no lever on this side of it. A " +
      'shorter value does not complete more analyses (the SDK cannot rescue an analysis the interpretation service ' +
      'already gave up on); it only means the SDK gives up before the layers that can explain why, turning a ' +
      "diagnosable timeout into an anonymous one.",
    )
  }
}



export function resolveEngineTarget(config: { baseUrl?: string; taxonomy?: Taxonomy2; tenant?: TenantConfig }): {
  baseUrl: string | undefined; taxonomy: Taxonomy2 | undefined; subcontextByMechanic: Record<string, string> | undefined
} {
  return {
    baseUrl: config.baseUrl ?? config.tenant?.engineBaseUrl,
    taxonomy: config.taxonomy ?? (config.tenant ? resolveTaxonomy(config.tenant) : undefined),
    subcontextByMechanic: config.tenant?.taxonomy.subcontextByMechanic,
  }
}




export function sweepRecordingsAtConstruction(seams: RecordingSeams | undefined, onWarning?: (w: ProtocolWarningEvent) => void): void {
  const store: ChunkStore = seams?.chunkStore ?? openChunkStore().store
  void sweepExpiredBounded(store, { nowMs: Date.now(), timeoutMs: seams?.ioTimeoutMs ?? IO_TIMEOUT_MS, onWarning })
}




export function startupLanguageContext(transcribeLanguage: string | null | undefined) {
  return {
    transcribeLanguage,
    navigatorLanguage: typeof navigator !== 'undefined' ? navigator.language : undefined,
  }
}




export function recordingDeps(
  config: {
    recording?: RecordingOptions; _recording?: RecordingSeams
    onWarning?: (w: ProtocolWarningEvent) => void; onError?: (e: ProtocolError) => void
    onRecording?: RecordingDeps['onRecording']
    stepDurations?: RecordingDeps['stepDurations']
    
    startup?: RecordingDeps['startup']; onStartupStage?: RecordingDeps['onStartupStage']
  },
  transport: Engine2Transport, taxonomy: Taxonomy2, subcontextByMechanic: Record<string, string> | undefined,
): RecordingDeps {
  return {
    transport, taxonomy, subcontextByMechanic, sdkVersion: SDK_VERSION,
    videoBitsPerSecond: config.recording?.videoBitsPerSecond,
    prerollMs: config.recording?.prerollMs,
    postrollMs: config.recording?.postrollMs,
    reserve: config.recording?.reserve,
    handheld: config.recording?.handheld,
    maxFps: config.recording?.maxFps,
    stepDurations: config.stepDurations,
    onWarning: config.onWarning, onError: config.onError, onRecording: config.onRecording,
    
    
    onStartupStage: config.onStartupStage,
    startup: config.startup ?? resolveStartup(undefined, {
      transcribeLanguage: undefined,
      navigatorLanguage: typeof navigator !== 'undefined' ? navigator.language : undefined,
    }),
    ...config._recording,
  }
}




export function recordingPrepareDeps(
  config: { onWarning?: (w: ProtocolWarningEvent) => void; onStartupStage?: RecordingPrepareDeps['onStartupStage']; _recording?: RecordingSeams },
  startup: ResolvedStartup,
): RecordingPrepareDeps {
  const factory = config._recording?.recorderFactory
  return {
    startup, onStartupStage: config.onStartupStage, onWarning: config.onWarning,
    canRecordMp4: () => { try { pickMime(factory); return true } catch { return false } },
    now: () => Date.now(), wallNow: () => Date.now(),
    ...(config._recording?._startup ? { seams: config._recording._startup } : {}),
  }
}


export function withRecordingExtras(wrapped: WrappedHandle<RecordingSessionHandle>, session: RecordingSessionHandle): RecordingSessionHandle {
  return Object.assign(wrapped, {
    trackStimulus: session.trackStimulus,
    result: session.result,
  })
}

type ReadMethods = Pick<ProtocolClientHandle, 'retrieveResults' | 'analyze' | 'getBaselineInfo' | 'getProtocolState'>



export function readMethods(
  transport: Engine2Transport,
  config: { analyzeTimeoutMs?: number; onWarning?: (w: ProtocolWarningEvent) => void },
): ReadMethods {
  return {
    
    
    async retrieveResults(up, pm) {
      const raw = await transport.getResults(up, pm)
      const { hcis, hcisByStep, frameCount } = parseResults(raw)
      return { hcis, hcisByStep, frameCount, raw }
    },

    
    
    
    
    
    
    
    async analyze(up, pm) {
      const a = await transport.analyze(up, pm, config.analyzeTimeoutMs ?? 280_000)
      
      
      
      
      
      
      
      
      
      
      
      
      if (!a.ok) {
        
        
        
        
        
        
        const got = a.status === 409 ? conflictFrom(a.output) : null
        if (got) {
          
          
          for (const code of got.warnings) {
            config.onWarning?.({ code, message: `409 ${got.error.reason}: ${code}` })
          }
          throw got.error
        }
        throw new HttpError(a.status, `POST /analyze → ${a.status}`, a.output)
      }
      
      
      const inProgress = readAnalysisInProgress(a.status, a.output, a.retryAfterMs ?? null)
      if (inProgress) {
        return { interpretation: null, fromCache: null, raw: a.output, inProgress: true, retryAfterMs: inProgress.retryAfterMs }
      }
      const out = (a.output && typeof a.output === 'object' ? a.output : {}) as Record<string, unknown>
      const payload = (out.payload && typeof out.payload === 'object' ? out.payload : out) as Record<string, unknown>
      const interpretation = typeof payload.interpretation === 'string' ? payload.interpretation : null
      
      
      
      
      const { errors, warnings } = inspectMetadata(payload.metadata)
      for (const w of warnings) config.onWarning?.(w)
      if (errors.some((e) => e.code === 'E_ANALYSIS_FAILED')) {
        throw new AnalysisFailedError(
          'the analysis came back with metadata.status other than "complete": the interpretation is ' +
          'a non-LLM template and must not be shown as the user\'s report. The payload\'s own root ' +
          '`warnings` field carries the reason.',
          a.output,
        )
      }
      
      
      return {
        interpretation, fromCache: typeof out.from_cache === 'boolean' ? out.from_cache : null, raw: a.output,
        inProgress: false, retryAfterMs: null,
      }
    },

    getBaselineInfo: (userId: string) => transport.getBaseline(userId),

    
    
    
    
    
    
    
    
    
    
    
    
    
    async getProtocolState(userProtocolId: string): Promise<ProtocolState> {
      const up = userProtocolId
      const protocol = await transport.getProtocol(up)

      const positions: PositionState[] = protocol.mechanics
        .slice()
        
        
        
        .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
        .map((m) => ({
          protocolMechanicId: m.protocolMechanicId,
          position: m.order,
          mechanicName: m.mechanicName,
          completed: m.completed,
        }))
      const total = positions.length
      const completedCount = positions.filter((p) => p.completed).length
      
      
      const allPositionsDone = total > 0 && completedCount === total

      const next = protocol.nextProtocolMechanic
        ? {
            protocolMechanicId: protocol.nextProtocolMechanic.protocolMechanicId,
            mechanicName: protocol.nextProtocolMechanic.mechanicName,
            position: protocol.nextProtocolMechanic.order,
          }
        : null

      let cadenceSeconds: number | null = null
      let lastCompletedAt: Date | null = null
      let openAttemptSince: Date | null = null
      
      
      
      
      
      
      
      
      
      let anchorUnknown = false
      let lookupFailed = false

      if (next) {
        try {
          const plan = await transport.getPlan(up, next.protocolMechanicId)
          cadenceSeconds = plan.timeBetweenSessionsSeconds

          
          
          
          const anchor = await resolveCadenceAnchor(transport, up, positions, next.position)
          lastCompletedAt = anchor.lastCompletedAt
          openAttemptSince = anchor.openAttemptSince
          anchorUnknown = anchor.unknown
        } catch {
          
          
          
          
          
          lookupFailed = true
        }
      }

      const availability: Availability = allPositionsDone
        ? { canCapture: false, reason: 'complete' }
        : lookupFailed || (anchorUnknown && !!cadenceSeconds)
          ? { canCapture: false, reason: 'cadence-unknown' }
          : computeAvailability({
              cadenceSeconds, lastCompletedAt, openAttemptSince, allPositionsDone,
              now: transport.lastServerDate,
            })

      return {
        next,
        availability,
        positions,
        progress: { completed: completedCount, total },
        
        
        baselineWarning: protocol.baselineWarning?.message ?? null,
        asOf: transport.lastServerDate,
      }
    },
  }
}














export function mergeTranscribeConfig(
  configured: TranscribeConfig | false | undefined,
  tenantConfigured: TranscribeConfig | false | undefined,
): TranscribeConfig | null {
  if (configured === false) return null
  if (configured == null) {
    return (tenantConfigured === false || tenantConfigured == null) ? null : tenantConfigured
  }
  return tenantConfigured ? { ...tenantConfigured, ...configured } : configured
}
