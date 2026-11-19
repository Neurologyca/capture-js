/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





const WINDOW_MS       = 150  
const FIXATION_SPREAD = 3.5  

interface Sample { x: number; y: number; t: number }

export interface FixationState {
  buffer: Sample[]
}

export interface FixationResult {
  regionX:    number   
  regionY:    number   
  spread:     number   
  isFixating: boolean
}

export function createFixationDetector(): FixationState {
  return { buffer: [] }
}

export function updateFixation(
  state: FixationState,
  x: number,
  y: number,
  t: number,
): { state: FixationState; result: FixationResult } {
  const buffer = state.buffer.filter(s => t - s.t <= WINDOW_MS)
  buffer.push({ x, y, t })

  const meanX = buffer.reduce((s, p) => s + p.x, 0) / buffer.length
  const meanY = buffer.reduce((s, p) => s + p.y, 0) / buffer.length
  const spread = Math.sqrt(
    buffer.reduce((s, p) => s + (p.x - meanX) ** 2 + (p.y - meanY) ** 2, 0) / buffer.length
  )

  return {
    state:  { buffer },
    result: { regionX: meanX, regionY: meanY, spread, isFixating: spread < FIXATION_SPREAD },
  }
}
