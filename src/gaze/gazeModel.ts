/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


















export interface ModelInputs {
  irisX: number      
  irisY: number      
  headPitch: number  
  headYaw: number    
  faceY: number      
  lidOpen: number    
}

export interface ModelSample extends ModelInputs { screenX: number; screenY: number }

const YAW_TO_IRIS_X = 0.3
const PITCH_TO_IRIS_Y = 0.18
const FACE_Y_TO_IRIS_Y = 0.22

const LAMBDA = 1e-3

const TERM_CLAMP = 6
const MIN_SAMPLES = 10

function terms(s: ModelInputs): { x: number[]; y: number[] } {
  const ix = s.irisX + YAW_TO_IRIS_X * s.headYaw
  const iy = s.irisY + PITCH_TO_IRIS_Y * s.headPitch + FACE_Y_TO_IRIS_Y * s.faceY
  const op = s.lidOpen
  return {
    x: [ix, iy, ix * ix, ix * iy],
    y: [iy, ix, op, iy * iy, ix * iy, op * op, op * iy],
  }
}

interface Axis { w: number[]; mu: number[]; sd: number[] }

export interface GazeModel { x: Axis; y: Axis }

function solve(A: number[][], b: number[]): number[] {
  const d = b.length, M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < d; c++) {
    let p = c
    for (let r = c + 1; r < d; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < d; r++) {
      const k = M[r][c] / (M[c][c] || 1e-12)
      for (let q = c; q <= d; q++) M[r][q] -= k * M[c][q]
    }
  }
  const w = new Array<number>(d).fill(0)
  for (let i = d - 1; i >= 0; i--) {
    let v = M[i][d]
    for (let j = i + 1; j < d; j++) v -= M[i][j] * w[j]
    w[i] = v / (M[i][i] || 1e-12)
  }
  return w
}

function fitAxis(X: number[][], y: number[]): Axis {
  const n = X.length, d = X[0].length
  const mu = Array.from({ length: d }, (_, j) => X.reduce((s, r) => s + r[j], 0) / n)
  const sd = Array.from({ length: d }, (_, j) => Math.max(1e-9, Math.sqrt(X.reduce((s, r) => s + (r[j] - mu[j]) ** 2, 0) / n)))
  const Z = X.map((r) => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])])
  const A = Array.from({ length: d + 1 }, (_, i) => Array.from({ length: d + 1 }, (_, j) =>
    Z.reduce((s, r) => s + r[i] * r[j], 0) + (i === j && i > 0 ? LAMBDA * n : 0)))
  const b = Array.from({ length: d + 1 }, (_, i) => Z.reduce((s, r, k) => s + r[i] * y[k], 0))
  return { w: solve(A, b), mu, sd }
}

function predictAxis(a: Axis, row: number[]): number {
  return a.w[0] + row.reduce((s, v, j) => s + a.w[j + 1] * Math.max(-TERM_CLAMP, Math.min(TERM_CLAMP, (v - a.mu[j]) / a.sd[j])), 0)
}


export function fitGazeModel(samples: ModelSample[]): GazeModel | null {
  if (samples.length < MIN_SAMPLES) return null
  const t = samples.map(terms)
  return {
    x: fitAxis(t.map((q) => q.x), samples.map((s) => s.screenX)),
    y: fitAxis(t.map((q) => q.y), samples.map((s) => s.screenY)),
  }
}


export function predictGaze(m: GazeModel, s: ModelInputs): { x: number; y: number } {
  const t = terms(s)
  const clamp = (v: number) => Math.max(0, Math.min(100, v))
  return { x: clamp(predictAxis(m.x, t.x)), y: clamp(predictAxis(m.y, t.y)) }
}
