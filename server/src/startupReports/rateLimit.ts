/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



const WINDOW_MS = 60_000

const MAX_KEYS = 10_000


export interface RateWindow { check(key: string, now: number): boolean; record(key: string, now: number): void }

export function slidingWindow(limit: number): RateWindow {
  const hits = new Map<string, number[]>()
  const live = (key: string, now: number): number[] => {
    const cutoff = now - WINDOW_MS
    const list = hits.get(key) ?? []
    let i = 0
    while (i < list.length && list[i] <= cutoff) i++
    return i > 0 ? list.slice(i) : list
  }
  return {
    check: (key, now) => live(key, now).length < limit,
    record(key, now) {
      const list = live(key, now)
      list.push(now)
      hits.delete(key) 
      hits.set(key, list)
      for (const k of hits.keys()) {
        if (hits.size <= MAX_KEYS) break
        hits.delete(k)
      }
    },
  }
}
