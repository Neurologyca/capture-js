/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UUID_LC } from './httpCommon'





export type EngineRouteName = 'protocol' | 'plan' | 'sessions' | 'baseline-get' | 'baseline-post' | 'stream'
  | 'context' | 'query' | 'frames' | 'results' | 'analyze-stream' | 'analyze' | 'cancel'
export type EngineMethod = 'GET' | 'POST' | 'PATCH'

export interface EngineRouteSpec {
  readonly name: EngineRouteName
  readonly method: EngineMethod
  readonly template: string
  readonly body: 'none' | 'json' | 'empty'
  readonly idsFrom: 'path' | 'body'
  readonly stream: boolean
}

export interface RouteParams { up: string | null; pm: string | null; userId: string | null }

export type RouteMatch =
  | { ok: true; spec: EngineRouteSpec; params: RouteParams }
  | { ok: false; status: 400 | 404 | 405 }

const route = (
  name: EngineRouteName, method: EngineMethod, template: string,
  body: EngineRouteSpec['body'], idsFrom: EngineRouteSpec['idsFrom'], stream = false,
): EngineRouteSpec => Object.freeze({ name, method, template, body, idsFrom, stream })

export const ENGINE_ROUTES: readonly EngineRouteSpec[] = Object.freeze([
  route('protocol', 'GET', '/user-protocols/{up}', 'none', 'path'),
  route('plan', 'GET', '/user-protocols/{up}/mechanics/{pm}', 'none', 'path'),
  route('sessions', 'GET', '/user-protocols/{up}/{pm}/sessions', 'none', 'path'),
  route('baseline-get', 'GET', '/users/{userId}/baseline', 'none', 'path'),
  route('baseline-post', 'POST', '/users/{userId}/baseline', 'json', 'path'),
  route('stream', 'GET', '/stream/{up}', 'none', 'path', true),
  route('context', 'POST', '/user-protocols/{up}/{pm}/context', 'json', 'path'),
  route('query', 'PATCH', '/user-protocols/{up}/{pm}/query', 'json', 'path'),
  route('frames', 'POST', '/process-kpn-emo', 'json', 'body'),
  route('results', 'GET', '/results/{up}/{pm}', 'none', 'path'),
  route('analyze-stream', 'POST', '/analyze/stream', 'json', 'body', true),
  route('analyze', 'POST', '/analyze', 'json', 'body'),
  
  route('cancel', 'POST', '/user-protocols/{up}/{pm}/cancel', 'empty', 'path'),
])


const USER_ID = /^[A-Za-z0-9_-]{1,128}$/
const UUID_ANY_CASE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i




export function matchEngineRoute(method: string, rawPath: string): RouteMatch {
  if (!rawPath.startsWith('/')) return { ok: false, status: 404 }
  const raw = rawPath.slice(1).split('/')
  let shapeMatched = false
  let badCase = false
  for (const spec of ENGINE_ROUTES) {
    const tpl = spec.template.slice(1).split('/')
    if (tpl.length !== raw.length) continue
    const params: RouteParams = { up: null, pm: null, userId: null }
    let ok = true
    let caseIssue = false
    for (let i = 0; i < tpl.length && ok; i++) {
      const t = tpl[i]
      if (!t.startsWith('{')) { ok = raw[i] === t; continue }
      let v: string
      try { v = decodeURIComponent(raw[i]) } catch { ok = false; continue }
      if (t === '{userId}') {
        ok = USER_ID.test(v)
        if (ok) params.userId = v
        continue
      }
      if (!UUID_ANY_CASE.test(v)) { ok = false; continue }
      if (!UUID_LC.test(v)) caseIssue = true
      if (t === '{up}') params.up = v
      else params.pm = v
    }
    if (!ok) continue
    shapeMatched = true
    if (caseIssue) { badCase = true; continue }
    if (spec.method === method) return { ok: true, spec, params }
  }
  if (badCase) return { ok: false, status: 400 }
  return { ok: false, status: shapeMatched ? 405 : 404 }
}




export function buildEnginePath(spec: EngineRouteSpec, params: RouteParams): string {
  return spec.template.replace(/\{(up|pm|userId)\}/g, (_, key: keyof RouteParams) => {
    const v = params[key]
    if (typeof v !== 'string' || v === '') throw new Error(`buildEnginePath: route "${spec.name}" needs "${key}"`)
    return encodeURIComponent(v)
  })
}
