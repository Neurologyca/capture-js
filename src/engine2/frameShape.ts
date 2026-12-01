/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame } from '../types'

export type FrameShape = 'face' | 'no-face' | 'malformed'



const LANDMARKS = 478
const BLENDSHAPES = 52



export function classifyFrameShape(f: BackendFrame): FrameShape {
  const l = f.landmarks?.length ?? 0
  const b = f.blendshapes?.length ?? 0
  if (l === 0 && b === 0) return 'no-face'
  if (l === LANDMARKS && b === BLENDSHAPES) return 'face'
  return 'malformed'
}
