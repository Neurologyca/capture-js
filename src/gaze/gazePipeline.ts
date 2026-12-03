/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */








import { fitGazeModel, predictGaze, type GazeModel, type ModelInputs, type ModelSample } from './gazeModel'
import { createOneEuro2D, updateOneEuro2D, type OneEuro2DState } from './oneEuroFilter'
import { createFixationDetector, updateFixation, type FixationState } from './fixationDetector'

const EMA_ALPHA = 0.28
const EYE_OPEN_MIN = 0.012
const BLINK_RECOVERY_FRAMES = 4

export interface GazeFeatures extends ModelInputs {
  
  pitch: number
  yaw: number
  eyeOpenLeft: number
  eyeOpenRight: number
}

export interface GazeOutput {
  point: { x: number; y: number }
  region: { x: number; y: number }
  spread: number
  isFixating: boolean
}

const INPUTS: (keyof ModelInputs)[] = ['irisX', 'irisY', 'headPitch', 'headYaw', 'faceY', 'lidOpen']

export class GazePipeline {
  private model: GazeModel | null = null
  private euro: OneEuro2DState = createOneEuro2D()
  private fixation: FixationState = createFixationDetector()
  private samples: ModelSample[] = []
  private onlineSamples: ModelSample[] = []
  
  private ema: ModelInputs | null = null
  private blinkRecovery = 0

  private updateEma(f: GazeFeatures): void {
    const e = this.ema
    if (!e) { this.ema = Object.fromEntries(INPUTS.map((k) => [k, f[k]])) as unknown as ModelInputs; return }
    for (const k of INPUTS) e[k] = EMA_ALPHA * f[k] + (1 - EMA_ALPHA) * e[k]
  }

  
  resetEma(): void {
    this.ema = null
  }

  clearCalib(): void {
    this.samples = []
    this.model = null
    this.ema = null
    this.euro = createOneEuro2D()
    this.fixation = createFixationDetector()
    this.blinkRecovery = 0
  }

  sampleCalibPoint(f: GazeFeatures | null, screenX: number, screenY: number): boolean {
    if (!f) return false
    this.updateEma(f)
    this.samples.push({ ...this.ema!, screenX, screenY })
    return true
  }

  
  fit(): number {
    const model = fitGazeModel(this.samples)
    if (!model) return 0
    this.model = model
    this.euro = createOneEuro2D()
    this.fixation = createFixationDetector()
    return this.samples.length
  }

  isCalibrated(): boolean { return this.model !== null }

  step(f: GazeFeatures | null, timestampMs: number): GazeOutput | null {
    if (!f) return null
    const eyeOpen = Math.min(f.eyeOpenLeft, f.eyeOpenRight)
    if (eyeOpen < EYE_OPEN_MIN) {
      this.blinkRecovery = BLINK_RECOVERY_FRAMES
      return null
    }
    if (this.blinkRecovery > 0) {
      this.blinkRecovery--
      return null
    }
    this.updateEma(f)
    if (!this.model) return null

    const raw = predictGaze(this.model, this.ema!)
    const e = updateOneEuro2D(this.euro, raw, timestampMs)
    this.euro = e.state
    const fx = updateFixation(this.fixation, e.estimate.x, e.estimate.y, timestampMs)
    this.fixation = fx.state

    const clamp = (v: number) => Math.max(0, Math.min(100, v))
    return {
      point: { x: clamp(e.estimate.x), y: clamp(e.estimate.y) },
      region: { x: clamp(fx.result.regionX), y: clamp(fx.result.regionY) },
      spread: fx.result.spread,
      isFixating: fx.result.isFixating,
    }
  }

  addOnlineSampleFromEMA(screenX: number, screenY: number): void {
    if (this.ema) this.onlineSamples.push({ ...this.ema, screenX, screenY })
  }

  getOnlineSampleCount(): number { return this.onlineSamples.length }
  clearOnlineSamples(): void { this.onlineSamples = [] }

  
  refitInPlaceWithOnlineSamples(): number {
    const combined = [...this.samples, ...this.onlineSamples]
    const model = fitGazeModel(combined)
    if (!model) return 0
    this.model = model
    return combined.length
  }
}
