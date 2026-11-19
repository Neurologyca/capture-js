/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { RecordingManifest, StimulusSample } from '../recording/manifest'

export function stimulusTimeAt(samples: readonly StimulusSample[], atMediaMs: number): number | null {
  let last: StimulusSample | null = null
  let playing = false
  let ended = false
  for (const s of samples) {
    if (s.atMediaMs > atMediaMs) break
    last = s
    if (s.event === 'playing' || s.event === 'frame') { playing = true; ended = false }
    else if (s.event === 'pause' || s.event === 'waiting') playing = false
    else if (s.event === 'ended') { playing = false; ended = true }
    else if (s.event === 'seeked') ended = false
  }
  if (!last || ended) return null
  return Math.round(last.stimulusTimeMs + (playing ? atMediaMs - last.atMediaMs : 0))
}

export function mediaTimeForFrame(m: RecordingManifest, atMediaMs: number): number | null {
  const step = m.steps.find((s) => atMediaMs >= s.startMediaMs && atMediaMs < s.endMediaMs)
  if (!step) return null
  const st = m.stimulus.find((x) => x.order === step.order)
  return st ? stimulusTimeAt(st.samples, atMediaMs) : null
}