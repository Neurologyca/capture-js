/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { randomUUID } from 'node:crypto'
import { EngineAdminError } from './errors'
import { pathId } from './httpCommon'
import { DEFAULT_NARRATIVE, validateNarrative, type NarrativeInput } from './narrative'









export interface Http {
  request(method: string, path: string, body?: unknown, opts?: { headers?: Record<string, string> }): Promise<unknown>
}

export interface AppUser {
  externalId: string
  name: string
  
  
  role: string | null
  audience: string | null
  timezone: string | null
  narrative: { voice: string; depth: string; language: string }
  createdAt: string
}

export interface CreateUserInput {
  
  
  role?: string
  name?: string
  /** Your id for the person. A UUID; generated when absent. A non-UUID value throws before calling the Engine
   *  unless `allowNonUuidExternalId` is `true`. */
  externalId?: string
  narrative?: NarrativeInput
  audience?: string
  
  timezone?: string
  
  
  
  /** `true` accepts an `externalId` that is not a UUID (to migrate an existing identifier scheme). Without it,
   *  such an `externalId` throws before calling the Engine. */
  allowNonUuidExternalId?: boolean
}

export interface UpdateUserInput {
  name?: string
  
  
  role?: string | null
  audience?: string | null
  timezone?: string | null
  narrative?: NarrativeInput
}

export interface ListedUser {
  externalId: string
  name: string
  role: string | null
  audience: string | null
  timezone: string | null
  createdAt: string
  
  createdBy: string | null
  protocolsAssigned: number | null
  blocked: boolean | null
  blockedAt: string | null
}

export interface ListUsersOptions {
  
  limit?: number
}

export interface ListUsersResult {
  users: ListedUser[]
  
  
  total: number | null
}

export interface DeleteUserResult {
  deleted: string
  tenantPid: string | null
  
  
  counts: Record<string, number> | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i




















export async function createUser(http: Http, input: CreateUserInput): Promise<AppUser> {
  refuseRoleId(input, 'createUser')
  const narrativeInput = input.narrative ?? {}
  const validation = validateNarrative(narrativeInput)
  if (!validation.ok) {
    throw narrativeError(validation)
  }
  const narrative = {
    voice: narrativeInput.voice ?? DEFAULT_NARRATIVE.voice,
    depth: narrativeInput.depth ?? DEFAULT_NARRATIVE.depth,
    language: narrativeInput.language ?? DEFAULT_NARRATIVE.language,
  }

  const externalId = resolveExternalId(input.externalId, input.allowNonUuidExternalId)
  const name = input.name ?? `user-${externalId.slice(0, 8)}`

  const body: Record<string, unknown> = {
    externalId,
    name,
    narrativeVoice: narrative.voice,
    narrativeDepth: narrative.depth,
    narrativeLanguage: narrative.language,
  }
  if (input.role !== undefined) body.role = input.role
  if (input.audience !== undefined) body.audience = input.audience
  if (input.timezone !== undefined) body.timezone = input.timezone

  let data: unknown
  try {
    data = await http.request('POST', '/users', body)
  } catch (e) {
    throw translateUserExistsError(await translateRoleError(http, e))
  }

  const echo = (data ?? {}) as UserEcho

  const createdAt = echo.createdAt
  if (typeof createdAt !== 'string') {
    throw new EngineAdminError('E_ENGINE_HTTP', 'POST /users succeeded but the response carried no createdAt', {
      cause: data,
    })
  }

  return {
    externalId: typeof echo.externalId === 'string' ? echo.externalId : externalId,
    name: typeof echo.name === 'string' ? echo.name : name,
    role: typeof echo.role === 'string' ? echo.role : null,
    
    
    
    audience: typeof echo.audience === 'string' ? echo.audience : null,
    timezone: typeof echo.timezone === 'string' ? echo.timezone : null,
    narrative: {
      voice: typeof echo.narrativeVoice === 'string' ? echo.narrativeVoice : narrative.voice,
      depth: typeof echo.narrativeDepth === 'string' ? echo.narrativeDepth : narrative.depth,
      language: typeof echo.narrativeLanguage === 'string' ? echo.narrativeLanguage : narrative.language,
    },
    createdAt,
  }
}




interface UserEcho {
  externalId?: unknown
  name?: unknown
  role?: unknown
  audience?: unknown
  timezone?: unknown
  narrativeVoice?: unknown
  narrativeDepth?: unknown
  narrativeLanguage?: unknown
  createdAt?: unknown
}







export async function updateUser(http: Http, externalId: string, input: UpdateUserInput): Promise<void> {
  refuseRoleId(input, 'updateUser')
  if (input.narrative !== undefined) {
    const validation = validateNarrative(input.narrative)
    if (!validation.ok) {
      throw narrativeError(validation)
    }
  }

  const body: Record<string, unknown> = {}
  if (input.name !== undefined) body.name = input.name
  if (input.role !== undefined) body.role = input.role
  if (input.audience !== undefined) body.audience = input.audience
  if (input.timezone !== undefined) body.timezone = input.timezone
  if (input.narrative?.voice !== undefined) body.narrativeVoice = input.narrative.voice
  if (input.narrative?.depth !== undefined) body.narrativeDepth = input.narrative.depth
  if (input.narrative?.language !== undefined) body.narrativeLanguage = input.narrative.language

  const path = `/users/${pathId(externalId, 'updateUser', 'externalId')}`
  try {
    await http.request('PATCH', path, body)
  } catch (e) {
    throw translateUserScopedError(await translateRoleError(http, e))
  }
}







export async function listUsers(http: Http, opts: ListUsersOptions = {}): Promise<ListUsersResult> {
  const query = opts.limit !== undefined ? `?limit=${encodeURIComponent(String(opts.limit))}` : ''
  const data = (await http.request('GET', `/users${query}`)) as {
    summary?: { total?: unknown } | null
    users?: unknown
  } | null
  const rows = Array.isArray(data?.users) ? (data.users as Record<string, unknown>[]) : []
  const total = data?.summary?.total
  return {
    users: rows.map(toListedUser),
    total: typeof total === 'number' ? total : null,
  }
}

function toListedUser(r: Record<string, unknown>): ListedUser {
  
  
  if (typeof r.externalId !== 'string') {
    throw new EngineAdminError('E_ENGINE_HTTP', 'GET /users answered an entry with no externalId', { cause: r })
  }
  const createdBy = r.createdBy as { name?: unknown } | null | undefined
  return {
    externalId: r.externalId,
    name: typeof r.name === 'string' ? r.name : '',
    role: str(r.role),
    audience: str(r.audience),
    timezone: str(r.timezone),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    createdBy: createdBy !== null && typeof createdBy === 'object' ? str(createdBy.name) : null,
    protocolsAssigned: typeof r.protocolsAssigned === 'number' ? r.protocolsAssigned : null,
    blocked: typeof r.blocked === 'boolean' ? r.blocked : null,
    blockedAt: str(r.blockedAt),
  }
}









/**
 * Deletes an app_user by externalId, PHYSICALLY.
 *
 * Sends `{ confirm: externalId }` in the body, as the Engine requires (400 without it). The Engine
 * answers 200 `{ deleted, tenantPid, counts }` and the user is gone; repeating the call answers 404.
 *
 * ⚠️ Some Engine deployments do not have this contract yet: they ignore `confirm`, SCHEDULE the user
 * for deletion in 10 days and answer 204 with no body. A success that does not say what it deleted
 * is REFUSED (`E_ENGINE_HTTP`), never turned into a confirmation — but the refusal does NOT mean
 * nothing happened: on such a deployment the user is already marked for deletion.
 *
 * ⚠️ Irreversible: `counts` says what went with the user (frames, sessions, enrolments, …).
 */
export async function deleteUser(http: Http, externalId: string): Promise<DeleteUserResult> {
  let data: unknown
  const path = `/users/${pathId(externalId, 'deleteUser', 'externalId')}`
  try {
    data = await http.request('DELETE', path, { confirm: externalId })
  } catch (e) {
    throw translateUserScopedError(e)
  }
  const d = (data ?? {}) as { deleted?: unknown; tenantPid?: unknown; counts?: unknown }
  if (typeof d.deleted !== 'string') {
    throw new EngineAdminError(
      'E_ENGINE_HTTP',
      `DELETE /users/${externalId} succeeded but the response did not say what it deleted. This ` +
        'Engine does not implement the confirmed delete, and it MAY HAVE ACTED anyway: some Engine ' +
        'deployments answer a bare 204 after scheduling the user for deletion in 10 days.',
      { cause: data },
    )
  }
  return {
    deleted: d.deleted,
    tenantPid: str(d.tenantPid),
    counts: d.counts !== null && typeof d.counts === 'object' ? (d.counts as Record<string, number>) : null,
  }
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}




function refuseRoleId(input: object, fn: string): void {
  if ('roleId' in input && (input as { roleId?: unknown }).roleId !== undefined) {
    throw new Error(
      `${fn}: \`roleId\` was retired by the Engine and is ignored in silence (the user ` +
        "ends up with no role). Pass the role NAME instead: `role: 'role_1'`.",
    )
  }
}

function resolveExternalId(given: string | undefined, allowNonUuid: boolean | undefined): string {
  if (given === undefined) return randomUUID()
  if (UUID_RE.test(given) || allowNonUuid === true) return given
  throw new Error(
    `createUser: externalId "${given}" is not a UUID. This package generates one by default so ` +
      'anonymisation is not optional; if you are migrating an existing identifier scheme, opt in ' +
      'explicitly with { allowNonUuidExternalId: true }.',
  )
}

function narrativeError(validation: { field: string; got: string; allowed: string[] }): EngineAdminError {
  return new EngineAdminError(
    'E_NARRATIVE_INVALID',
    `Invalid narrative.${validation.field}: "${validation.got}". Allowed: ${validation.allowed.join(', ')}.`,
  )
}




const ROLE_PROBE = '__capture_server_role_probe__'






async function translateRoleError(http: Http, e: unknown): Promise<unknown> {
  if (!(e instanceof EngineAdminError) || e.status !== 400) return e
  const message = causeMessage(e)
  if (message === null || !/role '.*' does not exist/i.test(message)) return e

  let allowedRoles: string[] | null = null
  try {
    await http.request('GET', `/users?role=${ROLE_PROBE}&limit=1`)
  } catch (probe) {
    const list = probe instanceof EngineAdminError ? (probe.cause as { allowedRoles?: unknown } | null)?.allowedRoles : undefined
    if (Array.isArray(list) && list.every((x) => typeof x === 'string')) allowedRoles = list
  }
  return new EngineAdminError(
    'E_ROLE_UNKNOWN',
    allowedRoles !== null
      ? `${message} Valid roles: ${allowedRoles.join(', ')}.`
      : `${message} The Engine did not say which roles are valid.`,
    { status: 400, cause: { ...(typeof e.cause === 'object' && e.cause !== null ? e.cause : { message }), allowedRoles } },
  )
}





function translateUserExistsError(e: unknown): unknown {
  if (e instanceof EngineAdminError && e.status === 409) {
    const message = causeMessage(e)
    if (message !== null && /already exists/i.test(message)) {
      return new EngineAdminError('E_USER_EXISTS', message, { status: 409, cause: e.cause })
    }
  }
  return e
}






function translateUserScopedError(e: unknown): unknown {
  if (!(e instanceof EngineAdminError)) return e
  const message = causeMessage(e)
  if (e.status === 404) {
    return new EngineAdminError('E_USER_UNKNOWN', message ?? 'User not found in this tenant.', { status: 404, cause: e.cause })
  }
  if (e.status === 403 && e.code === 'E_ENGINE_HTTP') {
    return new EngineAdminError('E_CREDENTIAL_FORBIDDEN', message ?? 'This credential cannot act on this user.', {
      status: 403, cause: e.cause,
    })
  }
  return e
}

function causeMessage(e: EngineAdminError): string | null {
  const cause = e.cause
  if (typeof cause === 'string') return cause
  if (cause !== null && typeof cause === 'object' && 'message' in cause) {
    const message = (cause as { message: unknown }).message
    if (typeof message === 'string') return message
  }
  return null
}
