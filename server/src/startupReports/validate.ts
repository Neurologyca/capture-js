/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





export type StartupReportVerdict =
  | { ok: true; report: Record<string, unknown>; unvalidated: boolean }
  | { ok: false; why: string }

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const ENUMS = {
  kind: ['capture', 'baseline', 'prepare'],
  mode: ['live', 'record'],
  outcome: ['ready', 'partial', 'failed', 'aborted', 'unfinished'],
  partialReason: ['speech-timeout', 'speech-error', 'speech-unavailable', 'speech-not-prepared', 'speech-gate-timeout'],
  capture: ['ok', 'degraded', 'unsupported'],
  transcription: ['ready', 'pending', 'unavailable', 'failed', 'not-requested', 'cached', 'not-prepared'],
  
  level: ['memory', 'cache'],
  cutBy: ['capture'],
  origin: ['prepare', 'previous-session'],
  preparedUse: ['adopted', 'stale', 'unused', 'not-prepared'],
  stage: ['engine-setup', 'device', 'camera', 'face-model', 'first-frame', 'speech', 'engine-session'],
  
  subStage: ['vision-runtime', 'face-asset', 'vision-create', 'stt-library', 'stt-weights', 'stt-runtime', 'stt-session', 'vad'],
  pending: ['provisional-video-veto', 'another-load'],
  stageStatus: ['pending', 'running', 'stalled', 'done', 'failed', 'skipped'],
  reason: ['timeout', 'network', 'aborted', 'refused', 'unsupported', 'integrity', 'error'],
  source: ['cache', 'network', 'unknown'],
  deviceId: ['secure-context', 'get-user-media', 'capture-route', 'webgpu-adapter', 'jspi', 'wasm-simd', 'audio-worklet', 'storage-persisted', 'media-recorder-mp4', 'indexeddb', 'storage-quota'],
  deviceStatus: ['pass', 'warn', 'fail', 'unknown'],
  veto: ['none', 'provisional', 'definitive'],
  executor: ['webgpu', 'wasm'],
  artifact: ['webgpu', 'plain', 'explicit'],
} as const

export const STARTUP_REPORT_ENUMS = ENUMS


const PARENT_OF_SUB_STAGE: Readonly<Record<string, string>> = {
  'vision-runtime': 'face-model', 'face-asset': 'face-model', 'vision-create': 'face-model',
  'stt-library': 'speech', 'stt-weights': 'speech', 'stt-runtime': 'speech', 'stt-session': 'speech', vad: 'speech',
}

const MAX = { str: 256, userAgent: 512, startupId: 64, version: 32, stages: 16, device: 32, contextKeys: 8, contextValue: 128 }

class Bad extends Error {}
const bad = (why: string): never => { throw new Bad(why) }

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)


function shape(v: unknown, where: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!isObj(v)) return bad(`${where} must be an object`)
  const keys = Object.keys(v)
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) bad(`${where} has a forbidden key`)
    if (!required.includes(k) && !optional.includes(k)) bad(`${where} has an unknown key "${k.slice(0, 32)}"`)
  }
  for (const k of required) if (!keys.includes(k)) bad(`${where}.${k} is missing`)
  return v
}

function str(v: unknown, where: string, max = MAX.str, nonEmpty = false): string {
  if (typeof v !== 'string') return bad(`${where} must be a string`)
  if (v.length > max) bad(`${where} is longer than ${max}`)
  if (nonEmpty && v.length === 0) bad(`${where} must not be empty`)
  return v
}
const strOrNull = (v: unknown, where: string, max = MAX.str): void => { if (v !== null) str(v, where, max) }
function oneOf(v: unknown, where: string, set: readonly string[]): void {
  if (typeof v !== 'string' || !set.includes(v)) bad(`${where} is not one of ${set.join('|')}`)
}
const oneOfOrNull = (v: unknown, where: string, set: readonly string[]): void => { if (v !== null) oneOf(v, where, set) }
function num(v: unknown, where: string): void {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) {
    bad(`${where} must be a number from 0 to ${Number.MAX_SAFE_INTEGER}`)
  }
}
const numOrNull = (v: unknown, where: string): void => { if (v !== null) num(v, where) }
function boolOrNull(v: unknown, where: string): void {
  if (v !== null && typeof v !== 'boolean') bad(`${where} must be a boolean or null`)
}

function envelope(body: Record<string, unknown>): void {
  if (!Number.isInteger(body.schema) || (body.schema as number) < 1) bad('schema must be an integer >= 1')
  str(body.startupId, 'startupId', MAX.startupId, true)
  if (!Number.isInteger(body.seq) || (body.seq as number) < 0 || (body.seq as number) > Number.MAX_SAFE_INTEGER) {
    bad('seq must be an integer from 0 to MAX_SAFE_INTEGER')
  }
  str(body.sdkVersion, 'sdkVersion', MAX.version, true)
}

function stage(v: unknown, i: number): void {
  const w = `stages[${i}]`
  const s = shape(v, w, ['stage', 'parent', 'status', 'reason', 'blocker', 'pending', 'ms', 'bytes', 'total', 'source'])
  oneOf(s.stage, `${w}.stage`, [...ENUMS.stage, ...ENUMS.subStage])
  oneOfOrNull(s.parent, `${w}.parent`, ENUMS.stage)
  const parent = PARENT_OF_SUB_STAGE[s.stage as string] ?? null
  if (s.parent !== parent) bad(`${w}.parent must be ${parent === null ? 'null' : parent} for ${s.stage as string}`)
  oneOf(s.status, `${w}.status`, ENUMS.stageStatus)
  oneOfOrNull(s.reason, `${w}.reason`, ENUMS.reason)
  strOrNull(s.blocker, `${w}.blocker`)
  oneOfOrNull(s.pending, `${w}.pending`, ENUMS.pending)
  numOrNull(s.ms, `${w}.ms`); numOrNull(s.bytes, `${w}.bytes`); numOrNull(s.total, `${w}.total`)
  oneOf(s.source, `${w}.source`, ENUMS.source)
}

function device(v: unknown, i: number): void {
  const w = `device[${i}]`
  const d = shape(v, w, ['id', 'status', 'measured', 'reason'])
  oneOf(d.id, `${w}.id`, ENUMS.deviceId)
  oneOf(d.status, `${w}.status`, ENUMS.deviceStatus)
  
  const m = d.measured
  if (m !== null && typeof m !== 'string' && typeof m !== 'boolean' && !(typeof m === 'number' && Number.isFinite(m))) {
    bad(`${w}.measured must be a string, a finite number, a boolean or null`)
  }
  if (typeof m === 'string' && m.length > MAX.str) bad(`${w}.measured is longer than ${MAX.str}`)
  strOrNull(d.reason, `${w}.reason`)
}




function coherent(r: Record<string, unknown>, schema: number): void {
  if (r.kind === 'prepare') {
    if (r.prepared !== null) bad('prepared must be null when kind is prepare')
    if (r.mode === 'live' && r.level === null) bad('level must not be null when kind is prepare and mode is live')
    if (r.mode === 'record' && r.level !== null) bad('level must be null when kind is prepare and mode is record')
    return
  }
  if (r.level !== null) bad(`level must be null when kind is ${r.kind as string}`)
  if (r.cutBy !== null) bad(`cutBy must be null when kind is ${r.kind as string}`)
  if (schema < 2 && r.kind === 'baseline' && r.prepared !== null) bad('prepared must be null when kind is baseline in schema 1')
}



function validateV1(b: Record<string, unknown>, schema = 1): void {
  const root = shape(b, 'report',
    ['schema', 'startupId', 'seq', 'kind', 'mode', 'level', 'cutBy', 'prepared', 'sdkVersion', 'at', 'totalMs', 'outcome', 'stages', 'device'],
    [...(schema >= 2 ? ['kept'] : []), 'kodecVersion', 'partialReason', 'capture', 'transcription', 'estimatedSpeechMs', 'learned', 'transcriptionGate', 'userAgent', 'uaVersionToken', 'context'])
  envelope(root)
  oneOf(root.kind, 'kind', ENUMS.kind)
  oneOf(root.mode, 'mode', ENUMS.mode)
  oneOfOrNull(root.level, 'level', ENUMS.level)
  oneOfOrNull(root.cutBy, 'cutBy', ENUMS.cutBy)
  if (root.prepared !== null) {
    const p = shape(root.prepared, 'prepared', ['prepareId', 'level', 'face', 'speech'], schema >= 2 ? ['origin', 'faceReloaded'] : [])
    if (!(schema >= 2 && p.prepareId === null)) str(p.prepareId, 'prepared.prepareId', MAX.startupId, true)
    if (p.origin !== undefined) {
      
      const o = shape(p.origin, 'prepared.origin', ['face', 'speech'])
      oneOfOrNull(o.face, 'prepared.origin.face', ENUMS.origin)
      oneOfOrNull(o.speech, 'prepared.origin.speech', ENUMS.origin)
    }
    if (p.faceReloaded !== undefined && typeof p.faceReloaded !== 'boolean') bad('prepared.faceReloaded must be a boolean')
    oneOf(p.level, 'prepared.level', ['memory'])
    oneOf(p.face, 'prepared.face', ENUMS.preparedUse)
    oneOf(p.speech, 'prepared.speech', ENUMS.preparedUse)
  }
  coherent(root, schema)
  if (root.kept !== undefined) {
    if (root.kind !== 'prepare') bad('kept is only allowed when kind is prepare')
    if (typeof root.kept !== 'boolean') bad('kept must be a boolean')
  }
  if (root.kodecVersion !== undefined) strOrNull(root.kodecVersion, 'kodecVersion', MAX.version)
  str(root.at, 'at', 40, true)
  num(root.totalMs, 'totalMs')
  oneOf(root.outcome, 'outcome', ENUMS.outcome)
  if (root.partialReason !== undefined) oneOfOrNull(root.partialReason, 'partialReason', ENUMS.partialReason)
  if (root.capture !== undefined) oneOfOrNull(root.capture, 'capture', ENUMS.capture)
  if (root.transcription !== undefined) oneOf(root.transcription, 'transcription', ENUMS.transcription)
  if (root.estimatedSpeechMs !== undefined) numOrNull(root.estimatedSpeechMs, 'estimatedSpeechMs')

  if (!Array.isArray(root.stages)) bad('stages must be an array')
  if ((root.stages as unknown[]).length > MAX.stages) bad(`stages has more than ${MAX.stages} entries`)
  ;(root.stages as unknown[]).forEach(stage)
  if (!Array.isArray(root.device)) bad('device must be an array')
  if ((root.device as unknown[]).length > MAX.device) bad(`device has more than ${MAX.device} entries`)
  ;(root.device as unknown[]).forEach(device)

  if (root.learned !== undefined && root.learned !== null) {
    const l = shape(root.learned, 'learned', ['ladderExhausted', 'veto', 'attemptInFlight', 'storageAvailable'])
    boolOrNull(l.ladderExhausted, 'learned.ladderExhausted')
    oneOfOrNull(l.veto, 'learned.veto', ENUMS.veto)
    boolOrNull(l.attemptInFlight, 'learned.attemptInFlight')
    boolOrNull(l.storageAvailable, 'learned.storageAvailable')
  }
  if (root.transcriptionGate !== undefined && root.transcriptionGate !== null) {
    const g = shape(root.transcriptionGate, 'transcriptionGate', ['possible', 'pending', 'blocker', 'effectiveExecutor', 'expectedArtifact', 'vetoProvisional'])
    boolOrNull(g.possible, 'transcriptionGate.possible')
    if (typeof g.pending !== 'boolean') bad('transcriptionGate.pending must be a boolean')
    strOrNull(g.blocker, 'transcriptionGate.blocker')
    oneOfOrNull(g.effectiveExecutor, 'transcriptionGate.effectiveExecutor', ENUMS.executor)
    oneOfOrNull(g.expectedArtifact, 'transcriptionGate.expectedArtifact', ENUMS.artifact)
    boolOrNull(g.vetoProvisional, 'transcriptionGate.vetoProvisional')
  }
  if (root.userAgent !== undefined) strOrNull(root.userAgent, 'userAgent', MAX.userAgent)
  if (root.uaVersionToken !== undefined) strOrNull(root.uaVersionToken, 'uaVersionToken')
  if (root.context !== undefined && root.context !== null) {
    if (!isObj(root.context)) bad('context must be an object or null')
    const ctx = root.context as Record<string, unknown>
    const keys = Object.keys(ctx)
    if (keys.length > MAX.contextKeys) bad(`context has more than ${MAX.contextKeys} keys`)
    for (const k of keys) {
      if (FORBIDDEN_KEYS.has(k)) bad('context has a forbidden key')
      if (k.length > MAX.contextValue) bad('a context key is too long')
      str(ctx[k], `context.${k.slice(0, 32)}`, MAX.contextValue)
    }
  }
}



const UNVALIDATED = { depth: 8, fanOut: 256 }
function walk(v: unknown, depth: number): void {
  if (v === null || typeof v !== 'object') return
  if (depth > UNVALIDATED.depth) bad(`the report is nested deeper than ${UNVALIDATED.depth}`)
  if (Array.isArray(v)) {
    if (v.length > UNVALIDATED.fanOut) bad(`an array has more than ${UNVALIDATED.fanOut} entries`)
    for (const x of v) walk(x, depth + 1)
    return
  }
  const keys = Object.keys(v)
  if (keys.length > UNVALIDATED.fanOut) bad(`an object has more than ${UNVALIDATED.fanOut} keys`)
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) bad('report has a forbidden key')
    walk((v as Record<string, unknown>)[k], depth + 1)
  }
}

export function validateStartupReport(body: unknown): StartupReportVerdict {
  try {
    if (!isObj(body)) return { ok: false, why: 'the report must be a JSON object' }
    envelope(body)
    if ((body.schema as number) > 2) {
      walk(body, 0)
      return { ok: true, report: body, unvalidated: true }
    }
    validateV1(body, body.schema as number)
    return { ok: true, report: body, unvalidated: false }
  } catch (e) {
    if (e instanceof Bad) return { ok: false, why: e.message }
    throw e
  }
}
