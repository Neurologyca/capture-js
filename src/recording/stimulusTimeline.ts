/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { StimulusSample } from './manifest'





const EVENTS = ['playing', 'pause', 'waiting', 'seeked', 'ended', 'ratechange', 'timeupdate'] as const

export function trackStimulus(el: HTMLMediaElement, mediaMs: () => number): { samples: StimulusSample[]; stop(): void } {
  const samples: StimulusSample[] = []
  let live = true
  const push = (event: string, stimulusTimeMs = el.currentTime * 1000) => {
    if (live) samples.push({ atMediaMs: mediaMs(), stimulusTimeMs: Math.round(stimulusTimeMs), event })
  }
  const handlers = EVENTS.map((name) => [name, () => push(name)] as const)
  for (const [n, h] of handlers) el.addEventListener(n, h)
  const v = el as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, md: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (handle: number) => void }
  let handle: number | undefined
  const onFrame = (_now: number, md: { mediaTime: number }) => {
    if (!live) return
    push('frame', md.mediaTime * 1000)
    handle = v.requestVideoFrameCallback?.(onFrame)
  }
  handle = v.requestVideoFrameCallback?.(onFrame)
  return {
    samples,
    stop: () => { live = false; if (handle !== undefined) v.cancelVideoFrameCallback?.(handle); for (const [n, h] of handlers) el.removeEventListener(n, h) },
  }
}
