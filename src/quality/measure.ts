/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame } from '../types'
import { classifyFrameShape, type FrameShape } from '../engine2/frameShape'
import type { FaceLumaReading, FrameQualityFlag, QualityThresholds, QualityValues } from './flags'





export const PITCH_POSITIVE_IS_UP = false

export interface FrameMeasure {
  shape: FrameShape
  values: QualityValues
   
  obs: Record<FrameQualityFlag, boolean | null>
}

const NO_VALUES: QualityValues = {
  pitchDeg: null, yawDeg: null, rollDeg: null, insideRatio: null, faceHeightRatio: null, faceLuma: null,
}


const toDeg = (rad: number): number | null => (Number.isFinite(rad) ? Math.max(-90, Math.min(90, rad * 180 / Math.PI)) : null)

 
export function measureFrame(
  f: BackendFrame,
  faceLuma: FaceLumaReading | null,
  t: QualityThresholds,
  pitchPositiveIsUp: boolean = PITCH_POSITIVE_IS_UP,
): FrameMeasure {
  const shape = classifyFrameShape(f)
  if (shape !== 'face') {
    return {
      shape,
      values: { ...NO_VALUES },
      obs: {
        'no-face': shape === 'no-face' ? true : null,
        'head-pose': null, 'off-center': null, 'face-small': null, 'low-light': null,
      },
    }
  }

  const values: QualityValues = { ...NO_VALUES }
  let headPose: boolean | null = null
  if (f.headPose != null) {
    const p = toDeg(f.headPose.pitch)
    const y = toDeg(f.headPose.yaw)
    const r = toDeg(f.headPose.roll)
    values.pitchDeg = p
    values.yawDeg = y
    values.rollDeg = r
    const up = p === null ? null : (pitchPositiveIsUp ? p : -p)
    
    const out = (up !== null && (up > t.pitchUpDeg || -up > t.pitchDownDeg)) ||
      (y !== null && Math.abs(y) > t.yawDeg) || (r !== null && Math.abs(r) > t.rollDeg)
    headPose = out ? true : (p === null || y === null || r === null) ? null : false
  }

  let offCenter: boolean | null = null
  let faceSmall: boolean | null = null
  if (f.featuresMeta?.space === 'frame') {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    let finite = true
    for (const [x, y] of f.landmarks) {
      
      if (!Number.isFinite(x) || !Number.isFinite(y)) { finite = false; break }
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    const w = x1 - x0
    const h = y1 - y0
    
    if (finite && w > 0 && h > 0) {
      const lo = t.offCenterMarginRatio
      const hi = 1 - lo
      const iw = Math.max(0, Math.min(x1, hi) - Math.max(x0, lo))
      const ih = Math.max(0, Math.min(y1, hi) - Math.max(y0, lo))
      values.insideRatio = (iw * ih) / (w * h)
      values.faceHeightRatio = h
      offCenter = values.insideRatio < t.offCenterMinInsideRatio
      faceSmall = h < t.faceSmallMinHeightRatio
    }
  }

  let lowLight: boolean | null = null
  
  if (faceLuma != null && Number.isFinite(faceLuma.median)) {
    values.faceLuma = faceLuma.median
    if (t.lowLightMinLuma != null) lowLight = faceLuma.median < t.lowLightMinLuma
  }

  return {
    shape,
    values,
    obs: { 'no-face': false, 'head-pose': headPose, 'off-center': offCenter, 'face-small': faceSmall, 'low-light': lowLight },
  }
}
