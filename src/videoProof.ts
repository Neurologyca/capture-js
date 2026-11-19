/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



























export interface VideoProofTarget {
  readonly captureQuality?: { fps: number | null }
}

export interface VideoProofDeps {
  
  learnedState: () => { veto?: { provisional?: boolean } | null } | null
  
  tolerableStallMs: (fps: number) => number | null
  timeoutMs?: number
  pollMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}


export const VIDEO_PROOF_TIMEOUT_MS = 3_000
const VIDEO_PROOF_POLL_MS = 100

export function makeAwaitVideoProof(deps: VideoProofDeps): (k: VideoProofTarget) => Promise<void> {
  const timeoutMs = deps.timeoutMs ?? VIDEO_PROOF_TIMEOUT_MS
  const pollMs = deps.pollMs ?? VIDEO_PROOF_POLL_MS
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = deps.now ?? (() => Date.now())
  return async (k) => {
    let provisional = false
    try { provisional = deps.learnedState()?.veto?.provisional === true } catch { return }
    if (!provisional) return
    const proves = () => {
      const fps = k.captureQuality?.fps
      return typeof fps === 'number' && (deps.tolerableStallMs(fps) ?? 0) > 0
    }
    const deadline = now() + timeoutMs
    while (!proves() && now() < deadline) await sleep(pollMs)
  }
}
