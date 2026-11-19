/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { HciMeans } from '../types'











export function parseResults(body: unknown): { hcis: HciMeans; hcisByStep: Record<string, HciMeans>; frameCount: number } {
  const root = (body && typeof body === 'object' ? body : null) as Record<string, unknown> | null
  const raw = (root?.rawResults ?? null) as Record<string, unknown> | null

  const sums: Record<string, number> = {}
  const counts: Record<string, number> = {}
  const hcisByStep: Record<string, HciMeans> = {}
  let frameCount = 0

  if (raw && typeof raw === 'object') {
    for (const [stepKey, step] of Object.entries(raw)) {
      if (!step || typeof step !== 'object') continue
      const stepSums: Record<string, number> = {}
      const stepCounts: Record<string, number> = {}
      for (const [frameKey, frame] of Object.entries(step as Record<string, unknown>)) {
        if (frameKey === 'stepType' || !frame || typeof frame !== 'object') continue
        const hcis = (frame as Record<string, unknown>).hcis
        if (!hcis || typeof hcis !== 'object') continue
        frameCount++
        for (const [k, v] of Object.entries(hcis as Record<string, unknown>)) {
          if (typeof v !== 'number' || !Number.isFinite(v)) continue
          
          
          
          sums[k] = (sums[k] ?? 0) + v
          counts[k] = (counts[k] ?? 0) + 1
          stepSums[k] = (stepSums[k] ?? 0) + v
          stepCounts[k] = (stepCounts[k] ?? 0) + 1
        }
      }
      if (Object.keys(stepSums).length > 0) {
        const m: HciMeans = {}
        for (const k of Object.keys(stepSums)) m[k] = stepSums[k] / stepCounts[k]
        hcisByStep[stepKey] = m
      }
    }
  }

  if (frameCount > 0) {
    const hcis: HciMeans = {}
    for (const k of Object.keys(sums)) hcis[k] = sums[k] / counts[k]
    return { hcis, hcisByStep, frameCount }
  }

  
  const agg = (root?.aggResults ?? null) as Record<string, { mean?: Record<string, number> }> | null
  const aggByStep: Record<string, HciMeans> = {}
  const aggSums: Record<string, number> = {}
  const aggCounts: Record<string, number> = {}
  if (agg && typeof agg === 'object') {
    for (const [stepKey, step] of Object.entries(agg)) {
      if (!step?.mean || typeof step.mean !== 'object') continue
      
      
      const stepMean: HciMeans = {}
      for (const [k, v] of Object.entries(step.mean)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) continue
        stepMean[k] = v
        aggSums[k] = (aggSums[k] ?? 0) + v
        
        
        aggCounts[k] = (aggCounts[k] ?? 0) + 1
      }
      if (Object.keys(stepMean).length > 0) aggByStep[stepKey] = stepMean
    }
  }
  const hcis: HciMeans = {}
  
  for (const k of Object.keys(aggSums)) hcis[k] = aggSums[k] / aggCounts[k]
  return { hcis, hcisByStep: aggByStep, frameCount: 0 }
}
