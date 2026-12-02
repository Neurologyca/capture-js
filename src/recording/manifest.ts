/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





import { CAPTURE_ID_SHAPE } from '../engine2/captureId'










export const STEP_END_TOLERANCE_MS = 50

export interface ModeDecision {
  mode: 'live' | 'record'
  
  by: 'integrator'
  reason: string | null
  
  probeFps: number | null
}

export interface ManifestStep {
  order: number
  type: string
  startMediaMs: number
  endMediaMs: number
  mediaPid: string | null
  
  
  
  endedBy: 'timer' | 'gesture' | 'media' | 'cap' | 'source'
}

export interface StimulusSample {
  atMediaMs: number       
  stimulusTimeMs: number  
  event: string           
}

export interface RecordingManifest {
  version: 1
  captureId: string
  userProtocolId: string
  protocolMechanicId: string
  recordingStartedAtMs: number
  recordingStartedAtPrecisionMs: number
  prerollMs: number
  
  
  
  
  stopMediaMs: number
  serverClockSkewMs: number | null
  steps: ManifestStep[]
  orientation: { screenAngle: number | null; trackWidth: number | null; trackHeight: number | null; facingMode: 'user' | 'environment' | null }
  recorder: { mimeType: string; requestedVideoBitsPerSecond: number; width: number | null; height: number | null; frameRate: number | null }
  hidden: Array<{ atMediaMs: number; durationMs: number }>
  
  orientationChanges: Array<{ atMediaMs: number; angle: number | null }>
  
  
  
  
  audioGaps: Array<{ atMediaMs: number; durationMs: number | null; reason: 'ended' | 'muted' }>
  
  
  
  videoGaps: Array<{ atMediaMs: number; durationMs: number; reason: 'muted' }>
  stimulus: Array<{ order: number; samples: StimulusSample[] }>
  
  
  
  
  
  
  
  client: { sdkVersion: string; userAgent: string; handheld: boolean | null; modeDecision: ModeDecision; input?: 'camera' | 'stream' | 'video' }
  
  
  
  triggerAnalysis?: false
  
  
  
  
  interpreted?: false
}

const ZERO_MEANS_UNREAD: Array<[string, (m: RecordingManifest) => number | null]> = [
  ['orientation.trackWidth', (m) => m.orientation.trackWidth],
  ['orientation.trackHeight', (m) => m.orientation.trackHeight],
  ['recorder.width', (m) => m.recorder.width],
  ['recorder.height', (m) => m.recorder.height],
  ['recorder.frameRate', (m) => m.recorder.frameRate],
]



export function validateManifest(m: RecordingManifest, opts: { durationMs?: number | null } = {}): string[] {
  const problems: string[] = []
  
  
  
  if (typeof m.captureId !== 'string' || !CAPTURE_ID_SHAPE.test(m.captureId)) problems.push('captureId must be a uuid (8-4-4-4-12 hex)')
  if (typeof m.recordingStartedAtMs !== 'number' || !Number.isFinite(m.recordingStartedAtMs)) problems.push('recordingStartedAtMs must be a finite number (epoch ms)')
  if (m.serverClockSkewMs !== null && (typeof m.serverClockSkewMs !== 'number' || !Number.isFinite(m.serverClockSkewMs))) problems.push('serverClockSkewMs must be null or a finite number')
  if ('triggerAnalysis' in m && m.triggerAnalysis !== false) problems.push('triggerAnalysis must be false or absent')
  if ('interpreted' in m && m.interpreted !== false) problems.push('interpreted must be false or absent')
  if (m.interpreted === false && m.triggerAnalysis !== false) problems.push('interpreted: false needs triggerAnalysis: false')
  if (m.steps.length === 0) problems.push('manifest has no steps')
  for (let i = 0; i < m.steps.length; i++) {
    const s = m.steps[i]
    if (!(s.endMediaMs > s.startMediaMs)) problems.push(`step ${s.order}: endMediaMs must be greater than startMediaMs`)
    const prev = m.steps[i - 1]
    if (prev) {
      if (!(s.order > prev.order)) problems.push('steps are not in strictly increasing order')
      else if (s.startMediaMs < prev.endMediaMs) problems.push(`step ${s.order} starts before step ${prev.order} ends`)
    }
  }
  const first = m.steps[0]
  if (first && first.startMediaMs < m.prerollMs) {
    problems.push(`step ${first.order} starts inside the pre-roll (${first.startMediaMs} < ${m.prerollMs})`)
  }
  const last = m.steps[m.steps.length - 1]
  if (typeof m.stopMediaMs !== 'number' || !Number.isFinite(m.stopMediaMs)) problems.push('stopMediaMs must be a finite number')
  else {
    if (last && m.stopMediaMs < last.endMediaMs) problems.push(`stopMediaMs (${m.stopMediaMs}) is before step ${last.order} ends (${last.endMediaMs})`)
    if (m.stopMediaMs < m.prerollMs) problems.push(`stopMediaMs (${m.stopMediaMs}) is inside the pre-roll (${m.prerollMs})`)
    
    
    const stop = m.stopMediaMs
    const past = (at: unknown, dur: unknown) => typeof at === 'number' && at + (typeof dur === 'number' ? dur : 0) > stop
    const each = <T>(v: T[] | undefined, f: (x: T, i: number) => void) => { if (Array.isArray(v)) v.forEach(f) }
    each(m.hidden, (h, i) => { if (past(h.atMediaMs, h.durationMs)) problems.push(`hidden[${i}] ends past stopMediaMs (${stop})`) })
    each(m.audioGaps, (g, i) => { if (past(g.atMediaMs, g.durationMs)) problems.push(`audioGaps[${i}] ends past stopMediaMs (${stop})`) })
    each(m.videoGaps, (g, i) => { if (past(g.atMediaMs, g.durationMs)) problems.push(`videoGaps[${i}] ends past stopMediaMs (${stop})`) })
    each(m.orientationChanges, (c, i) => { if (past(c.atMediaMs, 0)) problems.push(`orientationChanges[${i}] is past stopMediaMs (${stop})`) })
    each(m.stimulus, (st, i) => each(st.samples, (x, j) => { if (past(x.atMediaMs, 0)) problems.push(`stimulus[${i}].samples[${j}] is past stopMediaMs (${stop})`) }))
  }
  
  
  
  
  
  
  
  
  if (opts.durationMs != null) {
    for (const s of m.steps) {
      if (s.startMediaMs > opts.durationMs) problems.push(`step ${s.order} starts at ${s.startMediaMs} ms, past the recording duration ${opts.durationMs} ms`)
      if (s.endMediaMs > opts.durationMs + STEP_END_TOLERANCE_MS) problems.push(`step ${s.order} ends at ${s.endMediaMs} ms, past the recording duration ${opts.durationMs} ms`)
    }
  }
  if (!Array.isArray(m.audioGaps)) problems.push('audioGaps must be an array')
  else {
    const nonNeg = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0
    m.audioGaps.forEach((g, i) => {
      if (!nonNeg(g.atMediaMs)) problems.push(`audioGaps[${i}]: atMediaMs must be a non-negative number`)
      if (g.durationMs !== null && !nonNeg(g.durationMs)) problems.push(`audioGaps[${i}]: durationMs must be null or a non-negative number`)
      if (g.reason !== 'ended' && g.reason !== 'muted') problems.push(`audioGaps[${i}]: reason must be "ended" or "muted"`)
      
      else if (g.reason === 'muted' && g.durationMs === null) problems.push(`audioGaps[${i}]: a "muted" gap must have a durationMs`)
      else if (g.reason === 'ended' && g.durationMs !== null) problems.push(`audioGaps[${i}]: an "ended" gap lasts to the end, so its durationMs must be null`)
      const prev = m.audioGaps[i - 1]
      
      if (prev && (prev.durationMs === null || g.atMediaMs < prev.atMediaMs + prev.durationMs)) {
        problems.push(`audioGaps[${i}] starts before audioGaps[${i - 1}] ends`)
      }
    })
  }
  if (!Array.isArray(m.videoGaps)) problems.push('videoGaps must be an array')
  else {
    const nonNeg = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0
    m.videoGaps.forEach((g, i) => {
      if (!nonNeg(g.atMediaMs)) problems.push(`videoGaps[${i}]: atMediaMs must be a non-negative number`)
      if (!nonNeg(g.durationMs)) problems.push(`videoGaps[${i}]: durationMs must be a non-negative number`)
      if (g.reason !== 'muted') problems.push(`videoGaps[${i}]: reason must be "muted"`)
      const prev = m.videoGaps[i - 1]
      if (prev && g.atMediaMs < prev.atMediaMs + prev.durationMs) problems.push(`videoGaps[${i}] starts before videoGaps[${i - 1}] ends`)
    })
  }
  const handheld = (m.client as { handheld?: unknown } | undefined)?.handheld
  if (handheld !== true && handheld !== false && handheld !== null) problems.push('client.handheld must be true, false or null')
  for (const [name, get] of ZERO_MEANS_UNREAD) {
    if (get(m) === 0) problems.push(`${name} is 0: an unread value must be null`)
  }
  return [...new Set(problems)]
}
