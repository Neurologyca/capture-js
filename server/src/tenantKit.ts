/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertEngineBaseUrl } from './http'
import { EngineAdminError } from './errors'
import { listProtocolLibrary, type Http } from './enrolment'












function arrayOf(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body
  if (Array.isArray((body as { items?: unknown })?.items)) return (body as { items: unknown[] }).items
  if (Array.isArray((body as { data?: unknown })?.data)) return (body as { data: unknown[] }).data
  return null
}



function taxonomyOf(row: unknown): Record<string, unknown> | null {
  if (!row || typeof row !== 'object') return null
  const r = row as Record<string, unknown>
  let t: unknown = r.taxonomy ?? r.Taxonomy
  if (typeof t === 'string') {
    try { t = JSON.parse(t) } catch { return null }
  }
  return t && typeof t === 'object' && !Array.isArray(t) ? (t as Record<string, unknown>) : null
}









export interface TenantConfigShape {
  engineBaseUrl: string
  taxonomy: {
    contextId: string
    hciId?: string
    situationId?: string
    subcontextByMechanic?: Record<string, string>
    subcontextId?: string
  }
  batchMs?: number
  fps?: number
  transcribe?: unknown
  transcribeSteps?: unknown
}

export interface KitGap {
  
  field: string
  
  
  why: string
  
  
  
  candidates?: string[]
}

/**
 * The `taxonomy.contextId` of a Measurement kit: a placeholder, not an interpretation context. The browser package
 * does not send it to the Engine once the Engine reports, at the start of the capture, that the protocol is not interpreted.
 */
export const MEASUREMENT_CONTEXT_ID = 'measurement'

export interface TenantKit {
  /**
   * `'context'`: an interpreted protocol, with its interpretation context. `'measurement'`: a protocol that is
   * measured but never interpreted — captures give indicators and no interpretation, and `config.taxonomy.contextId`
   * is `MEASUREMENT_CONTEXT_ID`.
   */
  kind: 'context' | 'measurement'
  config: TenantConfigShape
  env: Record<string, string>
  pending: KitGap[]
  
  
  notices: string[]
}

export interface BuildTenantKitOptions {
  
  
  
  engineBase: string
  
  
  
  proxyPath?: string
  onWarning?: (message: string) => void
}







const CATALOGUE_SOURCE_NOTICE =
  'The candidate subcontexts come from the `taxonomy` field of the contexts the Engine assigns to your ' +
  'tenant (GET /catalog/contexts). It is the Engine\'s list of candidates, not a check against the ' +
  'interpretation service: that service resolves ids per tenant, and an id listed here may not be visible to it.'

const MEASUREMENT_NOTICE =
  'This protocol is measured but never interpreted: its captures give indicators and no interpretation. ' +
  `\`taxonomy.contextId\` is a placeholder ("${MEASUREMENT_CONTEXT_ID}") that the browser package does not send ` +
  'once the Engine reports, at the start of the capture, that the protocol is not interpreted. Capture it with `triggerAnalysis: false`.'





const ROLE_WHY =
  'Which role each user carries is a DECISION, not a piece of data: the Engine only lists the valid names ' +
  '(the candidates), and what each one means is not documented — agree on it with your contact at Neurologyca.'
const ROLE_WHY_NO_LIST =
  ' The Engine did not return the list of valid roles, so there are no candidates to offer.'

const ROLE_PROBE = '__capture_server_role_probe__'

const blank = (v: string | null | undefined): boolean => typeof v !== 'string' || v.trim() === ''

export async function buildTenantKit(
  http: Http,
  protocolPid: string,
  opts: BuildTenantKitOptions,
): Promise<TenantKit> {
  
  assertEngineBaseUrl(opts?.engineBase, 'buildTenantKit', 'engineBase')
  const library = await listProtocolLibrary(http)
  const protocol = library.find((p) => p.pid === protocolPid)
  if (!protocol) {
    throw new EngineAdminError(
      'E_PROTOCOL_UNKNOWN',
      `protocol ${protocolPid} is not in this tenant's library (${library.length} protocols found)`,
    )
  }

  
  
  
  
  
  
  
  
  
  
  if (protocol.status !== 'published') {
    throw new EngineAdminError(
      'E_PROTOCOL_DRAFT',
      `protocol ${protocolPid} ("${protocol.name}") is "${protocol.status}", not published: a kit built ` +
      'on it would point at a version that is no longer the reference one.',
    )
  }

  const proxyPath = blank(opts.proxyPath) ? '/engine' : (opts.proxyPath as string)

  
  
  
  
  if (protocol.interpreted === false) {
    opts.onWarning?.(MEASUREMENT_NOTICE)
    const roleGap = await roleGapOf(http)
    return {
      kind: 'measurement',
      config: { engineBaseUrl: proxyPath, taxonomy: { contextId: MEASUREMENT_CONTEXT_ID } },
      env: kitEnv(opts.engineBase, protocolPid),
      pending: [roleGap],
      notices: [MEASUREMENT_NOTICE],
    }
  }

  const contextId = protocol.group?.contextId
  if (blank(contextId)) {
    throw new EngineAdminError(
      'E_KIT_NO_CONTEXT',
      `protocol ${protocolPid} ("${protocol.name}") has no interpretation context on its group: ` +
      'a kit without taxonomy.contextId is one the browser SDK refuses (createProtocolClient / createRecordingClient). ' +
      'Fix it on the protocol group in the Engine, not here.',
    )
  }

  const notices = [CATALOGUE_SOURCE_NOTICE]
  opts.onWarning?.(CATALOGUE_SOURCE_NOTICE)

  const pending: KitGap[] = []
  const taxonomy: TenantConfigShape['taxonomy'] = { contextId: (contextId as string).trim() }

  const hciId = protocol.group?.targetConstellationHciId
  if (blank(hciId)) {
    pending.push({
      field: 'taxonomy.hciId',
      why: `The group of protocol ${protocolPid} declares no target CHCI. ` +
        'The field is optional, so the capture works without it, but the analysis is left without an explicit target.',
    })
  } else {
    taxonomy.hciId = (hciId as string).trim()
  }

  
  
  let candidates: string[] | undefined
  let contextsBody: unknown
  try {
    contextsBody = await http.request('GET', '/catalog/contexts')
  } catch (e) {
    throw new EngineAdminError(
      'E_KIT_TAXONOMY_UNREADABLE',
      `could not read the Engine's contexts (GET /catalog/contexts) to find the subcontexts of ` +
      `"${taxonomy.contextId}": a kit generated over an unreadable catalogue cannot name its gaps honestly`,
      { cause: e },
    )
  }

  
  
  
  
  
  const rows = arrayOf(contextsBody)
  if (rows === null) {
    throw new EngineAdminError(
      'E_KIT_TAXONOMY_UNREADABLE',
      'GET /catalog/contexts came back in a shape this generator does not recognise (expected an ' +
      'array, {items:[...]} or {data:[...]}): a kit generated over an unreadable catalogue cannot name ' +
      'its gaps honestly',
    )
  }
  const own = rows
    .map(taxonomyOf)
    .find((t): t is Record<string, unknown> => t !== null && t.constellation_context_id === taxonomy.contextId)
  let contextMissing = false
  if (own === undefined) {
    contextMissing = true
  } else if (own.subcontexts !== undefined && own.subcontexts !== null) {
    const subs = own.subcontexts
    if (!Array.isArray(subs) || !subs.every((x) => typeof x === 'string')) {
      throw new EngineAdminError(
        'E_KIT_TAXONOMY_UNREADABLE',
        `the \`subcontexts\` of context "${taxonomy.contextId}" in GET /catalog/contexts is not a list ` +
        'of ids: a kit generated over an unreadable catalogue cannot name its gaps honestly',
      )
    }
    
    candidates = subs.length > 0 ? (subs as string[]) : undefined
  }

  if (contextMissing) {
    pending.push({
      field: 'taxonomy.contextId',
      why: `The context "${taxonomy.contextId}" is not among the ones the Engine has assigned to this ` +
        'tenant (GET /catalog/contexts), so there are no subcontexts to offer. If the protocol was ' +
        'created with that context, either it is not assigned to your tenant in the Engine or its `taxonomy` (as ' +
        'GET /catalog/contexts returns it) does not declare the context id: ask your contact at Neurologyca before handing over this kit.',
    })
  }

  
  
  
  const uses = new Map<string, number>()
  for (const p of protocol.positions) {
    if (typeof p.mechanicName !== 'string' || p.mechanicName === '') continue
    uses.set(p.mechanicName, (uses.get(p.mechanicName) ?? 0) + 1)
  }

  if (uses.size === 0) {
    pending.push({
      field: 'taxonomy.subcontextByMechanic',
      why: `Protocol ${protocolPid} declares no position with a mechanic, so there are no keys ` +
        'to derive. Check its composition in the Engine\'s catalogue before handing over this kit.',
    })
  }
  for (const [mechanicName, count] of uses) {
    
    
    const synthetic = /^mechanic-\d+$/.test(mechanicName)
    const why =
      `Which subcontext belongs to the mechanic "${mechanicName}" (used by ${count} position(s)) is a ` +
      'DECISION, not a piece of data: the mechanic is a dimension of the Engine and the subcontext belongs to the ' +
      'interpretation service, and no table crosses them.' +
      (candidates || contextMissing ? '' : ` The Engine's catalogue lists no subcontext for "${taxonomy.contextId}".`) +
      (synthetic ? ' ⚠️ This mechanic name was made up by this generator: the Engine\'s catalogue did not name it.' : '')
    const gap: KitGap = { field: `taxonomy.subcontextByMechanic.${mechanicName}`, why }
    if (candidates) gap.candidates = candidates
    pending.push(gap)
  }

  pending.push(await roleGapOf(http))

  return {
    kind: 'context',
    
    
    config: { engineBaseUrl: proxyPath, taxonomy },
    env: kitEnv(opts.engineBase, protocolPid),
    pending,
    notices,
  }
}

function kitEnv(engineBase: string, protocolPid: string): Record<string, string> {
  return {
    ENGINE_BASE: engineBase,
    
    ENGINE_API_KEY: '',
    PROTOCOL_ID: protocolPid,
    
    
    
    
    ROLE: '',
  }
}


async function roleGapOf(http: { request(method: string, path: string): Promise<unknown> }): Promise<KitGap> {
  const roles = await readAllowedRoles(http)
  const roleGap: KitGap = { field: 'env.ROLE', why: roles === null ? ROLE_WHY + ROLE_WHY_NO_LIST : ROLE_WHY }
  if (roles !== null) roleGap.candidates = roles
  return roleGap
}


async function readAllowedRoles(http: { request(method: string, path: string): Promise<unknown> }): Promise<string[] | null> {
  try {
    await http.request('GET', `/users?role=${ROLE_PROBE}&limit=1`)
  } catch (e) {
    const cause = e instanceof EngineAdminError ? (e.cause as { allowedRoles?: unknown } | null) : null
    const list = cause?.allowedRoles
    if (Array.isArray(list) && list.length > 0 && list.every((x) => typeof x === 'string')) return list
  }
  return null
}
