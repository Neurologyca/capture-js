/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */

import type { ReplayReport, SessionReport } from '../sessionReport'
import type { ManifestStep, RecordingManifest } from '../recording/manifest'
import { classifyBrowser, classifyOs, normalizeTrack, type SessionDevice } from '../device'

export interface ReplayBuildInputs {
  sentByStep: Map<number, number>
  transcription: ReplayReport['transcription']
  totalMs: number
  origin: ReplayReport['origin']
}


export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]
}

type StepCounts = { fed: number; kodecNull: number; poseless: number; startDeltaMs: number | null; endDeltaMs: number | null }

export class ReplayStats {
  private readonly perStep = new Map<number, StepCounts>()
  private readonly costs: number[] = []
  private outsideFed = 0
  private outsideNull = 0
  constructor(private readonly steps: ManifestStep[]) {
    for (const s of steps) this.perStep.set(s.order, { fed: 0, kodecNull: 0, poseless: 0, startDeltaMs: null, endDeltaMs: null })
  }
  
  
  
  noteFed(order: number | null, kodecMs: number, outcome: 'posed' | 'poseless' | 'null'): void {
    const c = order == null ? null : this.perStep.get(order)
    if (order != null && !c) throw new RangeError(`ReplayStats.noteFed: step order ${order} is not in the manifest (${[...this.perStep.keys()].join(', ')})`)
    this.costs.push(kodecMs)
    if (!c) {
      this.outsideFed++
      if (outcome === 'null') this.outsideNull++
      return
    }
    c.fed++
    if (outcome === 'null') c.kodecNull++
    if (outcome === 'poseless') c.poseless++
  }
  noteStart(order: number, mediaMs: number): void {
    const s = this.steps.find((x) => x.order === order); const c = this.perStep.get(order)
    if (s && c) c.startDeltaMs = mediaMs - s.startMediaMs
  }
  noteEnd(order: number, mediaMs: number): void {
    const s = this.steps.find((x) => x.order === order); const c = this.perStep.get(order)
    if (s && c) c.endDeltaMs = mediaMs - s.endMediaMs
  }
  build(x: ReplayBuildInputs): ReplayReport {
    const sorted = [...this.costs].sort((a, b) => a - b)
    return {
      steps: this.steps.map((s) => {
        const c = this.perStep.get(s.order)!
        return { order: s.order, fed: c.fed, sent: x.sentByStep.get(s.order) ?? 0, kodecNull: c.kodecNull, poseless: c.poseless, startDeltaMs: c.startDeltaMs, endDeltaMs: c.endDeltaMs }
      }),
      outsideSteps: { fed: this.outsideFed, kodecNull: this.outsideNull },
      transcription: x.transcription,
      cost: { kodecMsP50: percentile(sorted, 50), kodecMsP95: percentile(sorted, 95), totalMs: x.totalMs },
      origin: x.origin,
    }
  }
}









export function finalizeReplayReport(report: SessionReport, replay: ReplayReport, manifest: RecordingManifest): SessionReport {
  return {
    ...report,
    clock: null,
    hiddenMs: null,
    speech: report.speech ? { ...report.speech, maxArrivalLagMs: null, outsideSession: null } : null,
    device: replayDevice(manifest),
    replay,
  }
}







function replayDevice(m: RecordingManifest): SessionDevice {
  const ua = typeof m.client?.userAgent === 'string' ? m.client.userAgent : ''
  const handheld = m.client?.handheld ?? null
  const os = classifyOs(ua)
  const raw: unknown = m.client?.input
  const input = raw === 'camera' || raw === 'stream' || raw === 'video' ? raw : null
  return {
    handheld,
    os: os === 'macos' && handheld === true ? 'ipados' : os,
    browser: classifyBrowser(ua),
    input,
    track: normalizeTrack({ width: m.orientation.trackWidth, height: m.orientation.trackHeight, frameRate: m.recorder.frameRate, facingMode: m.orientation.facingMode }, input),
  }
}
