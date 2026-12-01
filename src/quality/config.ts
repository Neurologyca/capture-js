/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UnknownOptionError } from '../engine2/errors'
import { DEFAULT_QUALITY_THRESHOLDS, QUALITY_FLAGS, type QualityThresholds } from './flags'
import type { StopOnConfig } from './monitor'

export interface QualityFlagsConfig {
  /** Overrides of the limits the flags are compared against, one by one. */
  thresholds?: Partial<QualityThresholds>
  /** How long a flag must hold before it is raised, in ms. Default 500. */
  raiseMs?: number
  /** How long a flag must be gone before it is cleared, in ms. Default 500. */
  clearMs?: number
  /** A silence between frames longer than this, in ms, breaks every streak instead of adding to it. Default 1000. */
  gapMs?: number
}

/** `false` turns the quality flags off. */
export type QualityFlagsOption = false | QualityFlagsConfig

export interface ResolvedQualityConfig {
  thresholds: QualityThresholds
  raiseMs: number
  clearMs: number
  gapMs: number
}

const KEYS = ['thresholds', 'raiseMs', 'clearMs', 'gapMs'] as const
const THRESHOLD_KEYS = Object.keys(DEFAULT_QUALITY_THRESHOLDS) as (keyof QualityThresholds)[]

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function defined<T extends object>(o: T | undefined): Partial<T> {
  if (o == null) return {}
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}

const RANGES: Record<keyof QualityThresholds, { ok: (v: number) => boolean; text: string }> = {
  pitchUpDeg: { ok: v => v > 0 && v <= 90, text: 'in (0, 90]' },
  pitchDownDeg: { ok: v => v > 0 && v <= 90, text: 'in (0, 90]' },
  yawDeg: { ok: v => v > 0 && v <= 90, text: 'in (0, 90]' },
  rollDeg: { ok: v => v > 0 && v <= 90, text: 'in (0, 90]' },
  offCenterMarginRatio: { ok: v => v >= 0 && v < 0.5, text: 'in [0, 0.5)' },
  offCenterMinInsideRatio: { ok: v => v > 0 && v <= 1, text: 'in (0, 1]' },
  faceSmallMinHeightRatio: { ok: v => v > 0 && v <= 1, text: 'in (0, 1]' },
  lowLightMinLuma: { ok: v => v > 0 && v <= 255, text: 'in (0, 255] or null' },
}



export function resolveQualityConfig(
  client: QualityFlagsOption | undefined,
  call: QualityFlagsOption | undefined,
  where: string,
  rangeError: (msg: string) => Error,
): ResolvedQualityConfig | null {
  const c = call
  const k = client
  if (c === false) return null
  if (c == null && k === false) return null
  const layers = [k || undefined, c || undefined]
  for (const layer of layers) {
    if (layer == null) continue
    for (const key of Object.keys(layer)) {
      if (!(KEYS as readonly string[]).includes(key)) {
        throw new UnknownOptionError(`${where}: unknown option "${key}"; known: ${KEYS.join(', ')}`)
      }
    }
    for (const key of Object.keys(layer.thresholds ?? {})) {
      if (!(THRESHOLD_KEYS as string[]).includes(key)) {
        throw new UnknownOptionError(`${where}.thresholds: unknown option "${key}"; known: ${THRESHOLD_KEYS.join(', ')}`)
      }
    }
  }
  const [a, b] = layers
  
  const thresholds: QualityThresholds = { ...DEFAULT_QUALITY_THRESHOLDS, ...defined(a?.thresholds), ...defined(b?.thresholds) }
  const out: ResolvedQualityConfig = {
    thresholds,
    raiseMs: b?.raiseMs ?? a?.raiseMs ?? 500,
    clearMs: b?.clearMs ?? a?.clearMs ?? 500,
    gapMs: b?.gapMs ?? a?.gapMs ?? 1000,
  }
  for (const key of ['raiseMs', 'clearMs'] as const) {
    if (!num(out[key]) || out[key] < 0) throw rangeError(`${where}.${key} must be a finite number of ms >= 0, got ${String(out[key])}`)
  }
  if (!num(out.gapMs) || out.gapMs <= 0) throw rangeError(`${where}.gapMs must be a finite number of ms > 0, got ${String(out.gapMs)}`)
  for (const key of THRESHOLD_KEYS) {
    const v = thresholds[key]
    if (key === 'lowLightMinLuma' && v === null) continue
    if (!num(v) || !RANGES[key].ok(v)) {
      throw rangeError(`${where}.thresholds.${key} must be ${RANGES[key].text}, got ${String(v)}`)
    }
  }
  return out
}



export function resolveStopOn(
  stopOn: unknown,
  quality: ResolvedQualityConfig | null,
  rangeError: (msg: string) => Error,
  where?: string,
): StopOnConfig | null {
  if (stopOn === undefined) return null
  if (stopOn === null || typeof stopOn !== 'object' || Array.isArray(stopOn)) {
    throw rangeError(`stopOn must be an object of quality flag → ms, got ${Array.isArray(stopOn) ? 'an array' : String(stopOn)}`)
  }
  const entries = Object.entries(stopOn as Record<string, unknown>).filter(([key, v]) =>
    v !== undefined || !(QUALITY_FLAGS as readonly string[]).includes(key))
  if (entries.length === 0) return null
  const out: StopOnConfig = {}
  for (const [key, v] of entries) {
    if (!(QUALITY_FLAGS as readonly string[]).includes(key)) {
      throw new UnknownOptionError(`${where ? `${where}.` : ''}stopOn: unknown flag "${key}"; known: ${QUALITY_FLAGS.join(', ')}`)
    }
    if (!num(v) || v <= 0) throw rangeError(`stopOn.${key} must be a finite number of ms > 0, got ${String(v)}`)
    out[key as keyof StopOnConfig] = v
  }
  if (quality === null) throw rangeError('stopOn needs the quality flags: it cannot be used with qualityFlags: false')
  return out
}
