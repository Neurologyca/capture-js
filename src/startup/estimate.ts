/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


import type { CacheState } from './types'



const MIN_FACE_ASSET_MS = 1_000






export function estimateSpeechMs(input: {
  faceAsset: { bytes: number | null; ms: number | null } | null
  weightsMb: number | null
  speechWeights: CacheState | null
}): number | null {
  const { faceAsset, weightsMb, speechWeights } = input
  if (speechWeights === 'cached') return null
  if (weightsMb === null || !Number.isFinite(weightsMb) || weightsMb <= 0) return null
  if (!faceAsset) return null
  const { bytes, ms } = faceAsset
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null
  if (ms === null || !Number.isFinite(ms) || ms < MIN_FACE_ASSET_MS) return null
  return Math.round(weightsMb * 1e6 / (bytes / ms))
}
