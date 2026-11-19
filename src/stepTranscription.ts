/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */









import { bestOverlap } from './speechAccumulator'
import type { StepItemCounts, StepWindow } from './speechAccumulator'




export interface StepTranscription {
  order: number
  type: string
  
  transcribed: boolean
  
  
  
  
  
  
  emitted: number | null
  
  
  spokenMs: number | null
  
  
  
  cutsMaxLength: number | null
  
  
  
  
  
  retriedSplit: number | null
  recoveredMs: number | null
  
  
  
  
  discarded: number | null
  
  
  discardedAntiStuckMs: number | null
  
  
  
  
  discardedMs: number | null
}




export interface DiscardContext {
  open: number | null
  openTranscribed: boolean
  lastEndedTranscribed: number | null
  windows: StepWindow[]
}

































export class StepDiscards {
  private readonly perStep = new Map<number, { count: number; antiStuckMs: number | null; discardedMs: number | null }>()

  
  
  
  
  note(detail: unknown, at: DiscardContext): { step: number; first: boolean } | null {
    const reason = field(detail, 'reason')
    const startMs = field(detail, 'startMs')
    const endMs = field(detail, 'endMs')
    const step = isMs(startMs) && isMs(endMs)
      ? bestOverlap(startMs, endMs, at.windows)
      : (at.open != null && at.openTranscribed ? at.open : at.lastEndedTranscribed)
    if (step == null) return null
    const prev = this.perStep.get(step)
    const cur = prev ?? { count: 0, antiStuckMs: 0, discardedMs: 0 }
    cur.count++
    const lost = reason === 'anti-stuck' ? field(detail, 'discardedAudioMs') : field(detail, 'spokenMs')
    if (reason === 'anti-stuck') {
      cur.antiStuckMs = isMs(lost) && cur.antiStuckMs != null ? cur.antiStuckMs + lost : null
    }
    cur.discardedMs = isMs(lost) && cur.discardedMs != null ? cur.discardedMs + lost : null
    this.perStep.set(step, cur)
    return { step, first: prev === undefined }
  }

  get(step: number): { count: number; antiStuckMs: number | null; discardedMs: number | null } | undefined {
    const v = this.perStep.get(step)
    return v ? { ...v } : undefined
  }

  get size(): number { return this.perStep.size }
}

function isMs(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function field(detail: unknown, key: string): unknown {
  return detail && typeof detail === 'object' ? (detail as Record<string, unknown>)[key] : undefined
}









export function composeStepsTranscription(
  steps: { order: number; type: string; transcribed: boolean }[],
  closed: ReadonlySet<number>,
  items: Map<number, StepItemCounts> | null,
  discards: StepDiscards,
  listening: boolean,
): StepTranscription[] {
  const counting = listening || discards.size > 0
  return steps.map(({ order, type, transcribed }) => {
    if (!transcribed) {
      return {
        order, type, transcribed, emitted: null, spokenMs: null, cutsMaxLength: null,
        retriedSplit: null, recoveredMs: null, discarded: null, discardedAntiStuckMs: null, discardedMs: null,
      }
    }
    const it = items == null || !closed.has(order)
      ? null
      : (items.get(order) ?? { emitted: 0, spokenMs: 0, cutsMaxLength: 0, retriedSplit: 0, recoveredMs: 0 })
    const d = discards.get(order) ?? (counting ? { count: 0, antiStuckMs: 0, discardedMs: 0 } : null)
    return {
      order, type, transcribed,
      emitted: it?.emitted ?? null,
      spokenMs: it?.spokenMs ?? null,
      cutsMaxLength: it ? it.cutsMaxLength : null,
      retriedSplit: it ? it.retriedSplit : null,
      recoveredMs: it ? it.recoveredMs : null,
      discarded: d?.count ?? null,
      discardedAntiStuckMs: d ? d.antiStuckMs : null,
      discardedMs: d ? d.discardedMs : null,
    }
  })
}
