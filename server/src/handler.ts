/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { crossSiteRefusal, isRecord, mediaType, readCapped } from './httpCommon'


const ENROLMENT_BODY_MAX_BYTES = 16 * 1024


const VISITOR_MESSAGE_CODES: ReadonlySet<string> = new Set(['E_PROTOCOL_UNKNOWN', 'E_USER_UNKNOWN', 'E_PROTOCOL_BASELINE'])





export interface EngineAdmin {
  enrol(externalId: string, protocolPid: string): Promise<{ userProtocolId: string; status: string }>
}

export interface CreateEnrolmentHandlerOptions {
  admin: EngineAdmin
  
  
  getSessionUser: (req: Request) => Promise<string | null>
  
  
  
  
  rateLimit?: (key: string) => Promise<boolean>
}

/**
 * A mountable enrolment route for the scenario where the END USER enrols themselves from a library
 * embedded in someone's page: the write starts in the browser, and the answer is not to open
 * `POST /users` to the public.
 *
 * Web-standard signature (`Request` -> `Response`), so it drops straight into Cloudflare Workers,
 * Deno, Bun, and Next.js route handlers with no adapter at all. One-line Express adapter:
 *
 * ```ts
 * app.post('/enrol', async (req, res) => {
 *   const request = new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`, {
 *     method: 'POST',
 *     headers: req.headers as HeadersInit,
 *     body: JSON.stringify(req.body),
 *   })
 *   const response = await handler(request)
 *   res.status(response.status).type('json').send(await response.text())
 * })
 * ```
 *
 * Three rules this handler will not bend on, each with its own test:
 *  1. It REFUSES TO BE CONSTRUCTED without `getSessionUser`. A default-open handler that only breaks
 *     once it reaches production is worse than no handler at all.
 *  2. `externalId` comes ONLY from `getSessionUser(req)` — the server-side session — never from the
 *     request body. A body-supplied externalId would let any visitor enrol as anyone.
 *  3. `narrative` and `audience` in the body are ignored. They are inputs to the LLM that writes the
 *     report a coach or a clinician will read; a visitor does not get to author them.
 *
 * It answers only a JSON request (`content-type: application/json`, else 415) of at most 16 KiB (else 413), and
 * refuses `Sec-Fetch-Site: cross-site` with 403: a page on another site cannot enrol a signed-in visitor.
 */
export function createEnrolmentHandler(opts: CreateEnrolmentHandlerOptions): (req: Request) => Promise<Response> {
  if (typeof opts?.getSessionUser !== 'function') {
    throw new Error(
      'createEnrolmentHandler requires opts.getSessionUser: a callback that resolves the CALLER\'S ' +
        'own server-side session to an externalId. Without it this route is an open user-enrolment ' +
        'endpoint on your backend — a default-open handler that only breaks in production is worse ' +
        'than no handler at all.',
    )
  }

  const { admin, getSessionUser, rateLimit } = opts

  return async function handleEnrolment(req: Request): Promise<Response> {
    
    
    if (crossSiteRefusal(req, undefined) !== null) return jsonResponse(403, { error: 'cross-site request refused' })
    if (mediaType(req) !== 'application/json') return jsonResponse(415, { error: 'content-type must be application/json' })

    const externalId = await getSessionUser(req)
    
    
    
    
    if (externalId == null || externalId === '') {
      return jsonResponse(401, { error: 'no authenticated session' })
    }

    if (rateLimit) {
      const allowed = await rateLimit(externalId)
      if (!allowed) {
        return jsonResponse(429, { error: 'rate limited' })
      }
    }

    const read = await readCapped(req, ENROLMENT_BODY_MAX_BYTES)
    if (!read.ok) {
      return read.reason === 'too-large'
        ? jsonResponse(413, { error: 'the body is too large' })
        : jsonResponse(400, { error: 'the body could not be read to its end' })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(read.bytes))
    } catch {
      parsed = {}
    }
    const body: Record<string, unknown> = isRecord(parsed) ? parsed : {}

    
    
    
    
    const protocolPid = body.protocolPid
    if (typeof protocolPid !== 'string' || protocolPid.trim() === '') {
      return jsonResponse(400, { error: 'protocolPid is required' })
    }

    
    
    
    try {
      const result = await admin.enrol(externalId, protocolPid)
      return jsonResponse(201, result)
    } catch (e) {
      const status = errorStatus(e)
      
      
      
      
      
      
      
      
      
      if (status === 400 || status === 404) {
        const code = e !== null && typeof e === 'object' && 'code' in e ? (e as { code: unknown }).code : undefined
        const translated = e instanceof Error && typeof code === 'string' && VISITOR_MESSAGE_CODES.has(code)
        return jsonResponse(status, { error: translated ? e.message : 'enrolment refused' })
      }
      
      
      
      
      
      
      if (status === 429) {
        const retryAfterMs = retryAfterMsOf(e)
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        
        if (retryAfterMs !== undefined) headers['retry-after'] = String(Math.ceil(retryAfterMs / 1000))
        return new Response(JSON.stringify({ error: 'too many requests upstream' }), { status: 429, headers })
      }
      return jsonResponse(502, { error: 'enrolment failed upstream' })
    }
  }
}

function errorStatus(e: unknown): number | undefined {
  return e !== null && typeof e === 'object' && 'status' in e && typeof (e as { status: unknown }).status === 'number'
    ? (e as { status: number }).status
    : undefined
}

function retryAfterMsOf(e: unknown): number | undefined {
  if (e === null || typeof e !== 'object' || !('retryAfterMs' in e)) return undefined
  const v = (e as { retryAfterMs: unknown }).retryAfterMs
  
  
  
  return Number.isFinite(v) ? (v as number) : undefined
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
