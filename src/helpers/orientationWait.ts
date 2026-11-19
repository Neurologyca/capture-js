/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { browserOrientation, waitForPortrait } from '../recording/orientation'




export async function waitForPortraitOrientation(opts: { handheld?: boolean; signal?: AbortSignal } = {}): Promise<{ handheld: boolean | null; waited: boolean }> {
  if (opts.handheld === false) return { handheld: false, waited: false }
  
  
  if (typeof window === 'undefined') return { handheld: opts.handheld ?? null, waited: false }
  const src = browserOrientation(window, typeof navigator !== 'undefined' ? navigator : undefined, opts.handheld)
  if (src.handheld === false) return { handheld: false, waited: false }
  if (src.isPortrait()) return { handheld: src.handheld, waited: false }
  await waitForPortrait(src, opts.signal)
  return { handheld: src.handheld, waited: true }
}
