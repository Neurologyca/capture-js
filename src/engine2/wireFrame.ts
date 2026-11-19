/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame } from '../types'
















const asFloat32Text = (v: number): number => (Math.fround(v) === v ? +v.toPrecision(9) : v)

export function serializeFrame(frame: BackendFrame): string {
  return JSON.stringify({
    ...frame,
    landmarks: frame.landmarks.map((pt) => pt.map(asFloat32Text)),
    blendshapes: frame.blendshapes.map(asFloat32Text),
  })
}
