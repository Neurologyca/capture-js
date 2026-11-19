/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { EngineAdminError } from './errors'
import { pathId } from './httpCommon'







export interface Http {
  request(method: string, path: string, body?: unknown, opts?: { headers?: Record<string, string> }): Promise<unknown>
}

export interface ProtocolSummary {
  
  
  
  pid: string
  
  
  
  
  
  
  
  
  
  
  name: string
  objective: string | null
  status: string
  /**
   * Whether captures of this protocol get an interpretation. `false` for a protocol that is measured but never
   * interpreted (Measurement): its captures give indicators and no interpretation. The protocol's own value, else
   * its group's; `null` when the Engine's catalogue does not say.
   */
  interpreted: boolean | null
  group: {
    pid: string; name: string; contextId: string | null; targetConstellationHciId: string | null
    /** The group's own `interpreted`; `null` when the catalogue does not say. */
    interpreted: boolean | null
  } | null
  positions: { order: number; mechanicName: string; cadenceSeconds: number | null; steps: string[] }[]
}


export interface NextPosition {
  userProtocolId: string
  protocolMechanicId: string
  
  order: number | null
  mechanicName: string | null
}

export interface Enrolment {
  userProtocolId: string
  status: string
  
  
  
  
  
  protocol: { pid: string; name: string; objective: string | null }
  
  
  
  sessionsCompleted: number
  totalSessions: number
  progressPct: number
  createdAt: string
}





interface CatalogProtocolGroup {
  pid: string
  name: string
  constellationContextId: string
  targetConstellationHciId: string
  
  
  
  interpreted?: unknown
}

interface CatalogProtocol {
  pid: string
  name: string
  objective: string | null
  status: string
  protocolGroupPid: string | null
  
  interpreted?: unknown
}

interface CatalogMechanic {
  pid: string
  name: string
}




interface CatalogMechanicStep {
  mechanicPid: string
  stepTypePid: string
  order: number
}

interface CatalogStepType {
  pid: string
  type: string
}

interface CatalogProtocolMechanic {
  protocolPid: string
  mechanicPid: string
  order: number
  timeBetweenSessionsSeconds: number | null
}














function joinKey(value: unknown, endpoint: string, field: string, row: unknown): string {
  if (typeof value === 'string' && value.trim() !== '') return value
  throw new EngineAdminError(
    'E_CATALOGUE_NO_PID',
    `GET ${endpoint} returned a row with no "${field}": ${JSON.stringify(row)}. The catalogue is ` +
    'joined on public ids (uuid), and a missing one cannot be crossed. Two absent ' +
    'keys compare EQUAL in JavaScript, so accepting this would silently attach the wrong mechanics ' +
    'and the wrong interpretation context to every protocol rather than fail.',
  )
}




export async function listProtocolLibrary(http: Http): Promise<ProtocolSummary[]> {
  const [groups, protocols, protocolMechanics, mechanics, mechanicSteps, stepTypes] = await Promise.all([
    http.request('GET', '/catalog/protocol_group') as Promise<CatalogProtocolGroup[]>,
    http.request('GET', '/catalog/protocols') as Promise<CatalogProtocol[]>,
    http.request('GET', '/catalog/protocol_mechanic') as Promise<CatalogProtocolMechanic[]>,
    http.request('GET', '/catalog/mechanics') as Promise<CatalogMechanic[]>,
    http.request('GET', '/catalog/mechanic_step') as Promise<CatalogMechanicStep[]>,
    http.request('GET', '/catalog/step_types') as Promise<CatalogStepType[]>,
  ])

  return protocols.map((protocol) => {
    
    
    
    
    
    joinKey(protocol.pid, '/catalog/protocols', 'pid', protocol)
    return buildSummary(protocol, groups, protocolMechanics, mechanics, mechanicSteps, stepTypes)
  })
}

const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

function buildSummary(
  protocol: CatalogProtocol,
  groups: CatalogProtocolGroup[],
  protocolMechanics: CatalogProtocolMechanic[],
  mechanics: CatalogMechanic[],
  mechanicSteps: CatalogMechanicStep[],
  stepTypes: CatalogStepType[],
): ProtocolSummary {
  
  
  const group = protocol.protocolGroupPid == null
    ? undefined
    : groups.find((g) => joinKey(g.pid, '/catalog/protocol_group', 'pid', g) === protocol.protocolGroupPid)

  const positions = protocolMechanics
    .filter((pm) => joinKey(pm.protocolPid, '/catalog/protocol_mechanic', 'protocolPid', pm) === protocol.pid)
    .sort((a, b) => a.order - b.order)
    .map((pm) => {
      const mechanicPid = joinKey(pm.mechanicPid, '/catalog/protocol_mechanic', 'mechanicPid', pm)
      const mechanic = mechanics.find((m) => joinKey(m.pid, '/catalog/mechanics', 'pid', m) === mechanicPid)
      const steps = mechanicSteps
        .filter((ms) => joinKey(ms.mechanicPid, '/catalog/mechanic_step', 'mechanicPid', ms) === mechanicPid)
        .sort((a, b) => a.order - b.order)
        .map((ms) => {
          const stepTypePid = joinKey(ms.stepTypePid, '/catalog/mechanic_step', 'stepTypePid', ms)
          return stepTypes.find((st) => joinKey(st.pid, '/catalog/step_types', 'pid', st) === stepTypePid)?.type
            ?? `step-type-${stepTypePid}`
        })

      return {
        order: pm.order,
        mechanicName: mechanic?.name ?? `mechanic-${mechanicPid}`,
        
        cadenceSeconds: pm.timeBetweenSessionsSeconds,
        steps,
      }
    })

  return {
    pid: protocol.pid,
    name: protocol.name,
    objective: protocol.objective,
    status: protocol.status,
    
    interpreted: boolOrNull(protocol.interpreted) ?? (group ? boolOrNull(group.interpreted) : null),
    group: group
      ? {
          pid: group.pid, name: group.name, contextId: group.constellationContextId,
          targetConstellationHciId: group.targetConstellationHciId, interpreted: boolOrNull(group.interpreted),
        }
      : null,
    positions,
  }
}

























export async function enrol(
  http: Http, externalId: string, protocolPid: string, opts: EnrolOptions = {},
): Promise<{ userProtocolId: string; status: string; protocolNotice?: unknown }> {
  try {
    
    
    const data = (await http.request('POST', '/user-protocols', { user: externalId, protocol: protocolPid })) as {
      userProtocolId: string
      status: string
      
      
      
      
      
      
      
      protocolNotice?: unknown
    }
    
    
    
    
    
    
    
    
    
    warnIfSuperseded(data.protocolNotice, protocolPid, opts.onWarning)
    return { userProtocolId: data.userProtocolId, status: data.status, protocolNotice: data.protocolNotice }
  } catch (e) {
    throw translateEnrolError(e)
  }
}



export async function listEnrolments(http: Http, externalId: string): Promise<Enrolment[]> {
  const data = (await http.request('GET', `/users/${pathId(externalId, 'listEnrolments', 'externalId')}/user-protocols`)) as {
    userProtocols?: Enrolment[]
  } | null
  
  
  
  return data?.userProtocols ?? []
}




/**
 * Which position this user should capture next, as the PAIR the browser half needs.
 *
 * The browser SDK's `captureProtocol` (from `createProtocolClient` or `createRecordingClient`)
 * needs `userProtocolId` AND `protocolMechanicId`, `getResults` and `analyze` take both, and
 * `Enrolment` carries only the first: this gives the integrator the second without calling the
 * Engine directly.
 *
 * The Engine's checklist is NOT in completion order — positions can be done out of order — so the
 * next position cannot be derived by counting completed ones, and `sessionsCompleted` need not
 * match the number of completed positions either. This reads the Engine's own
 * `nextProtocolMechanic` rather than computing it.
 *
 * `null` when the protocol has no next position (every one complete). `order` and `mechanicName`
 * are nullable because a checklist entry can arrive without them, and absent is not `0` — a
 * protocol whose positions all collapsed onto "0" would silently misidentify which one is next.
 */
export async function getNextPosition(http: Http, userProtocolId: string): Promise<NextPosition | null> {
  const data = (await http.request('GET', `/user-protocols/${pathId(userProtocolId, 'getNextPosition', 'userProtocolId')}`)) as {
    nextProtocolMechanic?: { protocolMechanicId?: unknown; order?: unknown; mechanicName?: unknown } | null
  } | null
  const next = data?.nextProtocolMechanic
  if (next === null || next === undefined) return null
  
  
  if (typeof next.protocolMechanicId !== 'string') return null
  return {
    userProtocolId,
    protocolMechanicId: next.protocolMechanicId,
    order: typeof next.order === 'number' ? next.order : null,
    mechanicName: typeof next.mechanicName === 'string' ? next.mechanicName : null,
  }
}




function translateEnrolError(e: unknown): unknown {
  if (!(e instanceof EngineAdminError)) return e
  const cause = e.cause
  const message = readMessage(cause)

  
  
  
  
  
  if (e.status === 409 && readReason(cause) === 'PROTOCOL_DEPRECATED') {
    return new EngineAdminError(
      'E_PROTOCOL_DEPRECATED',
      message ?? 'This protocol is deprecated and no longer accepted for new enrolments.',
      {
        status: 409,
        
        
        
        cause: { publishedProtocolPid: readPublishedPid(cause) ?? null },
      },
    )
  }

  
  
  
  
  if (e.status === 409 && readReason(cause) === 'CONTEXT_NOT_ASSIGNED') {
    return new EngineAdminError('E_CONTEXT_NOT_ASSIGNED', message ?? 'The tenant has no context that includes this protocol.', {
      status: 409, cause,
    })
  }
  if (e.status === 409 && readReason(cause) === 'AMBIGUOUS_EXTERNAL_ID') {
    return new EngineAdminError('E_USER_AMBIGUOUS', message ?? 'This externalId exists in more than one tenant.', {
      status: 409, cause,
    })
  }

  
  
  
  if (e.status === 409 && readReason(cause) === null) {
    return new EngineAdminError(
      'E_PROTOCOL_STATE_CHANGED',
      message ?? 'The protocol has just changed state. Check it again in GET /catalog/protocols.',
      { status: 409, cause },
    )
  }

  
  
  
  
  
  
  if (e.status === 403 && readReason(cause) === null) {
    const hint = readHint(cause)
    return new EngineAdminError(
      'E_CREDENTIAL_FORBIDDEN',
      [message ?? 'This credential cannot enrol this user.', hint].filter((x) => x !== null).join(' '),
      { status: 403, cause },
    )
  }

  
  
  
  
  if (e.status === 400 && message !== null && /baseline protocol cannot be assigned/i.test(message)) {
    return new EngineAdminError('E_PROTOCOL_BASELINE', message, { status: 400, cause })
  }

  if (e.status === 404) {
    
    
    
    
    
    if (message !== null && /user/i.test(message) && /not found/i.test(message)) {
      return new EngineAdminError('E_USER_UNKNOWN', message, { status: 404, cause })
    }
    
    return new EngineAdminError(
      'E_PROTOCOL_UNKNOWN',
      message ?? 'The Engine will not enrol into this protocol: it does not exist, or it is a draft.',
      { status: 404, cause },
    )
  }

  return e
}

function readMessage(cause: unknown): string | null {
  if (typeof cause === 'string') return cause
  if (cause !== null && typeof cause === 'object' && 'message' in cause) {
    const m = (cause as { message: unknown }).message
    if (typeof m === 'string') return m
  }
  return null
}

function readReason(cause: unknown): string | null {
  if (cause !== null && typeof cause === 'object' && 'reason' in cause) {
    const r = (cause as { reason: unknown }).reason
    if (typeof r === 'string') return r
  }
  return null
}

function readHint(cause: unknown): string | null {
  if (cause !== null && typeof cause === 'object' && 'hint' in cause) {
    const h = (cause as { hint: unknown }).hint
    if (typeof h === 'string' && h.trim() !== '') return h
  }
  return null
}

function readPublishedPid(cause: unknown): string | null {
  if (cause !== null && typeof cause === 'object' && 'publishedProtocolPid' in cause) {
    const v = (cause as { publishedProtocolPid: unknown }).publishedProtocolPid
    if (typeof v === 'string' && v.trim() !== '') return v
  }
  return null
}

export interface EnrolOptions {
  
  
  onWarning?: (message: string) => void
}

function warnIfSuperseded(notice: unknown, protocolPid: string, onWarning?: (m: string) => void): void {
  if (onWarning === undefined) return
  if (notice === null || typeof notice !== 'object') return

  const replacement = 'newProtocolPid' in notice
    ? (notice as { newProtocolPid: unknown }).newProtocolPid
    : undefined

  
  
  
  onWarning(
    typeof replacement === 'string' && replacement.trim() !== ''
      ? `protocol ${protocolPid} is archived: there is a newer published version, ${replacement}. ` +
        'Enrolling still works, but new sessions will be scored against a version that is no ' +
        'longer the reference one.'
      : `protocol ${protocolPid} is archived and has no published replacement yet. Enrolling still ` +
        'works, but new sessions will be scored against a version that is no longer the ' +
        'reference one.',
  )
}
