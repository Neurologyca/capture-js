/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UnknownOptionError } from './errors'
import { CLIENT_OPTIONS } from './clientCore'
import { assertStartupOptions } from '../startup/options'
import {
  PREPARE_LEVELS, type CaptureCacheStatusOptions, type PrepareCaptureOptions, type PrepareLevel, type PrepareOptions,
  type RecordingPrepareOptions, type ResolvedStartup,
} from '../startup/types'


const PREPARE_KEYS: Record<keyof PrepareOptions, true> = { level: true, models: true, timeouts: true, signal: true, throwOnFailure: true }
const PREPARE_MODEL_KEYS: Record<keyof NonNullable<PrepareOptions['models']>, true> = { face: true, speech: true }
const RECORDING_PREPARE_KEYS: Record<keyof RecordingPrepareOptions, true> = { signal: true, timeouts: true, throwOnFailure: true }
const RECORDING_TIMEOUT_KEYS: Record<keyof NonNullable<RecordingPrepareOptions['timeouts']>, true> = { gateMs: true }


export const PREPARE_CAPTURE_KEYS: Record<keyof PrepareCaptureOptions, true> = {
  level: true, prepare: true, transcribe: true, tenant: true, models: true, kodec: true, startup: true,
  onStartupStage: true, onWarning: true, signal: true, throwOnFailure: true,
}


export const CACHE_STATUS_KEYS: Record<keyof CaptureCacheStatusOptions, true> = {
  transcribe: true, tenant: true, models: true, kodec: true, startup: true, onStartupStage: true, onWarning: true,
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function assertObject(v: unknown, path: string, factory: string): asserts v is Record<string, unknown> {
  if (!isObject(v)) throw new UnknownOptionError(`${factory}: ${path} must be an object (got ${v === null ? 'null' : Array.isArray(v) ? 'an array' : typeof v})`)
}


function assertKeys(obj: Record<string, unknown>, allowed: object, prefix: string, factory: string): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] === undefined || has(allowed, key)) continue
    throw new UnknownOptionError(`${factory}: unknown option ${prefix}${key} (expected one of: ${Object.keys(allowed).join(', ')})`)
  }
}

function assertCommon(o: Record<string, unknown>, factory: string): void {
  const { signal, throwOnFailure } = o
  if (signal !== undefined && !(isObject(signal) && typeof signal.aborted === 'boolean' && typeof signal.addEventListener === 'function')) {
    throw new UnknownOptionError(`${factory}: signal must be an AbortSignal`)
  }
  if (throwOnFailure !== undefined && typeof throwOnFailure !== 'boolean') {
    throw new UnknownOptionError(`${factory}: throwOnFailure must be a boolean (got ${typeof throwOnFailure})`)
  }
}

function assertLevel(level: unknown, factory: string): void {
  if (level !== undefined && !(PREPARE_LEVELS as readonly unknown[]).includes(level)) {
    throw new UnknownOptionError(`${factory}: level must be ${PREPARE_LEVELS.map((l) => `'${l}'`).join(' or ')} (got ${JSON.stringify(level)})`)
  }
}



function assertTimeouts(timeouts: unknown, factory: string): void {
  if (timeouts === undefined) return
  try { assertStartupOptions({ timeouts }, factory) } catch (e) {
    if (e instanceof UnknownOptionError) throw new UnknownOptionError(e.message.replace(/startup\.timeouts/g, 'timeouts'))
    throw e
  }
}

function assertSelection(sel: unknown, path: string, factory: string): void {
  if (sel === undefined) return
  assertObject(sel, path, factory)
  assertKeys(sel, PREPARE_MODEL_KEYS, `${path}.`, factory)
  for (const k of ['face', 'speech'] as const) {
    if (sel[k] !== undefined && typeof sel[k] !== 'boolean') throw new UnknownOptionError(`${factory}: ${path}.${k} must be a boolean (got ${typeof sel[k]})`)
  }
}

export function assertPrepareOptions(opts: unknown, ctx: { speechProvider: 'kodec' | 'none' | 'custom' }): void {
  if (opts === undefined) return
  const f = 'prepare'
  assertObject(opts, 'options', f)
  assertKeys(opts, PREPARE_KEYS, '', f)
  assertLevel(opts.level, f)
  assertCommon(opts, f)
  assertTimeouts(opts.timeouts, f)
  assertSelection(opts.models, 'models', f)
  const models = opts.models as { speech?: boolean } | undefined
  if (models?.speech === true && ctx.speechProvider !== 'kodec') {
    throw new UnknownOptionError(
      `${f}: models.speech is true but this client has no built-in kodec transcription (transcribe is off, makeStt is null or makeStt is your own): ` +
      'it would prepare a speech model that no capture would adopt.',
    )
  }
}

export function assertRecordingPrepareOptions(opts: unknown): void {
  if (opts === undefined) return
  const f = 'prepare (recording)'
  assertObject(opts, 'options', f)
  for (const k of ['models', 'level']) {
    if (opts[k] !== undefined) throw new UnknownOptionError(`${f}: ${k} means nothing in a recording: its preparation loads no models and only diagnoses the device`)
  }
  assertKeys(opts, RECORDING_PREPARE_KEYS, '', f)
  assertCommon(opts, f)
  const { timeouts } = opts
  if (timeouts === undefined) return
  assertObject(timeouts, 'timeouts', f)
  assertKeys(timeouts, RECORDING_TIMEOUT_KEYS, 'timeouts.', f)
  assertTimeouts(timeouts, f)
}

export function assertPrepareCaptureOptions(opts: unknown): void {
  const f = 'prepareCapture'
  assertObject(opts, 'options', f)
  for (const key of Object.keys(opts)) {
    if (opts[key] === undefined || has(PREPARE_CAPTURE_KEYS, key)) continue
    if (has(CLIENT_OPTIONS, key)) {
      throw new UnknownOptionError(`${f}: "${key}" means nothing without a client: prepareCapture only warms the browser's cache and takes no session, no token and no Engine address.`)
    }
    throw new UnknownOptionError(`${f}: unknown option "${key}" (expected one of: ${Object.keys(PREPARE_CAPTURE_KEYS).join(', ')})`)
  }
  if (opts.level === 'memory') {
    throw new UnknownOptionError(`${f}: level 'memory' needs a client to adopt what is loaded; without one only level 'cache' is possible`)
  }
  if (opts.level !== 'cache') throw new UnknownOptionError(`${f}: level is required and must be 'cache' (got ${JSON.stringify(opts.level)})`)
  assertCommon(opts, f)
  assertSelection(opts.prepare, 'prepare', f)
  assertStartupOptions(opts.startup, f)
}

export function assertCaptureCacheStatusOptions(opts: unknown): void {
  if (opts === undefined) return
  const f = 'captureCacheStatus'
  assertObject(opts, 'options', f)
  for (const key of Object.keys(opts)) {
    if (opts[key] === undefined || has(CACHE_STATUS_KEYS, key)) continue
    if (has(PREPARE_CAPTURE_KEYS, key)) {
      throw new UnknownOptionError(`${f}: "${key}" means nothing for a cache read: it only reads what is already in the cache and loads nothing (use prepareCapture to warm it).`)
    }
    if (has(CLIENT_OPTIONS, key)) {
      throw new UnknownOptionError(`${f}: "${key}" means nothing without a client: captureCacheStatus only reads the browser's cache and takes no session, no token and no Engine address.`)
    }
    throw new UnknownOptionError(`${f}: unknown option "${key}" (expected one of: ${Object.keys(CACHE_STATUS_KEYS).join(', ')})`)
  }
  assertStartupOptions(opts.startup, f)
}

export interface ResolvedPrepareCall {
  level: PrepareLevel
  models: { face: boolean; speech: boolean }
  timeouts: ResolvedStartup['timeouts']
  signal: AbortSignal | null
  throwOnFailure: boolean
}


const pick = (v: number | null | undefined, def: number | null): number | null => (v === undefined ? def : v)

export function resolvePrepareCall(opts: PrepareOptions | undefined, clientStartup: ResolvedStartup): ResolvedPrepareCall {
  const t = opts?.timeouts
  const c = clientStartup.timeouts
  return {
    level: opts?.level ?? 'memory',
    models: { face: opts?.models?.face ?? true, speech: opts?.models?.speech ?? false },
    timeouts: {
      vision: { stallMs: pick(t?.vision?.stallMs, c.vision.stallMs), totalMs: pick(t?.vision?.totalMs, c.vision.totalMs) },
      speech: { stallMs: pick(t?.speech?.stallMs, c.speech.stallMs), totalMs: pick(t?.speech?.totalMs, c.speech.totalMs) },
      gateMs: pick(t?.gateMs, c.gateMs),
    },
    signal: opts?.signal ?? null,
    throwOnFailure: opts?.throwOnFailure ?? false,
  }
}


const SAME: { [K in keyof ResolvedPrepareCall]: (a: ResolvedPrepareCall[K], b: ResolvedPrepareCall[K]) => boolean } = {
  level: (a, b) => a === b,
  models: (a, b) => a.face === b.face && a.speech === b.speech,
  timeouts: (a, b) => a.vision.stallMs === b.vision.stallMs && a.vision.totalMs === b.vision.totalMs
    && a.speech.stallMs === b.speech.stallMs && a.speech.totalMs === b.speech.totalMs && a.gateMs === b.gateMs,
  signal: (a, b) => a === b,
  throwOnFailure: (a, b) => a === b,
}

export function samePrepareCall(a: ResolvedPrepareCall, b: ResolvedPrepareCall): boolean {
  return (Object.keys(SAME) as (keyof ResolvedPrepareCall)[]).every((k) => (SAME[k] as (x: unknown, y: unknown) => boolean)(a[k], b[k]))
}
