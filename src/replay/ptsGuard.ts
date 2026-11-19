/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */














const TS_MP_INITIAL = 0

const advancesOneMicro = (before: number, now: number): boolean => {
  const a = before * 1000, b = now * 1000
  return Math.floor(b) > Math.floor(a) && Math.round(b) > Math.round(a)
}

const markOf = (ptsMs: number, firstPts: number): number => ptsMs - firstPts + TS_MP_INITIAL + 1



export function kodecAcceptsPts(firstPts: number | null, lastPts: number, ptsMs: number): boolean {
  if (!(ptsMs > lastPts)) return false
  
  if (firstPts === null) return true
  return advancesOneMicro(markOf(lastPts, firstPts), markOf(ptsMs, firstPts))
}
