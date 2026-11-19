/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */















import { NO_STT_DIAGNOSTICS } from './stt'
import { raceDeadline } from './startup/race'
import { KODEC_DEFAULT_STALL_MS } from './startup/tracker'
import { kodecSpeechOptions } from './kodecLoadOptions'
import type { SttDelta, SttDiagnostics, SttProvider, SttResult, SttUtterance, TranscribeConfig } from './stt'




export interface KodecSttTarget {
  enableLocalTranscription(options?: Record<string, unknown>): Promise<boolean>
  disableLocalTranscription(): Promise<void>
  pauseLocalTranscription(): void
  resumeLocalTranscription(): void
  flushLocalTranscription(opts?: { timeoutMs?: number }): Promise<void>
  takeTranscriptDelta(): {
    text: string; startMs: number | null; endMs: number | null; spokenMs: number
    
    
    items?: SttUtterance[]
  } | null
  sessionSpeech(opts?: { consume?: boolean }): {
    language: string | null; text: string; spokenMs: number
    startMsEpoch: number | null; endMsEpoch: number | null
  } | null
  
  
  
  
  
  
  
  
  
  
  
  
  readonly captureQuality?: { fps: number | null }
  readonly models?: { face?: boolean; hands?: boolean; body?: boolean }
  readonly transcriptionCutBy?: unknown
  
  
  
  readonly transcriptionLoad?: {
    outcome: 'done' | 'failed' | 'skipped' | null
    stage: 'face-model' | 'vision-runtime' | 'face-asset' | 'vision-create'
      | 'stt-library' | 'stt-weights' | 'stt-runtime' | 'stt-session' | 'vad' | null
    reason: 'timeout' | 'aborted' | 'network' | 'error' | 'needs-worker' | 'integrity' | null
    ms: number | null
  } | null
  
  
  
  
  
  
  
  
  
  readonly transcriptionStats?: {
    transcriber: {
      emitted: number; discardedRepetitionLoop: number; lostOnClose: number
      discardedEmpty: number; discardedLowConfidence: number; discardedBySilero: number
      discardedAnnotationOnly: number
      
      confidenceMeasured: number; confidenceUnmeasurable: number
      
      inferenceErrors?: number
      
      
      
      retriedSplit?: number
      recoveredMs?: number
    } | null
    
    
    
    
    
    
    
    
    vad: Record<string, number> | null
    
    
    modelLoad: {
      ms: number | null; importMs: number | null; sessionMs: number | null
      files: number; bytesLoaded: number | null; totalKnown: boolean | null
      
      
      prepared?: boolean
    } | null
    
    
    usesWorker: boolean
    workerFailedBecause: string | null
    workerBlockedByCsp: boolean
    
    
    confidenceFilter: 'active' | 'inoperative' | 'off'
    sileroReady: boolean
    
    pending: number | null
  }
}


export interface KodecSttHost {
  
  
  
  readonly kodec: KodecSttTarget | null
  
  readonly mediaStream: MediaStream | null
}






export class KodecSttRefused extends Error {
  
  
  /** @internal */ readonly fromPrecheck: boolean
  constructor(detail: unknown)
  /** @internal */ constructor(detail: unknown, opts: { fromPrecheck: boolean })
  constructor(readonly detail: unknown, opts?: { fromPrecheck: boolean }) {
    super(`kodec refused to transcribe: ${JSON.stringify(detail ?? null)}`)
    this.name = 'KodecSttRefused'
    this.fromPrecheck = opts?.fromPrecheck === true
  }
}


function precheckRefusal(blocker: unknown): KodecSttRefused {
  return new KodecSttRefused(blocker, { fromPrecheck: true })
}














export const STT_BLOCKERS = [
  'no-webgpu', 'ladder-exhausted', 'video-cost-veto',
  'no-memory-to-learn', 'dtype-required',
] as const
export type SttBlocker = (typeof STT_BLOCKERS)[number]








/**
 * The blocker behind a failed STT start, or `undefined` when there is not one to report. Reported:
 * a `detail` that is one of {@link STT_BLOCKERS}, or a `detail` that is kodec's `TranscriptionCut`
 * with `when: 'at-the-gate'` and one of them as its `reason`. Any other error gives `undefined`.
 */
export function sttBlockerOf(e: unknown): SttBlocker | undefined {
  const d = (e as { detail?: unknown } | null)?.detail
  const isBlocker = (v: unknown): v is SttBlocker => typeof v === 'string' && (STT_BLOCKERS as readonly string[]).includes(v)
  if (isBlocker(d)) return d
  if (d !== null && typeof d === 'object') {
    const cut = d as { when?: unknown; reason?: unknown }
    if (cut.when === 'at-the-gate' && isBlocker(cut.reason)) return cut.reason
  }
  return undefined
}










export interface SttRuntimeMissing {
  code: 'stt-runtime-missing'
  url: string | null
  status: number | null
  variant: 'jspi' | 'plain' | null
  wasmPaths: string | null
}

export function sttRuntimeMissingOf(e: unknown): SttRuntimeMissing | null {
  if (e === null || typeof e !== 'object') return null
  const r = e as Record<string, unknown>
  if (r.code !== 'stt-runtime-missing') return null
  return {
    code: 'stt-runtime-missing',
    url: typeof r.url === 'string' ? r.url : null,
    status: typeof r.status === 'number' ? r.status : null,
    variant: r.variant === 'jspi' || r.variant === 'plain' ? r.variant : null,
    wasmPaths: typeof r.wasmPaths === 'string' ? r.wasmPaths : null,
  }
}





export function sttIntegrityFailed(e: unknown): boolean {
  return e !== null && typeof e === 'object' && (e as { reason?: unknown }).reason === 'integrity'
}

export interface KodecSttOptions {
  
  
  
  
  
  
  
  
  
  enable?: Record<string, unknown>
  
  
  
  flushTimeoutMs?: number
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  canTranscribe?: (opts?: Record<string, unknown>) => Promise<{ possible: boolean; blocker?: string | null }>
  
  
  awaitVideoProof?: (k: KodecSttTarget) => Promise<void>
  
  
  
  
  
  
  /** The speech cap in ms, counted from `start()` (`totalMs`, `null` = none), the stall threshold (`stallMs`, `null` = the model loader's default) and a `signal` that cuts the load; without it, `start()` has no cap of its own. */
  limits?: { totalMs: number | null; stallMs: number | null; signal?: AbortSignal }
  /** @internal */ _now?: () => number
}



const MAX_TIMEOUT_MS = 2_147_483_647



export class SpeechTimeout extends Error {
  constructor(totalMs: number) {
    super(`STT unavailable: the speech model did not finish loading within ${totalMs} ms; the capture continues `
      + 'without transcription. The download may keep going in the background.')
    this.name = 'SpeechTimeout'
  }
}



export function sttStallMsInForce(stt: SttProvider): number {
  const ms = stt instanceof KodecSttProvider ? stt.stallMs : null
  return ms === null ? KODEC_DEFAULT_STALL_MS : Math.min(ms, MAX_TIMEOUT_MS)
}

class KodecSttProvider implements SttProvider {
  /** @internal */
  get stallMs(): number | null { return this.opts.limits?.stallMs ?? null }
  
  
   
  get ownsLoadClock(): boolean { return this.opts.limits !== undefined }
  private target: KodecSttTarget | null = null
  
  
  
  private cachedSpeech: ReturnType<KodecSttTarget['sessionSpeech']> | undefined
  
  
  
  private cachedDiagnostics: SttDiagnostics | undefined

  constructor(
    private readonly host: KodecSttHost,
    private readonly cfg: TranscribeConfig,
    private readonly opts: KodecSttOptions,
  ) {}

  
  
  async start(_audio?: MediaStream): Promise<void> {
    const k = this.host.kodec
    if (!k) throw new Error('kodec is not running: start the capture before enabling transcription')
    
    
    
    
    
    
    
    
    if ((this.host.mediaStream?.getAudioTracks().length ?? 0) === 0) {
      throw new Error(
        'the capture source has no audio track, so there is nothing to transcribe and this capture goes on without ' +
        'transcription: use a source with sound (a video whose file has audio, or a stream with an audio track) or set ' +
        '`transcribe: false`',
      )
    }
    
    
    
    const now = this.opts._now ?? (() => performance.now())
    const startedAt = now()
    const totalMs = this.opts.limits?.totalMs ?? null
    await raceDeadline(this.beforeEnable(k), totalMs, () => new SpeechTimeout(totalMs ?? 0))
    const limits: { signal?: AbortSignal; timeoutMs?: number; stallMs?: number } = {}
    if (this.opts.limits?.signal) limits.signal = this.opts.limits.signal
    if (totalMs !== null) {
      const left = totalMs - (now() - startedAt)
      
      if (left <= 0) throw new SpeechTimeout(totalMs)
      limits.timeoutMs = Math.min(left, MAX_TIMEOUT_MS)
    }
    if (this.opts.limits?.stallMs != null) limits.stallMs = Math.min(this.opts.limits.stallMs, MAX_TIMEOUT_MS)
    const ok = await k.enableLocalTranscription({ ...this.enableOptions(), ...limits })
    if (!ok) {
      
      
      const load = k.transcriptionLoad
      if (load?.outcome === 'failed' && load.reason === 'timeout' && totalMs !== null) throw new SpeechTimeout(totalMs)
      
      
      
      
      
      
      throw new KodecSttRefused(load?.outcome === 'failed' && (load.reason === 'aborted' || load.reason === 'needs-worker') ? load : k.transcriptionCutBy)
    }
    this.target = k
  }

  
  private async beforeEnable(k: KodecSttTarget): Promise<void> {
    
    
    if (this.opts.awaitVideoProof) await this.opts.awaitVideoProof(k)
    
    
    
    if (this.opts.canTranscribe) {
      
      
      
      
      
      
      
      
      
      
      
      const verdict = await this.opts.canTranscribe({
        ...(this.cfg.model ? { model: this.cfg.model } : {}),
        ...(this.cfg.dtype !== undefined ? { dtype: this.cfg.dtype } : {}),
        ...(this.cfg.device !== undefined ? { device: this.cfg.device } : {}),
        ...(this.cfg.allowWasmWorker !== undefined ? { allowWasmWorker: this.cfg.allowWasmWorker } : {}),
        ...(this.cfg.selfHost?.wasmPaths ? { wasmPaths: this.cfg.selfHost.wasmPaths } : {}),
        
        
        ...(k.captureQuality?.fps != null ? { fps: k.captureQuality.fps } : {}),
        ...(k.models ? { models: k.models } : {}),
        ...(this.opts.enable ?? {}),
      })
      if (!verdict.possible) throw precheckRefusal(verdict.blocker)
    }
  }

  
  
  private enableOptions(): Record<string, unknown> {
    return kodecSpeechOptions(this.cfg, this.opts.enable)
  }

  
  
  
  
  pause(): void { this.muestreaWorker(); this.target?.pauseLocalTranscription() }
  resume(): void { this.muestreaWorker(); this.target?.resumeLocalTranscription() }

  async flush(): Promise<void> {
    await this.target?.flushLocalTranscription(
      this.opts.flushTimeoutMs != null ? { timeoutMs: this.opts.flushTimeoutMs } : undefined,
    )
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  private ultimoUsesWorkerVivo: boolean | null = null

  private muestreaWorker(): void {
    const v = this.target?.transcriptionStats?.usesWorker
    if (typeof v === 'boolean') this.ultimoUsesWorkerVivo = v
  }

  takeDelta(): SttDelta | null {
    
    this.muestreaWorker()
    const d = this.target?.takeTranscriptDelta()
    if (!d || !d.text) return null
    
    
    
    
    
    
    
    
    
    
    
    return {
      text: d.text, startMs: d.startMs, endMs: d.endMs, spokenMs: d.spokenMs,
      
      
      
      
      
      
      
      
      
      
      
      
      ...(d.items ? { items: d.items.map((it) => ({
        ...it,
        closedBy: it.closedBy ?? null,
        retried: typeof it.retried === 'boolean' ? it.retried : null,
      })) } : {}),
    }
  }

  
  
  
  
  
  
  
  result(): SttResult {
    const s = this.target ? this.target.sessionSpeech({ consume: false }) : this.cachedSpeech
    
    
    
    
    
    
    
    
    
    return {
      language: s?.language ?? this.cfg.language ?? null,
      accuracy: null,   
      text: s?.text ?? '',
      list: [],         
      ...(s?.startMsEpoch != null && s?.endMsEpoch != null
        ? { startMs: s.startMsEpoch, endMs: s.endMsEpoch }
        : {}),
      ...(s ? { spokenMs: s.spokenMs } : {}),
    }
  }

  
  
  
  
  
  
  diagnostics(): SttDiagnostics {
    const base = this.target ? diagnosticsFrom(this.target) : (this.cachedDiagnostics ?? NO_STT_DIAGNOSTICS)
    return this.ultimoUsesWorkerVivo === null ? base : { ...base, usesWorker: this.ultimoUsesWorkerVivo }
  }

  async stop(): Promise<void> {
    const t = this.target
    if (!t) return                       
    await this.flush()                   
    this.cachedSpeech = t.sessionSpeech({ consume: true }) ?? undefined
    
    
    
    
    
    this.cachedDiagnostics = diagnosticsFrom(t)
    
    await t.disableLocalTranscription()
    this.target = null
  }

  
  
  
  
  
  dispose(): void { this.target = null }
}



function diagnosticsFrom(t: KodecSttTarget): SttDiagnostics {
  const all = t.transcriptionStats
  const stats = all?.transcriber
  return {
    cutBy: t.transcriptionCutBy ?? null,
    emitted: stats?.emitted ?? null,
    discardedRepetitionLoop: stats?.discardedRepetitionLoop ?? null,
    lostOnClose: stats?.lostOnClose ?? null,
    
    
    discardedEmpty: stats?.discardedEmpty ?? null,
    discardedLowConfidence: stats?.discardedLowConfidence ?? null,
    discardedBySilero: stats?.discardedBySilero ?? null,
    discardedAnnotationOnly: stats?.discardedAnnotationOnly ?? null,
    confidenceMeasured: stats?.confidenceMeasured ?? null,
    confidenceUnmeasurable: stats?.confidenceUnmeasurable ?? null,
    inferenceErrors: stats?.inferenceErrors ?? null,
    
    retriedSplit: stats?.retriedSplit ?? null,
    recoveredMs: stats?.recoveredMs ?? null,
    
    
    
    
    vad: all?.vad ?? null,
    modelLoad: all?.modelLoad ?? null,
    usesWorker: all?.usesWorker ?? null,
    workerFailedBecause: all?.workerFailedBecause ?? null,
    workerBlockedByCsp: all?.workerBlockedByCsp ?? null,
    confidenceFilter: all?.confidenceFilter ?? null,
    pending: all?.pending ?? null,
  }
}









export function makeKodecStt(
  host: KodecSttHost,
  opts: KodecSttOptions = {},
): (cfg: TranscribeConfig) => SttProvider {
  return (cfg) => new KodecSttProvider(host, cfg, opts)
}
