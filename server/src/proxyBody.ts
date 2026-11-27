/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UUID_LC, isRecord, readCapped } from './httpCommon'
import type { EngineRouteSpec } from './proxyRoutes'






















export type BodyVerdict =
  | { ok: true; text: string | null; up: string | null; pm: string | null; rewrote: boolean }
  | { ok: false; status: 400 | 413; code: 'E_BAD_REQUEST' | 'E_BODY_TOO_LARGE'; message: string }

const MAX_DEPTH = 64

const ECHO_KEY_CHARS = 64

const bad = (message: string): BodyVerdict => ({ ok: false, status: 400, code: 'E_BAD_REQUEST', message })

const echoKey = (k: string): string =>
  JSON.stringify(k.length > ECHO_KEY_CHARS ? `${k.slice(0, ECHO_KEY_CHARS)}…` : k)



export function deeperThan(root: unknown, max: number): boolean {
  const stack: Array<[object, number]> = []
  if (typeof root === 'object' && root !== null) stack.push([root, 1])
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [node, depth] = item
    if (depth > max) return true
    for (const child of Object.values(node)) {
      if (typeof child === 'object' && child !== null) stack.push([child, depth + 1])
    }
  }
  return false
}



export interface BodyCheckOptions { forceTriggerAnalysisFalse?: boolean }

export function checkJsonBody(spec: EngineRouteSpec, bytes: Uint8Array, opts?: BodyCheckOptions): BodyVerdict {
  if (spec.body === 'none') return { ok: true, text: null, up: null, pm: null, rewrote: false }
  if (spec.body === 'empty') {
    return bytes.byteLength === 0 ? { ok: true, text: null, up: null, pm: null, rewrote: false } : bad('this route takes no body')
  }
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return bad('the body is not valid UTF-8') }
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { return bad('the body is not JSON') }
  if (!isRecord(parsed)) return bad('the body must be a JSON object')
  const obj = parsed
  if (deeperThan(obj, MAX_DEPTH)) return bad(`the body is nested deeper than ${MAX_DEPTH} levels`)

  const folded = new Map<string, string>()
  for (const k of Object.keys(obj)) {
    const f = k.toLowerCase()
    const prev = folded.get(f)
    if (prev !== undefined) {
      return bad(`the body carries two spellings of one key: ${echoKey(prev)} and ${echoKey(k)}`)
    }
    folded.set(f, k)
  }

  let up: string | null = null
  let pm: string | null = null
  if (spec.idsFrom === 'body') {
    
    const u = Object.hasOwn(obj, 'userProtocolId') ? obj.userProtocolId : undefined
    const p = Object.hasOwn(obj, 'protocolMechanicId') ? obj.protocolMechanicId : undefined
    if (typeof u !== 'string' || !UUID_LC.test(u) || typeof p !== 'string' || !UUID_LC.test(p)) {
      return bad('userProtocolId and protocolMechanicId are required, spelt exactly so, as lower-case uuids')
    }
    up = u
    pm = p
  }

  if (spec.name === 'analyze' || spec.name === 'analyze-stream') {
    return { ok: true, text: JSON.stringify({ userProtocolId: up, protocolMechanicId: pm }), up, pm, rewrote: false }
  }

  
  let rewrote = false
  const trigger = folded.get('triggeranalysis')
  if (opts?.forceTriggerAnalysisFalse === true && spec.name === 'frames' && trigger !== undefined && obj[trigger] !== false) {
    obj[trigger] = false
    rewrote = true
  }

  let out: string
  try { out = JSON.stringify(obj) } catch { return bad('the body could not be serialized again') }
  return { ok: true, text: out, up, pm, rewrote }
}

export async function readJsonBody(req: Request, spec: EngineRouteSpec, maxBytes: number, opts?: BodyCheckOptions): Promise<BodyVerdict> {
  const r = await readCapped(req, maxBytes)
  if (!r.ok && r.reason === 'too-large') {
    return { ok: false, status: 413, code: 'E_BODY_TOO_LARGE', message: `the body is larger than ${maxBytes} bytes` }
  }
  if (!r.ok) return { ok: false, status: 400, code: 'E_BAD_REQUEST', message: 'the body could not be read to its end' }
  return checkJsonBody(spec, r.bytes, opts)
}
