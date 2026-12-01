/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { FaceLuma, LandmarksEvent } from '@neurologyca/kodec'
import type { FaceLumaReading } from './flags'

/**
 * What a frame source hands next to a frame, and never inside it: the frame goes to the Engine, these do not.
 */
export interface FrameExtras {
  /** The luma of the face region, or `null` when the source did not measure it. */
  faceLuma: FaceLumaReading | null
}





export function readFaceLuma(detail: unknown): FaceLumaReading | null {
  const block = (detail as Partial<Pick<LandmarksEvent, 'faceLuma'>> | null | undefined)?.faceLuma
  if (block === null || typeof block !== 'object') return null
  const b = block as { [K in keyof FaceLuma]?: unknown }
  if (typeof b.median !== 'number' || !Number.isFinite(b.median) || b.median < 0 || b.median > 255) return null
  return {
    median: b.median,
    gamma: typeof b.gamma === 'number' && Number.isFinite(b.gamma) ? b.gamma : null,
    corrected: typeof b.corrected === 'boolean' ? b.corrected : null,
  }
}
