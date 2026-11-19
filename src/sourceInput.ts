/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { CaptureSource } from './frameSource'
import { UnknownOptionError } from './engine2/errors'







export function normalizeSource(src: MediaStream | HTMLVideoElement | CaptureSource): CaptureSource {
  const o = src as Record<string, unknown> | null
  if (o && o.type === 'frames') {
    throw new UnknownOptionError('normalizeSource cannot take a { type: "frames" } source: recorded frames are replayed through @neurologyca/capture/replay')
  }
  if (o && (o.type === 'webcam' || o.type === 'video' || o.type === 'stream')) return src as CaptureSource
  if (o && typeof o.getTracks === 'function') return { type: 'stream', stream: src as MediaStream }
  if (o && typeof o.play === 'function') return { type: 'video', el: src as HTMLVideoElement }
  return { type: 'webcam' }
}
