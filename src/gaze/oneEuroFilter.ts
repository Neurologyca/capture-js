/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




const MINCUTOFF = 0.5   
const BETA      = 0.008 
const DCUTOFF   = 1.0   

function alpha(cutoff: number, dt: number): number {
  const r = 2 * Math.PI * cutoff * dt
  return r / (r + 1)
}

interface AxisState {
  y:     number | null
  dy:    number | null
  lastT: number | null
}

export interface OneEuro2DState {
  x: AxisState
  y: AxisState
}

function emptyAxis(): AxisState {
  return { y: null, dy: null, lastT: null }
}

export function createOneEuro2D(): OneEuro2DState {
  return { x: emptyAxis(), y: emptyAxis() }
}

function filterAxis(s: AxisState, x: number, timestampMs: number): { state: AxisState; value: number } {
  if (s.y === null) {
    return { state: { y: x, dy: 0, lastT: timestampMs }, value: x }
  }

  const dt    = Math.max(0.001, (timestampMs - (s.lastT ?? timestampMs)) / 1000)
  const rawDx = (x - s.y) / dt
  const ad    = alpha(DCUTOFF, dt)
  const edx   = s.dy === null ? rawDx : ad * rawDx + (1 - ad) * s.dy
  const cutoff = MINCUTOFF + BETA * Math.abs(edx)
  const av     = alpha(cutoff, dt)
  const y      = av * x + (1 - av) * s.y

  return { state: { y, dy: edx, lastT: timestampMs }, value: y }
}

export function updateOneEuro2D(
  state: OneEuro2DState,
  point: { x: number; y: number },
  timestampMs: number,
): { state: OneEuro2DState; estimate: { x: number; y: number } } {
  const rx = filterAxis(state.x, point.x, timestampMs)
  const ry = filterAxis(state.y, point.y, timestampMs)
  return {
    state:    { x: rx.state, y: ry.state },
    estimate: { x: rx.value, y: ry.value },
  }
}
