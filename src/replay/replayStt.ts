/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




























import { stepShouldTranscribe } from '../engine2/protocolSession'
import { bestOverlap, type StepWindow } from '../speechAccumulator'
import { NO_STT_DIAGNOSTICS, type SttDelta, type SttProvider, type SttResult, type SttUtterance } from '../stt'
import type { ManifestStep } from '../recording/manifest'

export interface ReplaySegment { startMs: number; endMs: number; text: string }      
export interface ReplayTranscript { segments: ReplaySegment[]; model: string; language: string }
export interface ReplaySttCounts {
  assignedByStep: Record<string, number>
  discardedOutsideSteps: number
  discardedUntranscribed: number
  discardedDegenerate: number   
  discardedBlank: number        
  clipped: number
}

interface Placed { closesAtEpoch: number; item: Omit<SttUtterance, 'utteranceSeq'> }

export function createReplayStt(o: {
  transcript: ReplayTranscript; steps: ManifestStep[]; capturedAt: number; transcribeSteps?: string[]; windowsNow: () => number
}): { provider: SttProvider; counts(): ReplaySttCounts } {
  const windows: StepWindow[] = o.steps.map((s) => ({ step: s.order, startedMs: o.capturedAt + s.startMediaMs, endedMs: o.capturedAt + s.endMediaMs }))
  const counts: ReplaySttCounts = { assignedByStep: {}, discardedOutsideSteps: 0, discardedUntranscribed: 0, discardedDegenerate: 0, discardedBlank: 0, clipped: 0 }
  const placed: Placed[] = []
  for (const g of o.transcript.segments) {
    const text = g.text.trim()
    if (text === '') { counts.discardedBlank++; continue }
    if (!(g.endMs > g.startMs)) { counts.discardedDegenerate++; continue }
    const mid = (g.startMs + g.endMs) / 2
    const step = o.steps.find((s) => s.startMediaMs <= mid && mid < s.endMediaMs)
    if (!step) { counts.discardedOutsideSteps++; continue }
    if (!stepShouldTranscribe(o.transcribeSteps, step.type)) { counts.discardedUntranscribed++; continue }
    let startMs = o.capturedAt + g.startMs
    let endMs = o.capturedAt + g.endMs
    const w = windows.find((x) => x.step === step.order)!
    if (bestOverlap(startMs, endMs, windows) !== step.order) {
      startMs = Math.max(startMs, w.startedMs)
      endMs = Math.min(endMs, w.endedMs)
      counts.clipped++
    }
    counts.assignedByStep[String(step.order)] = (counts.assignedByStep[String(step.order)] ?? 0) + 1
    placed.push({
      closesAtEpoch: w.endedMs,
      item: { text, startMs, endMs, spokenMs: g.endMs - g.startMs, final: true, lang: o.transcript.language },
    })
  }
  
  
  
  
  placed.sort((a, b) => a.closesAtEpoch - b.closesAtEpoch || (a.item.startMs as number) - (b.item.startMs as number))
  const queue: SttUtterance[] = placed.map((p, i) => ({ ...p.item, utteranceSeq: i }))

  let next = 0
  const delivered: string[] = []
  const provider: SttProvider = {
    async start() {   },
    pause() {   },
    resume() {   },
    async flush() {   },
    takeDelta(): SttDelta | null {
      const now = o.windowsNow()
      const items: SttUtterance[] = []
      while (next < queue.length && placed[next].closesAtEpoch <= now) items.push(queue[next++])
      if (items.length === 0) return null
      for (const i of items) delivered.push(i.text)
      return {
        startMs: Math.min(...items.map((i) => i.startMs as number)),
        endMs: Math.max(...items.map((i) => i.endMs as number)),
        spokenMs: items.reduce((n, i) => n + i.spokenMs, 0),
        text: items.map((i) => i.text).join(' '),
        items,
      }
    },
    result(): SttResult { return { language: o.transcript.language, accuracy: null, text: delivered.join(' '), list: [] } },
    
    
    diagnostics() { return { ...NO_STT_DIAGNOSTICS, emitted: delivered.length } },
    async stop() {   },
    dispose() {   },
  }
  return { provider, counts: () => ({ ...counts, assignedByStep: { ...counts.assignedByStep } }) }
}
