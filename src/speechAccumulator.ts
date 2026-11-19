/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */












import type { SttDelta, SttUtterance } from './stt'

export interface StepWindow { step: number; startedMs: number; endedMs: number }

export interface SpeechSlice {
  step: number | null
  text: string
  startMs: number | null
  endMs: number | null
  spokenMs: number
  
  
  
  sttModel?: string
  language?: string
}

export interface AccumulatedSpeech {
  text: string
  spokenMs: number
  startMs?: number
  endMs?: number
  windowPartial: boolean
  byStep: SpeechSlice[]
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  unattributed: number
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  maxArrivalLagMs: number | null
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  outOfOrder: number
  
  
  
  
  
  
  
  
  
  
  
  outsideSession: number
  
  
  
  
  
  
  undetailed: number
}


interface Entry {
  text: string
  startMs: number | null
  endMs: number | null
  spokenMs: number
  step: number | null
  unattributed: boolean
  undetailed: boolean
}





const STARTS_GLUED = /^[,.;:!?)\]}%'"]/




export function joinFragments(a: string, b: string): string {
  if (!a) return b
  if (!b) return a
  const needsSpace = !/\s$/.test(a) && !STARTS_GLUED.test(b)
  return needsSpace ? `${a} ${b}` : `${a}${b}`
}


export interface StepItemCounts {
  emitted: number
  spokenMs: number
  cutsMaxLength: number | null
  retriedSplit: number | null
  recoveredMs: number | null
}




export function bestOverlap(startMs: number, endMs: number, windows: StepWindow[]): number | null {
  let bestStep: number | null = null
  let bestOverlapMs = 0
  for (const w of windows) {
    const overlap = Math.min(endMs, w.endedMs) - Math.max(startMs, w.startedMs)
    if (overlap > bestOverlapMs) {
      bestOverlapMs = overlap
      bestStep = w.step
    }
  }
  return bestStep
}

export class SpeechAccumulator {
  
  
  
  private readonly utterances = new Map<number, SttUtterance>()
  
  
  
  
  private readonly undetailed: Entry[] = []
  private windows: StepWindow[] = []
  
  
  
  
  private maxArrivalLagMs: number | null = null

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  push(delta: SttDelta, windows: StepWindow[], arrivalMs: number): void {
    this.windows = windows
    this.observeArrivalLag(delta, arrivalMs)
    if (!delta.items || delta.items.length === 0) {
      if (delta.text) {
        this.undetailed.push({
          text: delta.text,
          startMs: delta.startMs,
          endMs: delta.endMs,
          spokenMs: delta.spokenMs,
          step: null,
          unattributed: false,
          undetailed: true,
        })
      }
      return
    }
    for (const item of delta.items) {
      if (!item.text) continue
      this.utterances.set(item.utteranceSeq, item)
    }
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  private observeArrivalLag(delta: SttDelta, arrivalMs: number): void {
    const ends: number[] = []
    if (delta.items && delta.items.length > 0) {
      for (const item of delta.items) if (item.text && item.endMs != null) ends.push(item.endMs)
    } else if (delta.text && delta.endMs != null) {
      ends.push(delta.endMs)
    }
    if (ends.length === 0) return
    const lag = arrivalMs - Math.max(...ends)
    if (this.maxArrivalLagMs === null || lag > this.maxArrivalLagMs) this.maxArrivalLagMs = lag
  }

  
  
  
  
  
  
  
  
  
  
  private clockIntegrity(): { outOfOrder: number; outsideSession: number } {
    const dated = [...this.utterances.values()]
      .filter((u) => u.startMs != null && u.endMs != null)
      .sort((a, b) => a.utteranceSeq - b.utteranceSeq)

    let outOfOrder = 0
    let prevStart: number | null = null
    for (const u of dated) {
      const start = u.startMs as number
      
      
      if (prevStart !== null && start < prevStart) outOfOrder++
      prevStart = start
    }

    let outsideSession = 0
    if (this.windows.length > 0) {
      const sessionStart = Math.min(...this.windows.map((w) => w.startedMs))
      const sessionEnd = Math.max(...this.windows.map((w) => w.endedMs))
      for (const u of dated) {
        if ((u.endMs as number) <= sessionStart || (u.startMs as number) >= sessionEnd) outsideSession++
      }
    }
    return { outOfOrder, outsideSession }
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  perStep(windows: StepWindow[]): Map<number, StepItemCounts> | null {
    if (this.undetailed.length > 0) return null
    const items = [...this.utterances.values()]
    if (items.some((u) => u.startMs == null || u.endMs == null)) return null
    const out = new Map<number, StepItemCounts>()
    for (const u of items) {
      const step = bestOverlap(u.startMs as number, u.endMs as number, windows)
      if (step === null) continue
      const cur = out.get(step) ?? { emitted: 0, spokenMs: 0, cutsMaxLength: 0, retriedSplit: 0, recoveredMs: 0 }
      cur.emitted++
      cur.spokenMs += u.spokenMs
      const how = typeof u.closedBy === 'string' ? u.closedBy : null
      cur.cutsMaxLength = how === null || cur.cutsMaxLength === null
        ? null
        : cur.cutsMaxLength + (how === 'max-length' ? 1 : 0)
      const retried = typeof u.retried === 'boolean' ? u.retried : null
      if (retried === null || cur.retriedSplit === null || cur.recoveredMs === null) {
        cur.retriedSplit = null
        cur.recoveredMs = null
      } else if (retried) {
        cur.retriedSplit++
        cur.recoveredMs += u.spokenMs
      }
      out.set(step, cur)
    }
    return out
  }

  take(): AccumulatedSpeech | null {
    const entries: Entry[] = []

    for (const item of this.utterances.values()) {
      const dated = item.startMs != null && item.endMs != null
      let step: number | null = null
      let unattributed = false
      if (dated) {
        step = bestOverlap(item.startMs as number, item.endMs as number, this.windows)
        if (step === null) unattributed = true
      }
      
      
      
      
      entries.push({
        text: item.text, startMs: item.startMs, endMs: item.endMs, spokenMs: item.spokenMs,
        step, unattributed, undetailed: false,
      })
    }
    entries.push(...this.undetailed)

    if (entries.length === 0) return null

    
    const order: (number | null)[] = []
    const groups = new Map<number | null, Entry[]>()
    for (const e of entries) {
      if (!groups.has(e.step)) {
        groups.set(e.step, [])
        order.push(e.step)
      }
      groups.get(e.step)!.push(e)
    }

    const byStep: SpeechSlice[] = order.map((step) => {
      const members = groups.get(step) as Entry[]
      const text = members.reduce((acc, m) => joinFragments(acc, m.text), '')
      const spokenMs = members.reduce((n, m) => n + m.spokenMs, 0)
      const dated = members.every((m) => m.startMs != null && m.endMs != null)
      const startMs = dated ? Math.min(...members.map((m) => m.startMs as number)) : null
      const endMs = dated ? Math.max(...members.map((m) => m.endMs as number)) : null
      return { step, text, startMs, endMs, spokenMs }
    })

    const text = byStep.reduce((acc, s) => joinFragments(acc, s.text), '')
    const spokenMs = entries.reduce((n, e) => n + e.spokenMs, 0)
    const unattributed = entries.filter((e) => e.unattributed).length
    const undetailedCount = entries.filter((e) => e.undetailed).length

    
    
    
    const allDated = entries.every((e) => e.startMs != null && e.endMs != null)
    const windowPartial = !allDated
    const startMs = allDated ? Math.min(...entries.map((e) => e.startMs as number)) : undefined
    const endMs = allDated ? Math.max(...entries.map((e) => e.endMs as number)) : undefined

    const { outOfOrder, outsideSession } = this.clockIntegrity()

    return {
      text, spokenMs, startMs, endMs, windowPartial, byStep,
      unattributed, undetailed: undetailedCount,
      maxArrivalLagMs: this.maxArrivalLagMs, outOfOrder, outsideSession,
    }
  }
}
