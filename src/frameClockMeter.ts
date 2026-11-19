/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */









export interface FrameClockStats {
  n: number
  underflow: number 
  overflow: number 
  min: number | null
  max: number | null
  mean: number | null
  p25: number | null
  p50: number | null
  p75: number | null
  iqr: number | null
  saturated: boolean 
  slopeMsPerSec: number | null
  
  
  
  
  
  
  
  
  
  
  
  
  head: { n: number; p50: number | null; saturated: boolean } | null
  tail: { n: number; p50: number | null; saturated: boolean } | null
}






const RANGE_MS = 6000


const WINDOW_MS = 5000





const TAIL_CAPACITY = 5 * 30



function percentileOfSorted(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  if (sorted.length === 1) return sorted[0]
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

interface HistogramPercentiles {
  p25: number | null
  p50: number | null
  p75: number | null
  saturated: boolean
}



class OffsetHistogram {
  private readonly buckets = new Int32Array(RANGE_MS)
  private underflowCount = 0
  private overflowCount = 0
  private count = 0
  private sum = 0
  private minVal: number | null = null
  private maxVal: number | null = null

  push(offset: number): void {
    this.count++
    this.sum += offset
    if (this.minVal === null || offset < this.minVal) this.minVal = offset
    if (this.maxVal === null || offset > this.maxVal) this.maxVal = offset
    if (offset < 0) { this.underflowCount++; return }
    if (offset >= RANGE_MS) { this.overflowCount++; return }
    this.buckets[Math.floor(offset)]++
  }

  get n(): number { return this.count }
  get underflow(): number { return this.underflowCount }
  get overflow(): number { return this.overflowCount }
  get min(): number | null { return this.minVal }
  get max(): number | null { return this.maxVal }
  get mean(): number | null { return this.count > 0 ? this.sum / this.count : null }

  

  private valueAtRank(r: number): { value: number | null; saturated: boolean } {
    if (r < this.underflowCount) return { value: null, saturated: true }
    const inRangeCount = this.count - this.underflowCount - this.overflowCount
    const rr = r - this.underflowCount
    if (rr >= inRangeCount) return { value: null, saturated: true }
    let cumulative = 0
    for (let bucket = 0; bucket < this.buckets.length; bucket++) {
      cumulative += this.buckets[bucket]
      if (rr < cumulative) return { value: bucket, saturated: false }
    }
     
    return { value: null, saturated: true }
  }

  private percentile(p: number): { value: number | null; saturated: boolean } {
    if (this.count === 0) return { value: null, saturated: false }
    const pos = (this.count - 1) * p
    const lo = Math.floor(pos)
    const hi = Math.ceil(pos)
    const a = this.valueAtRank(lo)
    if (a.saturated) return { value: null, saturated: true }
    if (lo === hi) return { value: a.value, saturated: false }
    const b = this.valueAtRank(hi)
    if (b.saturated) return { value: null, saturated: true }
    return { value: a.value! + (b.value! - a.value!) * (pos - lo), saturated: false }
  }

  percentiles(): HistogramPercentiles {
    const p25 = this.percentile(0.25)
    const p50 = this.percentile(0.5)
    const p75 = this.percentile(0.75)
    return {
      p25: p25.value,
      p50: p50.value,
      p75: p75.value,
      saturated: p25.saturated || p50.saturated || p75.saturated,
    }
  }
}

interface TailSample { recvMs: number; offset: number }

export class FrameClockMeter {
  private readonly global = new OffsetHistogram()
  private readonly headHist = new OffsetHistogram()
  private headFrozen = false
  private readonly tailBuf: TailSample[] = []
  private t0: number | null = null

  
  private sumT = 0
  private sumD = 0
  private sumTD = 0
  private sumT2 = 0
  private slopeCount = 0

  push(recvMs: number, clientTsMs: number): void {
    const offset = recvMs - clientTsMs
    if (this.t0 === null) this.t0 = recvMs
    const tRelMs = recvMs - this.t0

    this.global.push(offset)

    if (!this.headFrozen) {
      if (tRelMs <= WINDOW_MS) {
        this.headHist.push(offset)
      } else {
        this.headFrozen = true
      }
    }

    this.tailBuf.push({ recvMs, offset })
    while (this.tailBuf.length > 0 && recvMs - this.tailBuf[0].recvMs > WINDOW_MS) this.tailBuf.shift()
    while (this.tailBuf.length > TAIL_CAPACITY) this.tailBuf.shift()

    const t = tRelMs / 1000
    this.sumT += t
    this.sumD += offset
    this.sumTD += t * offset
    this.sumT2 += t * t
    this.slopeCount++
  }

  private slope(): number | null {
    const n = this.slopeCount
    if (n < 2) return null
    const den = n * this.sumT2 - this.sumT * this.sumT
    if (den === 0) return null
    const num = n * this.sumTD - this.sumT * this.sumD
    return num / den
  }

  stats(): FrameClockStats {
    if (this.global.n === 0) {
      return {
        n: 0, underflow: 0, overflow: 0, min: null, max: null, mean: null,
        p25: null, p50: null, p75: null, iqr: null, saturated: false,
        slopeMsPerSec: null, head: null, tail: null,
      }
    }

    const { p25, p50, p75, saturated } = this.global.percentiles()
    const iqr = (p25 != null && p75 != null) ? p75 - p25 : null
    const headPercentiles = this.headHist.percentiles()
    const tailSorted = this.tailBuf.map((s) => s.offset).sort((a, b) => a - b)

    return {
      n: this.global.n,
      underflow: this.global.underflow,
      overflow: this.global.overflow,
      min: this.global.min,
      max: this.global.max,
      mean: this.global.mean,
      p25, p50, p75, iqr, saturated,
      slopeMsPerSec: this.slope(),
      head: { n: this.headHist.n, p50: headPercentiles.p50, saturated: headPercentiles.saturated },
      
      
      
      tail: { n: this.tailBuf.length, p50: percentileOfSorted(tailSorted, 0.5), saturated: false },
    }
  }
}
