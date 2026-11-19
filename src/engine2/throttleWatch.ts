/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





const BASELINE_WINDOWS = 5
const LOW_RATIO = 0.25
const LOW_STREAK = 3

export class ThrottleWatch {
  private samples: number[] = []
  private baseline: number | null = null
  private streak = 0
  private firedThisStep = false

   
  get baselineFps(): number | null { return this.baseline }

  onWindow(fps: number | null, stepOpen: boolean): boolean {
    if (!stepOpen || fps == null) return false            
    if (this.baseline == null) {
      if (fps > 0) this.samples.push(fps)
      if (this.samples.length === BASELINE_WINDOWS) {
        const s = [...this.samples].sort((a, b) => a - b)
        this.baseline = s[Math.floor(s.length / 2)]
      }
      return false
    }
    if (fps <= this.baseline * LOW_RATIO) this.streak++
    else this.streak = 0
    if (this.streak >= LOW_STREAK && !this.firedThisStep) { this.firedThisStep = true; return true }
    return false
  }

  resetForStep(): void { this.streak = 0; this.firedThisStep = false }
}
