/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { CaptureSource } from '../frameSource'
import { CaptureStartError } from './errors'














export const PAUSED_VIDEO_GRACE_MS = 500













export async function assertVideoPlaying(
  source: CaptureSource,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<void> {
  if (source.type !== 'video') return
  const el = source.el
  if (el.ended) {
    
    
    throw new CaptureStartError(
      'the <video> source had already ended by the time the capture could read it — a short clip can ' +
      'finish while the model is still loading. Rewind it (`video.currentTime = 0`) and play it again ' +
      'before step.start(), or use a longer file.',
      { stage: 'source', reason: 'paused' },
    )
  }
  if (!el.paused) return
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let onPlay: () => void = () => {}
  const started = new Promise<void>((resolve) => { onPlay = resolve; el.addEventListener('play', onPlay) })
  try {
    await Promise.race([started, sleep(PAUSED_VIDEO_GRACE_MS)])
  } finally {
    el.removeEventListener('play', onPlay)
  }
  if (el.paused) {
    
    
    
    
    throw new CaptureStartError(
      `the <video> source is paused, so it produces no frames. Start it with \`video.play()\` from ` +
      `onStarted — the callback that hands you the element once the capture is ready for it. If you ` +
      `already do, the browser probably refused it: its autoplay policy blocks an unmuted video without ` +
      `a recent user gesture — set \`video.muted = true\`, or check the promise play() returns. ` +
      `Starting it BEFORE calling captureProtocol() makes it play through the SDK's own setup ` +
      `(the first seconds of the file are never captured). Waited ${PAUSED_VIDEO_GRACE_MS} ms after the ` +
      `source had started.`,
      { stage: 'source', reason: 'paused' },
    )
  }
}












export function isStallOfEndedVideo(code: string, source: CaptureSource): boolean {
  return code === 'capture-stalled' && source.type === 'video' && source.el.ended === true
}
