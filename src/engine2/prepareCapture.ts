/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






import { resolveStartup } from '../startup/options'
import type {
  CaptureCacheStatusOptions, PrepareCacheStatus, PrepareCaptureOptions, PrepareOptions, PrepareResult, ResolvedStartup,
} from '../startup/types'
import type { TranscribeConfig } from '../stt'
import { mergeTranscribeConfig, startupLanguageContext } from './clientCore'
import { UnknownOptionError } from './errors'
import { createPreparer, type PrepareSeams, type Preparer } from './preparer'
import {
  assertCaptureCacheStatusOptions, assertPrepareCaptureOptions, resolvePrepareCall, samePrepareCall, type ResolvedPrepareCall,
} from './prepareOptions'


export type { CaptureCacheStatusOptions, PrepareCaptureOptions } from '../startup/types'

type Config = Pick<PrepareCaptureOptions, 'transcribe' | 'tenant' | 'models' | 'kodec' | 'startup' | 'onStartupStage' | 'onWarning'>



interface Resolved {
  transcribe: TranscribeConfig | null
  startup: ResolvedStartup
  models: Config['models']
  kodec: Config['kodec']
  onStartupStage: Config['onStartupStage']
  onWarning: Config['onWarning']
}

function resolveConfig(o: Config): Resolved {
  const transcribe = mergeTranscribeConfig(o.transcribe, o.tenant?.transcribe)
  return {
    transcribe,
    startup: resolveStartup(o.startup, startupLanguageContext(transcribe?.language)),
    models: o.models, kodec: o.kodec, onStartupStage: o.onStartupStage, onWarning: o.onWarning,
  }
}

function preparerFor(r: Resolved, seams: PrepareSeams | undefined): Preparer {
  return createPreparer({
    transcribe: r.transcribe,
    speechProvider: r.transcribe === null ? 'none' : 'kodec',
    models: r.models, kodec: r.kodec, startup: r.startup,
    onStartupStage: r.onStartupStage, onWarning: r.onWarning,
    now: () => Date.now(), wallNow: () => Date.now(),
    ...(seams ? { seams } : {}),
  })
}


function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  if (ka.length !== kb.length) return false
  return ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}





interface Running { call: ResolvedPrepareCall; config: Resolved; seams: PrepareSeams | undefined; promise: Promise<PrepareResult> }

const running = new Set<Running>()

/** @internal */
export function runPrepareCapture(opts: PrepareCaptureOptions, seams?: PrepareSeams): Promise<PrepareResult> {
  try {
    assertPrepareCaptureOptions(opts)
    const config = resolveConfig(opts)
    if (opts.prepare?.speech === true && config.transcribe === null) {
      throw new UnknownOptionError(
        'prepareCapture: prepare.speech is true but transcription is off (neither transcribe nor tenant.transcribe turns ' +
        'it on): there is no speech model to warm.',
      )
    }
    const prepareOpts: PrepareOptions = {
      level: 'cache',
      ...(opts.prepare ? { models: opts.prepare } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.throwOnFailure !== undefined ? { throwOnFailure: opts.throwOnFailure } : {}),
    }
    const call = resolvePrepareCall(prepareOpts, config.startup)
    for (const r of running) {
      if (r.seams === seams && samePrepareCall(r.call, call) && sameValue(r.config, config)) return r.promise
    }
    const promise = preparerFor(config, seams).prepare(prepareOpts)
    const entry: Running = { call, config, seams, promise }
    running.add(entry)
    const settle = (): void => { running.delete(entry) }
    promise.then(settle, settle)
    return promise
  } catch (e) {
    return Promise.reject(e)
  }
}

/** @internal */
export function runCaptureCacheStatus(opts: CaptureCacheStatusOptions | undefined, seams?: PrepareSeams): Promise<PrepareCacheStatus> {
  try {
    assertCaptureCacheStatusOptions(opts)
    
    return preparerFor(resolveConfig({ ...opts, onStartupStage: undefined }), seams).cacheStatus()
  } catch (e) {
    return Promise.reject(e)
  }
}

/**
 * Warms the browser's cache with the face model (and, if asked, the speech model) without a client, for a page that
 * comes before the capture page. Takes the same configuration keys as `createProtocolClient`. Never calls the Engine. An identical call while one
 * runs returns the same promise.
 */
export function prepareCapture(opts: PrepareCaptureOptions): Promise<PrepareResult> {
  return runPrepareCapture(opts)
}

/**
 * What is already in the browser's cache, piece by piece, for the configuration given. No network, no download,
 * no report. Bounded by `startup.timeouts.gateMs`: when it passes, `sttRuntime` is `'unknown'` if kodec's gate has not
 * answered, and every piece is `'unknown'` if the cache itself has not.
 */
export function captureCacheStatus(opts?: CaptureCacheStatusOptions): Promise<PrepareCacheStatus> {
  return runCaptureCacheStatus(opts)
}
