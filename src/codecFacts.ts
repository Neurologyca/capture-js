/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




































export interface TranscriptionSetup {
  backend: string | null
  model: string | null
  
  language: string | null
  
  
  
  
  
  languageSource: string | null
  
  dtype: string | null
  
  artifact: string | null
  
  
  
  usesWorker: boolean | null
  
  
  sileroReady: boolean | null
  
  
  deviceFellBackFrom: string | null
  
  modelReason: string | null
  diarization: boolean | null
  
  
  
  
  
  
  
  
  provisionalVetoLifted: Readonly<Record<string, unknown>> | null
}



export interface CaptureQualitySummary {
  
  
  fps: number | null
  
  
  
  
  
  minFps: number | null
  maxFps: number | null
  
  
  windows: number
  
  
  delegate: string | null
  
  
  
  
  capture: string | null
  
  droppedTotal: number | null
}










export interface ModelDownload {
  
  files: number
  
  filesDone: number
  
  
  loadedBytes: number | null
  
  
  totalBytes: number | null
  
  
  
  totalKnown: boolean | null
}


export interface SpeechDiscarded {
  
  count: number
  
  
  
  audioMs: number | null
}




function pick(detail: unknown, key: string): unknown {
  return detail && typeof detail === 'object' ? (detail as Record<string, unknown>)[key] : undefined
}
function str(detail: unknown, key: string): string | null {
  const v = pick(detail, key)
  return typeof v === 'string' ? v : null
}
/** @internal */
export function num(detail: unknown, key: string): number | null {
  const v = pick(detail, key)
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
function bool(detail: unknown, key: string): boolean | null {
  const v = pick(detail, key)
  return typeof v === 'boolean' ? v : null
}
function record(detail: unknown, key: string): Readonly<Record<string, unknown>> | null {
  const v = pick(detail, key)
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : null
}





interface FileProgress {
  loaded: number | null
  total: number | null
  totalKnown: boolean | null
  status: string | null
}





export class CodecFacts {
  private setup: TranscriptionSetup | null = null
  private quality: CaptureQualitySummary | null = null
  private readonly files = new Map<string, FileProgress>()
  private antiStuckCount = 0
  
  private antiStuckMs: number | null = 0

  note(name: string, detail: unknown): void {
    if (name === 'local-transcription-enabled') this.noteSetup(detail)
    else if (name === 'capture-quality') this.noteQuality(detail)
    else if (name === 'model-progress') this.noteProgress(detail)
    else if (name === 'transcript-discarded') this.noteDiscard(detail)
  }

  
  
  
  
  private noteSetup(detail: unknown): void {
    this.setup = {
      backend: str(detail, 'backend'),
      model: str(detail, 'model'),
      language: str(detail, 'language'),
      languageSource: str(detail, 'languageSource'),
      dtype: str(detail, 'dtype'),
      artifact: str(detail, 'artifact'),
      usesWorker: bool(detail, 'usesWorker'),
      sileroReady: bool(detail, 'sileroReady'),
      deviceFellBackFrom: str(detail, 'deviceFellBackFrom'),
      modelReason: str(detail, 'modelReason'),
      diarization: bool(detail, 'diarization'),
      provisionalVetoLifted: record(detail, 'provisionalVetoLifted'),
    }
  }

  private noteQuality(detail: unknown): void {
    const fps = num(detail, 'fps')
    const prev = this.quality
    this.quality = {
      fps,
      
      
      minFps: fps == null ? (prev?.minFps ?? null) : Math.min(fps, prev?.minFps ?? fps),
      maxFps: fps == null ? (prev?.maxFps ?? null) : Math.max(fps, prev?.maxFps ?? fps),
      windows: (prev?.windows ?? 0) + 1,
      
      
      delegate: str(detail, 'delegate') ?? prev?.delegate ?? null,
      capture: str(detail, 'capture') ?? prev?.capture ?? null,
      droppedTotal: num(detail, 'droppedTotal') ?? prev?.droppedTotal ?? null,
    }
  }

  private noteProgress(detail: unknown): void {
    
    
    
    
    const key = str(detail, 'file') ?? ''
    this.files.set(key, {
      loaded: num(detail, 'loaded'),
      total: num(detail, 'total'),
      totalKnown: bool(detail, 'totalKnown'),
      status: str(detail, 'status'),
    })
  }

  
  private noteDiscard(detail: unknown): void {
    if (str(detail, 'reason') !== 'anti-stuck') return
    this.antiStuckCount++
    const ms = num(detail, 'discardedAudioMs')
    this.antiStuckMs = ms == null || this.antiStuckMs == null ? null : this.antiStuckMs + ms
  }

  transcriptionSetup(): TranscriptionSetup | null { return this.setup }

  
  
  
  
  speechDiscarded(): SpeechDiscarded | null {
    if (this.setup == null && this.antiStuckCount === 0) return null
    return { count: this.antiStuckCount, audioMs: this.antiStuckMs }
  }

  captureQuality(): CaptureQualitySummary | null { return this.quality }

  modelDownload(): ModelDownload | null {
    if (this.files.size === 0) return null
    const all = [...this.files.values()]
    const loaded = all.filter((f) => f.loaded != null)
    return {
      files: all.length,
      filesDone: all.filter((f) => f.status === 'done').length,
      loadedBytes: loaded.length > 0 ? loaded.reduce((s, f) => s + (f.loaded ?? 0), 0) : null,
      
      
      totalBytes: all.every((f) => f.total != null) ? all.reduce((s, f) => s + (f.total ?? 0), 0) : null,
      
      
      totalKnown: all.some((f) => f.totalKnown === false)
        ? false
        : (all.some((f) => f.totalKnown === true) ? true : null),
    }
  }
}
