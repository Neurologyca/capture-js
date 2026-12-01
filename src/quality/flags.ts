/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
/** Every quality flag, in the order that breaks ties between flags of the same duration. */
export const QUALITY_FLAGS = ['no-face', 'head-pose', 'off-center', 'face-small', 'low-light', 'no-frames', 'hidden'] as const

export type QualityFlag = typeof QUALITY_FLAGS[number]

 
export type FrameQualityFlag = 'no-face' | 'head-pose' | 'off-center' | 'face-small' | 'low-light'

 
export type SessionQualityFlag = 'no-frames' | 'hidden'

/** The limits the per-frame flags are compared against. Angles are degrees (0, 90]; ratios are fractions of the frame. */
export interface QualityThresholds {
  /** Head pitched up by more than this many degrees. */
  pitchUpDeg: number
  /** Head pitched down by more than this many degrees. */
  pitchDownDeg: number
  /** Head turned left or right by more than this many degrees. */
  yawDeg: number
  /** Head tilted sideways by more than this many degrees. */
  rollDeg: number
  /** Margin, per side, of the frame the face box is expected to be inside of, in [0, 0.5). */
  offCenterMarginRatio: number
  /** Minimum fraction of the face box that must be inside the frame minus the margin, in (0, 1]. */
  offCenterMinInsideRatio: number
  /** Minimum face box height as a fraction of the frame height, in (0, 1]. */
  faceSmallMinHeightRatio: number
  /** Minimum median luma of the face (0-255) before `low-light` is raised; `null` does not evaluate it. */
  lowLightMinLuma: number | null
}


export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  pitchUpDeg: 10,
  pitchDownDeg: 20,
  yawDeg: 35,
  rollDeg: 20,
  offCenterMarginRatio: 0.07,
  offCenterMinInsideRatio: 0.8,
  faceSmallMinHeightRatio: 0.15,
  lowLightMinLuma: null,
}

/** The values read from one frame; `null` is "not read", never zero. Angles are degrees as the codec reports them. */
export interface QualityValues {
  pitchDeg: number | null
  yawDeg: number | null
  rollDeg: number | null
  insideRatio: number | null
  faceHeightRatio: number | null
  faceLuma: number | null
}

/** The luma reading of the face region of a frame. */
export interface FaceLumaReading {
  median: number
  gamma: number | null
  corrected: boolean | null
}
