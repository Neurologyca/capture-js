/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






export const RECORDING_ORIGIN_PRECISION_MS = 50

export interface RecorderClock {
  readonly originPerf: number
  readonly originWallMs: number
  
  
  mediaMs(perfNow?: number): number
}

const realNow = { perf: () => performance.now(), wall: () => Date.now() }

export function startRecorderClock(now: { perf(): number; wall(): number } = realNow): RecorderClock {
  const originPerf = now.perf()
  const originWallMs = now.wall()
  return { originPerf, originWallMs, mediaMs: (p = now.perf()) => Math.round(p - originPerf) }
}
