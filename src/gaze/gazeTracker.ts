/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


















import { GazePipeline, type GazeOutput } from './gazePipeline'
import { featuresFromKodec } from './kodecGazeFeatures'
import type { FrameGaze } from '../types'

export interface GazePoint { x: number; y: number }


export interface GazeFrame {
  clientTsMs: number
  landmarks: [number, number, number][]
  headPose: { pitch: number; yaw: number; roll: number } | null
  
  featuresMeta?: { image_width: number; image_height: number }
}

export interface GazeSample {
  tMs: number
  
  point: GazePoint
  region: GazePoint
  fixating: boolean
  spread: number
}

export interface CalibrationTarget {
  x: number
  y: number
  index: number
  total: number
  
  
  phase: 'fixate' | 'sample' | 'center'
}
















export type CalibrationWarning = 'low-frame-rate' | 'weak-vertical-signal' | 'glasses' | 'head-moved'

export interface CalibrationReport {
  ok: boolean
  reason?: 'too-few-samples'
  points: number
  samples: number
  
  centered: boolean
  offset: GazePoint
  gainY: number
  startedAt: number
  endedAt: number
  
  
  
  quality: { framesPerSecond: number | null; verticalSignal: number | null; headPitchSdDeg: number | null }
  warnings: CalibrationWarning[]
  
  
  attempts: number
  repeatedFor: CalibrationWarning[]
}





export type CalibrationNotice =
  | { kind: 'instructions' }
  | { kind: 'repeat'; reasons: CalibrationWarning[]; attempt: number }

export interface RecalibrationPoint {
  target: GazePoint
  
  measured: GazePoint | null
  dx: number | null
  dy: number | null
  deviation: number | null
  samples: number
}

export interface RecalibrationReport {
  corrected: boolean
  glasses: boolean
  points: RecalibrationPoint[]
  meanDeviation: number | null
  offsetBefore: GazePoint
  offsetAfter: GazePoint
  startedAt: number
  endedAt: number
}

export interface GazeTrackerOptions {
  
  
  glasses?: boolean
  onGaze?: (s: GazeSample) => void
  now?: () => number
  /** @internal */
  _requestFrame?: (cb: () => void) => number
  /** @internal */
  _window?: { innerWidth: number; innerHeight: number } | null
}

export interface CalibrateOptions {
  onTarget: (t: CalibrationTarget | null) => void
  points?: GazePoint[]
  signal?: AbortSignal
  
  
  
  
  managedBySdk?: boolean
  onNotice?: (n: CalibrationNotice | null) => void
}

export interface RecalibrateOptions {
  onTarget: (t: CalibrationTarget | null) => void
  points?: GazePoint[]
  
  correct?: boolean
  signal?: AbortSignal
}

export interface GazeTracker {
  push(frame: GazeFrame): GazeSample | null
  calibrate(o: CalibrateOptions): Promise<CalibrationReport>
  recalibrate(o: RecalibrateOptions): Promise<RecalibrationReport>
  readonly calibrated: boolean
  
  readonly calibratedWindow?: { width: number; height: number } | null
  /** @internal */
  readonly _busy?: boolean
  last(): GazeSample | null
  
  readonly history: { calibration: CalibrationReport | null; recalibrations: RecalibrationReport[] }
  setGlasses(on: boolean): void
  
  
  setStimulus(el: StimulusElement | null): void
  
  
  forFrame(frame: GazeFrame): FrameGaze | null
}

export type StimulusElement = HTMLVideoElement | HTMLImageElement


export const DEFAULT_CALIBRATION_POINTS: GazePoint[] = [10, 30, 50, 70, 90].flatMap((y) => [10, 30, 50, 70, 90].map((x) => ({ x, y })))

export const DEFAULT_RECALIBRATION_POINTS: GazePoint[] = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 50, y: 50 }, { x: 20, y: 80 }, { x: 80, y: 80 }]

const FIXATE_MS = 900
const SAMPLES_PER_POINT = 15
const SAMPLE_INTERVAL_MS = 50
const RECAL_SETTLE_MS = 900
const RECAL_QUICK_MS = 600
const RECAL_COLLECT_MS = 1200
const GLASSES_EXTRA_SETTLE_MS = 600
const GLASSES_EXTRA_QUICK_MS = 100
const ONLINE_MAX_SAMPLES_PER_STIMULUS = 12
const ONLINE_SAMPLE_MAX_ERR = 20

const FRAME_STALE_MS = 200

const REFRESH_LOOP_IDLE_MS = 1000

const MIN_CALIBRATION_FPS = 20
const MIN_VERTICAL_SIGNAL = 0.5
const MAX_CALIBRATION_HEAD_SD_DEG = 5


const NOTICE_MS = 5000
const REPEATABLE_WARNINGS: CalibrationWarning[] = ['head-moved', 'weak-vertical-signal']
const MAX_CALIBRATION_ATTEMPTS = 2




const RECAL_SHRINK_TAU = 6

function correlation(a: number[], b: number[]): number | null {
  if (a.length < 3) return null
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length
  let sab = 0, saa = 0, sbb = 0
  for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2 }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0
}

const clamp = (v: number) => Math.max(0, Math.min(100, v))
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const stdDev = (xs: number[]) => {
  const m = mean(xs)
  return Math.sqrt(mean(xs.map((v) => (v - m) ** 2)))
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); return }
    const id = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(id); reject(signal!.reason ?? new DOMException('Aborted', 'AbortError')) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}




export function stimulusRect(el: StimulusElement | null): FrameGaze['stimulus'] {
  if (!el || !el.isConnected) return null
  const W = window.innerWidth, H = window.innerHeight
  const r = el.getBoundingClientRect()
  if (!W || !H || !r.width || !r.height) return null
  const nw = 'videoWidth' in el ? el.videoWidth : el.naturalWidth
  const nh = 'videoHeight' in el ? el.videoHeight : el.naturalHeight
  const fit = getComputedStyle(el).objectFit
  const contain = Math.min(r.width / nw, r.height / nh)
  const k = !nw || !nh ? null
    : fit === 'contain' ? contain
    : fit === 'cover' ? Math.max(r.width / nw, r.height / nh)
    : fit === 'none' ? 1
    : fit === 'scale-down' ? Math.min(1, contain)
    : null
  const w = k === null ? r.width : nw * k
  const h = k === null ? r.height : nh * k
  const left = r.left + (r.width - w) / 2
  const top = r.top + (r.height - h) / 2
  return { x: (left / W) * 100, y: (top / H) * 100, w: (w / W) * 100, h: (h / H) * 100 }
}

export function createGazeTracker(opts: GazeTrackerOptions = {}): GazeTracker {
  const now = opts.now ?? (() => performance.now())
  const pipeline = new GazePipeline()
  let glasses = !!opts.glasses
  let offset: GazePoint = { x: 0, y: 0 }
  let lastFrame: { at: number; frame: GazeFrame } | null = null
  let lastRaw: GazeOutput | null = null
  let lastSample: GazeSample | null = null
  let busy = false
  let calibratedWindow: { width: number; height: number } | null = null
  let lastFaceAt: number | null = null
  const win = opts._window !== undefined ? opts._window : (typeof window !== 'undefined' ? window : null)
  let stimulus: StimulusElement | null = null
  
  let collecting: { target: GazePoint; count: number } | null = null
  const history: GazeTracker['history'] = { calibration: null, recalibrations: [] }
  
  let faces = 0

  const features = () => {
    if (!lastFrame || now() - lastFrame.at > FRAME_STALE_MS) return null
    const meta = lastFrame.frame.featuresMeta
    const image = meta ? { width: meta.image_width, height: meta.image_height } : null
    return featuresFromKodec(lastFrame.frame.landmarks, lastFrame.frame.headPose, image)
  }

  const correct = (p: GazePoint): GazePoint => ({ x: clamp(p.x + offset.x), y: clamp(p.y + offset.y) })

  function push(frame: GazeFrame): GazeSample | null {
    const at = now()
    lastFrame = { at, frame }
    faces++
    
    if (features()) {
      if (lastFaceAt !== null && at - lastFaceAt > REFRESH_LOOP_IDLE_MS) pipeline.resetEma()
      lastFaceAt = at
    }
    const s = advance(at)
    ensureRefreshLoop()
    return s
  }

  
  
  
  
  
  
  let raf: number | null = null
  const requestFrame = opts._requestFrame ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null)
  function ensureRefreshLoop(): void {
    if (raf !== null || !requestFrame) return
    const tick = () => {
      if (!lastFrame || now() - lastFrame.at > REFRESH_LOOP_IDLE_MS) { raf = null; return }
      advance(now())
      raf = requestFrame(tick)
    }
    raf = requestFrame(tick)
  }

  function advance(at: number): GazeSample | null {
    const g = pipeline.step(features(), at)
    lastRaw = g
    if (!g || !lastFrame) return null
    const sample: GazeSample = { tMs: lastFrame.frame.clientTsMs, point: correct(g.point), region: correct(g.region), fixating: g.isFixating, spread: g.spread }
    lastSample = sample
    if (collecting && g.isFixating && collecting.count < ONLINE_MAX_SAMPLES_PER_STIMULUS &&
      Math.hypot(sample.region.x - collecting.target.x, sample.region.y - collecting.target.y) <= ONLINE_SAMPLE_MAX_ERR) {
      pipeline.addOnlineSampleFromEMA(collecting.target.x, collecting.target.y)
      collecting.count++
    }
    if (pipeline.isCalibrated()) opts.onGaze?.(sample)
    return sample
  }

  function claim(): void {
    if (busy) throw new Error('gaze: a calibration or recalibration is already running')
    busy = true
  }

  async function calibrate(o: CalibrateOptions): Promise<CalibrationReport> {
    if (o.managedBySdk && !o.onNotice) throw new Error('gaze: managedBySdk needs onNotice to show the instructions')
    claim()
    const startedAt = Date.now()
    const startWindow = win ? { width: win.innerWidth, height: win.innerHeight } : null
    const notice = async (n: CalibrationNotice) => {
      o.onTarget(null)
      o.onNotice!(n)
      await sleep(NOTICE_MS, o.signal)
      o.onNotice!(null)
    }
    try {
      const points = o.points ?? DEFAULT_CALIBRATION_POINTS
      if (o.managedBySdk) await notice({ kind: 'instructions' })
      let report = await calibrateOnce(points, o)
      let repeatedFor: CalibrationWarning[] = []
      for (let attempt = 2; o.managedBySdk && attempt <= MAX_CALIBRATION_ATTEMPTS; attempt++) {
        const reasons = report.warnings.filter((w) => REPEATABLE_WARNINGS.includes(w))
        if (!reasons.length) break
        await notice({ kind: 'repeat', reasons, attempt })
        repeatedFor = reasons
        report = await calibrateOnce(points, o)
      }
      const attempts = repeatedFor.length ? 2 : 1
      report = { ...report, startedAt, attempts, repeatedFor }
      history.calibration = report
      history.recalibrations = []
      calibratedWindow = report.ok ? startWindow : null
      return report
    } finally {
      o.onTarget(null)
      if (o.managedBySdk) o.onNotice?.(null)
      busy = false
    }
  }

  
  async function calibrateOnce(points: GazePoint[], o: CalibrateOptions): Promise<CalibrationReport> {
    const startedAt = Date.now()
    pipeline.clearCalib()
    calibratedWindow = null
    history.calibration = null
    history.recalibrations = []
    pipeline.clearOnlineSamples()
    offset = { x: 0, y: 0 }
    const faces0 = faces, t0 = now()
    const irisY: number[] = [], targetY: number[] = []
    const pointPitch: number[] = []
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      o.onTarget({ ...p, index: i, total: points.length, phase: 'fixate' })
      await sleep(FIXATE_MS, o.signal)
      o.onTarget({ ...p, index: i, total: points.length, phase: 'sample' })
      const pitch: number[] = []
      for (let s = 0; s < SAMPLES_PER_POINT; s++) {
        const f = features()
        if (pipeline.sampleCalibPoint(f, p.x, p.y) && f) { irisY.push(f.irisY); targetY.push(p.y); pitch.push(f.headPitch) }
        await sleep(SAMPLE_INTERVAL_MS, o.signal)
      }
      if (pitch.length) pointPitch.push(mean(pitch))
    }
    const elapsed = (now() - t0) / 1000
    const quality = {
      framesPerSecond: elapsed > 0 ? (faces - faces0) / elapsed : null,
      verticalSignal: correlation(irisY, targetY),
      headPitchSdDeg: pointPitch.length >= 2 ? stdDev(pointPitch) * (180 / Math.PI) : null,
    }
    const warnings: CalibrationWarning[] = []
    if (quality.framesPerSecond !== null && quality.framesPerSecond < MIN_CALIBRATION_FPS) warnings.push('low-frame-rate')
    if (quality.verticalSignal !== null && quality.verticalSignal < MIN_VERTICAL_SIGNAL) warnings.push('weak-vertical-signal')
    if (quality.headPitchSdDeg !== null && quality.headPitchSdDeg > MAX_CALIBRATION_HEAD_SD_DEG) warnings.push('head-moved')
    if (glasses) warnings.push('glasses')
    const n = pipeline.fit()
    const base = { points: points.length, samples: n, centered: false, offset: { x: 0, y: 0 }, gainY: 1, startedAt, endedAt: Date.now(), quality, warnings, attempts: 1, repeatedFor: [] }
    return n === 0 ? { ok: false, reason: 'too-few-samples', ...base } : { ok: true, ...base }
  }

  
  
  
  async function recalibrate(o: RecalibrateOptions): Promise<RecalibrationReport> {
    if (!pipeline.isCalibrated()) throw new Error('gaze: calibrate before recalibrating')
    claim()
    const startedAt = Date.now()
    const doCorrect = o.correct !== false
    const offsetBefore = { ...offset }
    const result: RecalibrationPoint[] = []
    
    const proposed: GazePoint[] = []
    try {
      const points = o.points ?? DEFAULT_RECALIBRATION_POINTS
      for (let i = 0; i < points.length; i++) {
        const p = points[i]
        o.onTarget({ ...p, index: i, total: points.length, phase: 'fixate' })
        await sleep(RECAL_SETTLE_MS + (glasses ? GLASSES_EXTRA_SETTLE_MS : 0), o.signal)

        const quick: GazePoint[] = []
        const id = setInterval(() => { if (lastRaw?.isFixating && features()) quick.push({ ...lastRaw.region }) }, 33)
        try { await sleep(RECAL_QUICK_MS + (glasses ? GLASSES_EXTRA_QUICK_MS : 0), o.signal) } finally { clearInterval(id) }

        let point: RecalibrationPoint = { target: { ...p }, measured: null, dx: null, dy: null, deviation: null, samples: quick.length }
        if (quick.length >= 5) {
          let cx: number, cy: number
          if (glasses) {
            const filtered = quick.filter((q) => q.y >= 5 && q.y <= 95)
            const base = filtered.length >= 3 ? filtered : quick
            const tail = base.slice(Math.max(0, base.length - Math.ceil(base.length / 3)))
            const pool = tail.length >= 3 ? tail : base
            cx = median(pool.map((q) => q.x)); cy = median(pool.map((q) => q.y))
          } else {
            const tail = quick.slice(Math.max(0, quick.length - Math.ceil(quick.length / 3)))
            const pool = tail.length >= 3 ? tail : quick
            cx = mean(pool.map((q) => q.x)); cy = mean(pool.map((q) => q.y))
          }
          const measured = { x: clamp(cx + offset.x), y: clamp(cy + offset.y) }
          point = { ...point, measured, dx: p.x - measured.x, dy: p.y - measured.y, deviation: Math.hypot(p.x - measured.x, p.y - measured.y) }
          if (doCorrect) proposed.push({ x: p.x - cx, y: p.y - cy })
        }
        result.push(point)

        o.onTarget({ ...p, index: i, total: points.length, phase: 'sample' })
        if (doCorrect) collecting = { target: { ...p }, count: 0 }
        try { await sleep(doCorrect ? RECAL_COLLECT_MS : 400, o.signal) } finally { collecting = null }
        if (doCorrect) pipeline.refitInPlaceWithOnlineSamples()
      }
      if (proposed.length) {
        const mx = mean(proposed.map((q) => q.x)), my = mean(proposed.map((q) => q.y))
        const spread2 = mean(proposed.map((q) => (q.x - mx) ** 2 + (q.y - my) ** 2))
        const w = RECAL_SHRINK_TAU ** 2 / (RECAL_SHRINK_TAU ** 2 + spread2 / proposed.length)
        offset = {
          x: offset.x + w * (median(proposed.map((q) => q.x)) - offset.x),
          y: offset.y + w * (median(proposed.map((q) => q.y)) - offset.y),
        }
      }
      const devs = result.map((r) => r.deviation).filter((d): d is number => d !== null)
      const report: RecalibrationReport = {
        corrected: doCorrect, glasses, points: result, meanDeviation: devs.length ? mean(devs) : null,
        offsetBefore, offsetAfter: { ...offset }, startedAt, endedAt: Date.now(),
      }
      history.recalibrations.push(report)
      return report
    } finally {
      o.onTarget(null)
      busy = false
    }
  }

  return {
    push,
    calibrate,
    recalibrate,
    get calibrated() { return pipeline.isCalibrated() },
    get calibratedWindow() { return calibratedWindow },
    get _busy() { return busy },
    last: () => lastSample,
    history,
    setGlasses: (on: boolean) => { glasses = on },
    setStimulus: (el: StimulusElement | null) => { stimulus = el },
    forFrame: (frame: GazeFrame): FrameGaze | null => {
      const s = push(frame)
      return s ? { point: s.point, region: s.region, spread: s.spread, isFixating: s.fixating, stimulus: stimulusRect(stimulus) } : null
    },
  }
}
