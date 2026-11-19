/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




import type { DeviceCheck, DeviceCheckId, StartupReport } from './types'

export type { DeviceCheckId } from './types'


export interface DeviceEnv {
  isSecureContext?: boolean
  mediaDevices?: unknown
  WebAssembly?: typeof WebAssembly
  AudioWorkletNode?: unknown
  storage?: { persisted?: () => Promise<boolean>; estimate?: () => Promise<{ quota?: number; usage?: number }> }
  indexedDB?: Pick<IDBFactory, 'open' | 'deleteDatabase'>
}



export const PROBE_DB = 'neurologyca-capture-probe'


export const RECORDING_QUOTA_WARN_MB = 150

export type SpeechPrefetchHeldBack = 'webkit' | 'no-window' | null


export interface KodecProbe {
  capabilities(): Promise<{
    captureRoute: 'mstp' | 'rvfc' | null
    transcription: {
      possible: boolean
      blocker: string | null
      effectiveExecutor: 'webgpu' | 'wasm' | null
      
      
      
      
      executorAfterVeto?: 'webgpu' | 'wasm' | null
      expectedArtifact: 'webgpu' | 'plain' | 'explicit' | null
      
      weightsMb: number | null
      
      vetoProvisional: boolean | null
      jspi: boolean
      jspiHeldBack?: boolean
      
      
      speechPrefetchHeldBack?: SpeechPrefetchHeldBack
      runtimeOrt: 'jspi' | null
      exhausted: boolean
    }
  }>
  learned(): { veto: 'none' | 'provisional' | 'definitive'; attemptInFlight: boolean; storageAvailable: boolean } | null
}

export interface DiagnoseOptions {
  env?: DeviceEnv
  
  gateMs: number | null
  
  kodec?: KodecProbe
  
  canRecordMp4?: () => boolean
  
  
  recordingStorage?: boolean
  transcriptionRequested: boolean
}

export interface DeviceDiagnosis {
  checks: DeviceCheck[]
  
  capture: 'ok' | 'degraded' | 'unsupported' | null
  learned: StartupReport['learned']
  gate: Omit<NonNullable<StartupReport['transcriptionGate']>, 'pending'> | null
  
  
  weightsMb: number | null
  
  
  speechPrefetchHeldBack?: SpeechPrefetchHeldBack
  
  
  kodecAnswered?: boolean
  
  
  
  
  
  speechExecutor?: 'webgpu' | 'wasm' | null
}

type Caps = Awaited<ReturnType<KodecProbe['capabilities']>>

const executorOf = (t: Caps['transcription'] | null): 'webgpu' | 'wasm' | null => {
  
  
  const e = t?.effectiveExecutor ?? t?.executorAfterVeto
  return e === 'webgpu' || e === 'wasm' ? e : null
}





const WASM_SIMD_MODULE = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]


const MAX_TIMEOUT_MS = 2_147_483_647


const BLOCKING: ReadonlySet<string> = new Set(['secure-context', 'get-user-media', 'capture-route', 'media-recorder-mp4'])


const RECORD_BLOCKING: ReadonlySet<string> = new Set([...BLOCKING, 'indexeddb'])

function defaultEnv(): DeviceEnv {
  const g = globalThis as unknown as {
    isSecureContext?: boolean; WebAssembly?: typeof WebAssembly; AudioWorkletNode?: unknown
    navigator?: { mediaDevices?: unknown; storage?: DeviceEnv['storage'] }
  }
  return {
    isSecureContext: g.isSecureContext,
    mediaDevices: g.navigator?.mediaDevices,
    WebAssembly: g.WebAssembly,
    AudioWorkletNode: g.AudioWorkletNode,
    storage: g.navigator?.storage,
  }
}

const check = (id: DeviceCheckId, status: DeviceCheck['status'], measured: DeviceCheck['measured'], reason: string | null = null): DeviceCheck =>
  ({ id, status, measured, reason })


const unknownFor = (id: DeviceCheckId, stillOut: boolean): DeviceCheck =>
  check(id, 'unknown', null, stillOut ? 'no-answer' : 'error')

function simdCheck(wasm: typeof WebAssembly | undefined): DeviceCheck {
  if (!wasm || typeof wasm.validate !== 'function') return check('wasm-simd', 'fail', null, 'no-webassembly')
  try {
    const ok = wasm.validate(new Uint8Array(WASM_SIMD_MODULE))
    return ok ? check('wasm-simd', 'pass', true) : check('wasm-simd', 'warn', false, 'no-simd')
  } catch {
    return check('wasm-simd', 'unknown', null, 'error')
  }
}

function verdict(checks: DeviceCheck[], record: boolean): DeviceDiagnosis['capture'] {
  const blocking = record ? RECORD_BLOCKING : BLOCKING
  if (checks.some((c) => blocking.has(c.id) && c.status === 'fail')) return 'unsupported'
  
  if (checks.some((c) => blocking.has(c.id) && c.status === 'unknown')) return null
  
  const capture = new Set<string>(['secure-context', 'get-user-media', 'capture-route', 'wasm-simd', 'media-recorder-mp4'])
  
  if (record) { capture.add('storage-persisted'); capture.add('storage-quota') }
  return checks.some((c) => capture.has(c.id) && (c.status === 'warn' || c.status === 'fail')) ? 'degraded' : 'ok'
}



export function startDiagnosis(opts: DiagnoseOptions): { snapshot(): DeviceDiagnosis; done: Promise<DeviceDiagnosis> } {
  const env = opts.env ?? defaultEnv()
  const record = opts.canRecordMp4 !== undefined
  
  let caps: Caps | null | undefined
  let persisted: boolean | null | undefined
  let over = false
  const storageChecks = record && opts.recordingStorage === true
  
  let idbState: 'pass' | 'error' | undefined
  
  let freeMb: number | null | undefined
  
  
  let idb: DeviceEnv['indexedDB']
  if (storageChecks) {
    try {
      idb = opts.env ? opts.env.indexedDB : (globalThis as { indexedDB?: DeviceEnv['indexedDB'] }).indexedDB
    } catch { idb = undefined }
  }
  const idbUsable = !!idb && typeof idb.open === 'function'

  let learned: ReturnType<KodecProbe['learned']> | undefined
  try { learned = opts.kodec ? opts.kodec.learned() : null } catch { learned = null }
  let mp4: boolean | null = null
  if (opts.canRecordMp4) { try { mp4 = opts.canRecordMp4() === true } catch { mp4 = null } }
  const secure = env.isSecureContext
  const gum = typeof (env.mediaDevices as { getUserMedia?: unknown } | null | undefined)?.getUserMedia === 'function'
  const simd = simdCheck(env.WebAssembly)
  const worklet = typeof env.AudioWorkletNode === 'function'

  const assemble = (): DeviceDiagnosis => {
    const checks: DeviceCheck[] = [
      secure === true ? check('secure-context', 'pass', true)
        : check('secure-context', 'fail', typeof secure === 'boolean' ? secure : null, 'not-secure'),
      gum ? check('get-user-media', 'pass', true) : check('get-user-media', 'fail', false, 'no-get-user-media'),
    ]
    if (opts.kodec) {
      const c = caps ?? null
      checks.push(c ? (c.captureRoute !== null ? check('capture-route', 'pass', c.captureRoute)
        : check('capture-route', 'fail', null, 'no-capture-route')) : unknownFor('capture-route', caps === undefined))
      if (opts.transcriptionRequested && !record) {
        if (!c) checks.push(unknownFor('webgpu-adapter', caps === undefined))
        else {
          const t = c.transcription
          
          checks.push(t.effectiveExecutor === 'webgpu' ? check('webgpu-adapter', 'pass', 'webgpu')
            : t.blocker === 'no-webgpu' ? check('webgpu-adapter', 'fail', t.effectiveExecutor, 'no-webgpu')
              : check('webgpu-adapter', 'warn', t.effectiveExecutor, t.blocker))
        }
      }
      if (!c) checks.push(unknownFor('jspi', caps === undefined))
      
      else if (opts.transcriptionRequested && c.transcription.jspiHeldBack === true) checks.push(check('jspi', 'warn', c.transcription.jspi, 'held-back'))
      
      else if (opts.transcriptionRequested && c.transcription.runtimeOrt === 'jspi') checks.push(check('jspi', 'warn', c.transcription.jspi, 'untested-path'))
      else checks.push(check('jspi', 'pass', c.transcription.jspi))
    }
    checks.push(simd)
    if (!record) checks.push(worklet ? check('audio-worklet', 'pass', true) : check('audio-worklet', 'warn', false, 'no-audio-worklet'))
    checks.push(persisted === true ? check('storage-persisted', 'pass', true)
      : persisted === false ? check('storage-persisted', 'warn', false, 'not-persisted')
        : !env.storage || typeof env.storage.persisted !== 'function' ? check('storage-persisted', 'unknown', null, 'unavailable')
          : unknownFor('storage-persisted', persisted === undefined))
    if (record) {
      checks.push(mp4 === true ? check('media-recorder-mp4', 'pass', true)
        : mp4 === false ? check('media-recorder-mp4', 'fail', false, 'no-mp4') : check('media-recorder-mp4', 'unknown', null, 'error'))
    }
    if (storageChecks) {
      checks.push(!idbUsable ? check('indexeddb', 'fail', false, 'unavailable')
        : idbState === 'pass' ? check('indexeddb', 'pass', true)
          : idbState === 'error' ? check('indexeddb', 'fail', false, 'error') : unknownFor('indexeddb', true))
      checks.push(typeof freeMb === 'number'
        ? (freeMb < RECORDING_QUOTA_WARN_MB ? check('storage-quota', 'warn', freeMb, 'low') : check('storage-quota', 'pass', freeMb))
        : !env.storage || typeof env.storage.estimate !== 'function' ? check('storage-quota', 'unknown', null, 'unavailable')
          : unknownFor('storage-quota', freeMb === undefined))
    }
    const t = caps ? caps.transcription : null
    return {
      checks,
      capture: verdict(checks, record),
      learned: opts.kodec ? {
        ladderExhausted: t ? t.exhausted : null,
        veto: learned ? learned.veto : null,
        attemptInFlight: learned ? learned.attemptInFlight : null,
        storageAvailable: learned ? learned.storageAvailable : null,
      } : null,
      gate: opts.kodec && opts.transcriptionRequested && t
        ? { possible: t.possible, blocker: t.blocker, effectiveExecutor: t.effectiveExecutor, expectedArtifact: t.expectedArtifact, vetoProvisional: t.vetoProvisional ?? null }
        : null,
      weightsMb: t && typeof t.weightsMb === 'number' ? t.weightsMb : null,
      ...(t && t.speechPrefetchHeldBack !== undefined ? { speechPrefetchHeldBack: t.speechPrefetchHeldBack } : {}),
      ...(opts.kodec ? { kodecAnswered: caps !== undefined } : {}),
      ...(opts.kodec && caps !== undefined ? { speechExecutor: executorOf(t) } : {}),
    }
  }

  const asks: Promise<void>[] = []
  const kodec = opts.kodec
  if (kodec) {
    asks.push(Promise.resolve().then(() => kodec.capabilities()).then(
      (v) => { if (!over) caps = v },
      () => { if (!over) caps = null },
    ))
  }
  const storage = env.storage
  if (storage && typeof storage.persisted === 'function') {
    asks.push(Promise.resolve().then(() => storage.persisted!()).then(
      (v) => { if (!over) persisted = v === true ? true : v === false ? false : null },
      () => { if (!over) persisted = null },
    ))
  }

  if (storageChecks && idbUsable) {
    const factory = idb!
    asks.push(new Promise<void>((resolve) => {
      const settle = (v: 'pass' | 'error'): void => { if (!over) idbState = v; resolve() }
      let req: IDBOpenDBRequest
      try { req = factory.open(PROBE_DB) } catch { settle('error'); return }
      
      req.onsuccess = () => {
        try { req.result.close() } catch {   }
        try {
          const del = factory.deleteDatabase(PROBE_DB)
          
          if (del) { del.onerror = (e) => { e.preventDefault() }; del.onblocked = () => {} }
        } catch {   }
        settle('pass')
      }
      req.onerror = (ev) => { (ev as Event | undefined)?.preventDefault?.(); settle('error') }
    }))
  }
  if (storageChecks && storage && typeof storage.estimate === 'function') {
    asks.push(Promise.resolve().then(() => storage.estimate!()).then(
      (v) => {
        if (over) return
        const q = v?.quota
        const u = v?.usage
        freeMb = typeof q === 'number' && typeof u === 'number' && Number.isFinite(q) && Number.isFinite(u)
          ? Math.max(0, Math.round((q - u) / 1e6)) : null
      },
      () => { if (!over) freeMb = null },
    ))
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const cut = opts.gateMs === null ? null : new Promise<void>((r) => { timer = setTimeout(r, Math.min(opts.gateMs as number, MAX_TIMEOUT_MS)) })
  const all = Promise.all(asks).then(() => {})
  const done = (cut ? Promise.race([all, cut]) : all).then(() => {
    over = true
    if (timer !== undefined) clearTimeout(timer)
    return assemble()
  })
  return { snapshot: assemble, done }
}


export function diagnoseDevice(opts: DiagnoseOptions): Promise<DeviceDiagnosis> {
  return startDiagnosis(opts).done
}
