/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame } from '../types'
import { EmptyStepError } from './errors'
import { serializeFrame } from './wireFrame'
import type { ProtocolConflictError } from './conflict'





export type SendOutcome =
  | { ok: true }
  | { ok: false; kind: 'terminal' | 'exhausted' | 'step-lost' | 'cancelled'; status?: number; message: string }
  
  | { ok: false; kind: 'usage'; usage: 'step' | 'media'; status?: number; message: string }
  | { ok: false; kind: 'conflict'; status: 409; message: string; conflict: ProtocolConflictError }

interface Batch { frames: BackendFrame[]; json: string[] }

export type StepBatchSender = (
  frames: BackendFrame[],
  
  
  
  meta: { order: number; final: boolean; framesJson: string },
) => Promise<SendOutcome>






const DEFAULT_MAX_BUFFERED = 1200









export const MAX_FRAMES_PER_PARTIAL = 300








export const MAX_BYTES_PER_PARTIAL = 3_000_000





export const MIN_FINAL_GAP_MS = 2_500






export const FINAL_FLUSH_LEAD_MS = 3_000





export class StepBatcher {
  private buf: BackendFrame[] = []
  
  private json: string[] = []
  private bytes = 0
  private order = 1
  private chain: Promise<void> = Promise.resolve()
  private _failed = false
  private cancelled = false
  private finalized = false
  private readonly maxBuffered: number
  private readonly maxPerPartial: number
  private readonly maxBytes: number

  constructor(
    private sender: StepBatchSender,
    private opts: {
      maxBuffered?: number
      
      maxFramesPerPartial?: number
      
      maxBytesPerPartial?: number
      
      
      
      
      noDrop?: boolean
      onDrop?: (dropped: number) => void
      
      onFailure?: (outcome: SendOutcome) => void
      
      
      
      
      
      
      
      
      
      
      
      minFinalGapMs?: number
      
      
      onGapWait?: (ms: number) => void
      
      
      
      
      onFinalSending?: () => void
      
      
      now?: () => number
      sleep?: (ms: number) => Promise<void>
      
      
      after?: Promise<void>
    } = {},
  ) {
    if (opts.after) this.chain = opts.after
    this.maxBuffered = opts.maxBuffered ?? DEFAULT_MAX_BUFFERED
    this.maxPerPartial = Math.max(2, opts.maxFramesPerPartial ?? MAX_FRAMES_PER_PARTIAL)
    this.maxBytes = Math.max(1, opts.maxBytesPerPartial ?? MAX_BYTES_PER_PARTIAL)
    if (opts.noDrop && this.maxBuffered <= this.maxPerPartial) {
      throw new RangeError(`noDrop needs maxBuffered (${this.maxBuffered}) > maxFramesPerPartial (${this.maxPerPartial}): otherwise no size cut ever drains it`)
    }
  }

  
  
  
  private lastAcceptedAt: number | null = null
  private _gapWaitedMs = 0

  get failed(): boolean { return this._failed }

  
  
  get empty(): boolean { return !this.cancelled && !this._failed && !this.finalized && this.buf.length === 0 }

  
  
  get gapWaitedMs(): number { return this._gapWaitedMs }

  private capacityWaiters: (() => void)[] = []

  
  
  waitForCapacity(): Promise<void> {
    if (this.hasRoomOrIsOver()) return Promise.resolve()
    return new Promise((r) => { this.capacityWaiters.push(r) })
  }

  private hasRoomOrIsOver(): boolean {
    return this.cancelled || this._failed || this.finalized || this.buf.length < this.maxBuffered
  }

  private wakeCapacity(): void {
    if (this.capacityWaiters.length === 0 || !this.hasRoomOrIsOver()) return
    const ws = this.capacityWaiters
    this.capacityWaiters = []
    for (const w of ws) w()
  }

  private now(): number { return this.opts.now ? this.opts.now() : Date.now() }

  push(frame: BackendFrame): void {
    if (this.cancelled || this._failed || this.finalized) return
    this.buf.push(frame)
    
    const text = serializeFrame(frame)
    this.json.push(text)
    this.bytes += text.length
    
    
    
    this.scheduleCut()
    if (this.buf.length > this.maxBuffered && !this.opts.noDrop) {
      
      
      const dropped = this.buf.length - this.maxBuffered
      this.take(dropped)
      this.opts.onDrop?.(dropped)
    }
  }

  
  private take(n: number): Batch {
    const frames = this.buf.splice(0, n)
    const json = this.json.splice(0, n)
    for (const text of json) this.bytes -= text.length
    return { frames, json }
  }

  
  
  
  private takePartial(): Batch {
    const limit = Math.min(this.buf.length - 1, this.maxPerPartial - 1)
    let n = 1
    let sum = this.json[0].length
    while (n < limit && sum + this.json[n].length <= this.maxBytes) sum += this.json[n++].length
    return this.take(n)
  }

  
  private overCap(): boolean {
    return this.buf.length >= 2 && (this.buf.length >= this.maxPerPartial || this.bytes > this.maxBytes)
  }

  private cutPending = false

  private scheduleCut(): void {
    if (this.cutPending || !this.overCap()) return
    this.cutPending = true
    this.chain = this.chain.then(async () => {
      this.cutPending = false
      if (this.cancelled || this._failed || this.finalized || this.buf.length < 2) return
      const frames = this.takePartial()
      await this.send(frames, false)
      this.scheduleCut()
    }).catch(() => { this._failed = true; this.wakeCapacity() })
  }

  
  
  flushPartial(): Promise<void> {
    
    
    this.chain = this.chain.then(async () => {
      if (this.cancelled || this._failed || this.finalized || this.buf.length < 2) return
      const frames = this.takePartial()
      await this.send(frames, false)
    }).catch(() => { this._failed = true; this.wakeCapacity() })
    return this.chain
  }

  
  
  
  async flushFinal(): Promise<SendOutcome> {
    let outcome: SendOutcome = { ok: true }
    let empty = false
    this.chain = this.chain.then(async () => {
      if (this.cancelled) { outcome = { ok: false, kind: 'cancelled', message: 'batcher cancelled' }; return }
      if (this._failed) { outcome = { ok: false, kind: 'exhausted', message: 'step already failed' }; return }
      if (this.finalized) { outcome = { ok: false, kind: 'terminal', message: 'step already finalized' }; return }
      if (this.buf.length === 0) { empty = true; return }
      this.finalized = true          
      this.wakeCapacity()
      
      
      while (this.buf.length > this.maxPerPartial || (this.buf.length >= 2 && this.bytes > this.maxBytes)) {
        const part = this.takePartial()
        const o = await this.send(part, false)
        if (!o.ok) { outcome = o; return }
        if (this.cancelled) { outcome = { ok: false, kind: 'cancelled', message: 'batcher cancelled' }; return }
      }
      const gap = this.opts.minFinalGapMs ?? 0
      if (gap > 0 && this.lastAcceptedAt != null) {
        const wait = gap - (this.now() - this.lastAcceptedAt)
        if (wait > 0) {
          this._gapWaitedMs = wait
          this.opts.onGapWait?.(wait)
          await (this.opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(wait)
          
          if (this.cancelled) { outcome = { ok: false, kind: 'cancelled', message: 'batcher cancelled' }; return }
        }
      }
      const frames = this.take(this.buf.length)
      this.opts.onFinalSending?.()
      outcome = await this.send(frames, true)
    }).catch((e) => {
      this._failed = true
      this.wakeCapacity()
      outcome = { ok: false, kind: 'exhausted', message: `sender threw: ${String(e)}` }
    })
    await this.chain
    if (empty) throw new EmptyStepError('step produced no sendable frame')
    return outcome
  }

  
  
  cancel(): void {
    this.cancelled = true
    this.buf = []
    this.json = []
    this.bytes = 0
    this.wakeCapacity()
  }

  private async send({ frames, json }: Batch, final: boolean): Promise<SendOutcome> {
    this.wakeCapacity()
    const order = this.order
    let outcome: SendOutcome
    try {
      outcome = await this.sender(frames, { order, final, framesJson: `[${json.join(',')}]` })
    } catch (e) {
      
      
      outcome = { ok: false, kind: 'exhausted', message: `sender threw: ${String(e)}` }
    }
    if (outcome.ok) { this.order++; this.lastAcceptedAt = this.now(); return outcome }
    
    
    this._failed = true
    this.wakeCapacity()
    
    if (!this.cancelled && outcome.kind !== 'cancelled') this.opts.onFailure?.(outcome)
    return outcome
  }
}
