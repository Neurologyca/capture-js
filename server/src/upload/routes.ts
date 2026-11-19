/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import {
  UUID_LC, corsHeaders, crossSiteRefusal, emptyResponse, errorResponse, guarded, isRecord, jsonResponse, mediaType,
  preflight, readCapped, reportError, withHeaders, type HandlerErrorContext,
} from '../httpCommon'
import { START_BODY_MAX, liveState, notifyUnderLock, type Live, type ReceiverContext } from './context'
import { deeperThan } from '../proxyBody'
import { BUSY, isUploadBusy } from './lock'
import { jsonEqual } from './manifestEq'
import { MIME_TYPE_MAX, isRecordingMimeType } from './mimeType'
import { UploadStorageError, type UploadState } from './storage'




const CANON = /^(0|[1-9][0-9]*)$/


const MANIFEST_MAX_DEPTH = 64
const TIMED_OUT: unique symbol = Symbol('check-manifest-timed-out')

const notFound = () => errorResponse(404, 'E_NOT_FOUND', 'no such upload')
const gone = () => errorResponse(410, 'E_UPLOAD_GONE', 'this upload was processed and removed')
const already = () => errorResponse(409, 'E_ALREADY_COMPLETE', 'this upload is already complete')
const mismatch = (bytes: number) =>
  errorResponse(409, 'E_OFFSET_MISMATCH', 'the offset is not where the upload is', { extra: { bytes } })

export function createReceiverHandler(ctx: ReceiverContext): (req: Request) => Promise<Response> {
  const busy = (retryAfterSec = ctx.busyRetryAfterSec) => errorResponse(503, 'E_BUSY', 'another process is working on this upload; retry',
    { headers: { 'retry-after': String(retryAfterSec) } })
  const stateResponse = (status: number, s: UploadState) => jsonResponse(status, {
    bytes: s.bytes, size: s.size, committed: s.committed, notified: s.notified,
    partBytes: ctx.storage.partBytes, maxBytes: ctx.maxBytes,
  })
  const mine = (cur: Live, subject: string): cur is { kind: 'state'; state: UploadState } =>
    cur.kind === 'state' && cur.state.owner === subject
  
  
  const partsInFlight = new Set<string>()

  return guarded(async (req) => {
    if (req.method === 'OPTIONS') return preflight(req, ctx.cors, 'GET, POST, DELETE', ['content-type', 'x-neuro-upload'])
    const out = (r: Response) => withHeaders(r, corsHeaders(req, ctx.cors))
    
    const where: HandlerErrorContext = { piece: 'receiver' }
    try {
      return await route(req, out, where)
    } catch (e) {
      reportError(ctx.onError, e, where)
      
      
      if (e instanceof UploadStorageError) return out(errorResponse(500, 'E_STORAGE', 'the upload storage could not answer safely'))
      
      
      if (isUploadBusy(e)) return out(busy())
      
      return out(errorResponse(500, 'E_INTERNAL', 'internal error'))
    }
  }, (e) => reportError(ctx.onError, e, { piece: 'receiver' }))

  async function route(req: Request, out: (r: Response) => Response, where: HandlerErrorContext): Promise<Response> {

    
    const url = new URL(req.url)
    
    if (!url.pathname.startsWith(ctx.mountPath + '/')) return out(notFound())
    const subject = await ctx.authorize(req)
    if (typeof subject !== 'string' || subject === '') return out(errorResponse(401, 'E_UNAUTHORIZED', 'no authenticated session'))
    const refused = crossSiteRefusal(req, ctx.cors)
    if (refused) return out(refused)
    const segs = url.pathname.slice(ctx.mountPath.length + 1).split('/')
    
    const action = segs.length === 1 ? '' : segs.length === 2 && segs[1] !== '' ? segs[1] : null
    if (action === null || !['', 'parts', 'complete'].includes(action)) return out(notFound())
    const id = segs[0]
    if (!UUID_LC.test(id)) return out(errorResponse(400, 'E_BAD_REQUEST', 'captureId must be a lower-case uuid'))
    const allowed = action === '' ? ['GET', 'POST', 'DELETE'] : ['POST']
    if (!allowed.includes(req.method)) {
      return out(errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'method not allowed', { headers: { allow: allowed.join(', ') } }))
    }
    where.route = action === 'parts' ? 'part' : action === 'complete' ? 'complete'
      : req.method === 'GET' ? 'state' : req.method === 'POST' ? 'start' : 'abandon'
    where.captureId = id
    const cur = await liveState(ctx.storage, id)
    if (cur.kind === 'gone') return out(gone())

    if (action === '' && req.method === 'GET') return out(mine(cur, subject) ? stateResponse(200, cur.state) : notFound())
    if (action === '' && req.method === 'POST') return out(await start(req, subject, id))
    if (action === 'parts') return out(await part(req, url, subject, id, cur))
    if (action === 'complete') return out(await complete(req, subject, id, cur))
    return out(await abandon(subject, id, cur))
  }

  
  async function start(req: Request, subject: string, id: string): Promise<Response> {
    if (mediaType(req) !== 'application/json') return errorResponse(415, 'E_UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json')
    const raw = await readCapped(req, START_BODY_MAX)
    if (!raw.ok && raw.reason === 'too-large') return errorResponse(413, 'E_BODY_TOO_LARGE', 'the start body is larger than 1 MiB')
    if (!raw.ok) return errorResponse(400, 'E_BAD_REQUEST', 'the body could not be read to its end')
    let body: unknown
    try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.bytes)) } catch {
      return errorResponse(400, 'E_BAD_REQUEST', 'the body is not JSON')
    }
    const shape = startShape(body, id)
    if (!shape.ok) return errorResponse(400, 'E_MANIFEST_INVALID', shape.message)
    const { size, mimeType, manifest } = shape
    if (size > ctx.maxBytes) return errorResponse(413, 'E_TOO_LARGE', `size ${size} is larger than maxBytes (${ctx.maxBytes})`)
    const same = (s: UploadState) => s.size === size && s.mimeType === mimeType && jsonEqual(s.manifest, manifest)

    const r = await ctx.locks.run(id, async (guard) => {
      const cur = await liveState(ctx.storage, id)
      if (cur.kind === 'gone') return gone()
      if (cur.kind === 'state' && cur.state.owner !== subject) {
        return errorResponse(409, 'E_CAPTURE_ID_CONFLICT', 'this captureId belongs to another upload')
      }
      
      
      const allowedToUpload = await checkManifestBounded(subject, {
        captureId: id, userProtocolId: manifest.userProtocolId as string, protocolMechanicId: manifest.protocolMechanicId as string,
      })
      if (allowedToUpload === TIMED_OUT) {
        reportError(ctx.onError, new Error(`checkManifest did not answer within ${ctx.checkManifestTimeoutMs} ms`),
          { piece: 'receiver', route: 'start', captureId: id })
        return busy()
      }
      if (allowedToUpload !== true) return errorResponse(403, 'E_FORBIDDEN', 'this subject may not upload a capture for this pair')
      if (cur.kind === 'state') {
        return same(cur.state) ? stateResponse(200, cur.state)
          : errorResponse(409, 'E_MANIFEST_MISMATCH', 'this captureId was started with another size, mimeType or manifest')
      }
      if (guard.lost) return busy()
      
      const onUnreadable = (captureId: string, error: Error) => reportError(ctx.onError, error, { piece: 'receiver', route: 'start', captureId })
      const c = await ctx.storage.create(id, { owner: subject, size, mimeType, manifest }, ctx.maxOpenPerSubject, { onUnreadable })
      if (c.ok) return stateResponse(201, c.state)
      if (c.reason === 'quota') {
        return errorResponse(429, 'E_TOO_MANY_OPEN', `this subject already has ${ctx.maxOpenPerSubject} unfinished uploads; finish or abandon one`)
      }
      
      const again = await liveState(ctx.storage, id)
      if (again.kind === 'gone') return gone()
      if (again.kind === 'state' && again.state.owner !== subject) {
        return errorResponse(409, 'E_CAPTURE_ID_CONFLICT', 'this captureId belongs to another upload')
      }
      
      if (again.kind === 'none') return busy()
      if (again.kind === 'state' && same(again.state)) return stateResponse(200, again.state)
      return errorResponse(409, 'E_MANIFEST_MISMATCH', 'this captureId was started with another size, mimeType or manifest')
    })
    return r === BUSY ? busy() : r
  }

  async function checkManifestBounded(
    subject: string, m: { captureId: string; userProtocolId: string; protocolMechanicId: string },
  ): Promise<boolean | typeof TIMED_OUT> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof TIMED_OUT>((r) => { timer = setTimeout(() => r(TIMED_OUT), ctx.checkManifestTimeoutMs) })
    const asked = Promise.resolve().then(() => ctx.checkManifest(subject, m))
    asked.catch(() => undefined)       
    try {
      return await Promise.race([asked, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  
  async function part(req: Request, url: URL, subject: string, id: string, cur: Live): Promise<Response> {
    if (!mine(cur, subject)) return notFound()
    if (cur.state.committed) return already()
    if (mediaType(req) !== 'application/octet-stream') {
      return errorResponse(415, 'E_UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/octet-stream')
    }
    const offsets = url.searchParams.getAll('offset')
    if (offsets.length !== 1 || !CANON.test(offsets[0]) || !Number.isSafeInteger(Number(offsets[0]))) {
      return errorResponse(400, 'E_BAD_REQUEST', 'offset must be one canonical decimal')
    }
    const offset = Number(offsets[0])
    const cl = req.headers.get('content-length')
    const te = req.headers.get('transfer-encoding')
    if (cl === null || (te !== null && te.toLowerCase().includes('chunked'))) {
      return errorResponse(411, 'E_LENGTH_REQUIRED', 'Content-Length is required')
    }
    if (!CANON.test(cl.trim())) return errorResponse(400, 'E_BAD_REQUEST', 'Content-Length must be a canonical decimal')
    const len = Number(cl.trim())
    const partBytes = ctx.storage.partBytes
    if (len > partBytes) return errorResponse(413, 'E_PART_TOO_LARGE', `a part is at most ${partBytes} bytes`)
    if (offset !== cur.state.bytes) return mismatch(cur.state.bytes)      
    if (len === 0) return errorResponse(400, 'E_BAD_REQUEST', 'a part cannot be empty')
    if (offset + len > cur.state.size) return errorResponse(400, 'E_BAD_REQUEST', 'the part goes past size')
    if (offset + len < cur.state.size && len !== partBytes) {
      return errorResponse(400, 'E_BAD_REQUEST', `every part but the last must be exactly ${partBytes} bytes`)
    }
    if (partsInFlight.has(id)) {
      return errorResponse(409, 'E_UPLOAD_CONFLICT', 'another part of this upload is being received; retry when it ends')
    }
    partsInFlight.add(id)
    try {
      const data = await readCapped(req, partBytes)
      if (!data.ok || data.bytes.byteLength !== len) {
        return errorResponse(400, 'E_BAD_REQUEST', 'the body does not have exactly Content-Length bytes')
      }

      const r = await ctx.locks.run(id, async (guard) => {
        const now = await liveState(ctx.storage, id)
        if (now.kind === 'gone') return gone()
        if (!mine(now, subject)) return notFound()
        if (now.state.committed) return already()
        if (now.state.bytes !== offset) return mismatch(now.state.bytes)
        
        
        if (offset + len > now.state.size) return errorResponse(400, 'E_BAD_REQUEST', 'the part goes past size')
        if (offset + len < now.state.size && len !== partBytes) {
          return errorResponse(400, 'E_BAD_REQUEST', `every part but the last must be exactly ${partBytes} bytes`)
        }
        if (guard.lost) return busy()
        const w = await ctx.storage.append(id, offset, data.bytes)
        if (!w.ok) return w.bytes === null ? notFound() : mismatch(w.bytes)
        const after = await liveState(ctx.storage, id)
        return after.kind === 'state' ? stateResponse(200, after.state) : notFound()
      })
      return r === BUSY ? busy() : r
    } finally {
      partsInFlight.delete(id)
    }
  }

  
  async function complete(req: Request, subject: string, id: string, cur: Live): Promise<Response> {
    if (!mine(cur, subject)) return notFound()
    if (req.headers.get('x-neuro-upload') !== '1') {
      if (mediaType(req) !== 'application/json') {
        return errorResponse(415, 'E_UNSUPPORTED_MEDIA_TYPE', 'complete needs Content-Type: application/json with {}, or X-Neuro-Upload: 1')
      }
      const raw = await readCapped(req, 1024)
      let empty = false
      if (raw.ok) {
        try {
          const v: unknown = JSON.parse(new TextDecoder().decode(raw.bytes))
          empty = isRecord(v) && Object.keys(v).length === 0
        } catch { empty = false }
      }
      if (!empty) return errorResponse(400, 'E_BAD_REQUEST', 'the body of complete must be {}')
    }
    const sizeMismatch = (s: UploadState) => errorResponse(409, 'E_SIZE_MISMATCH', 'the upload does not have all its bytes',
      { extra: { bytes: s.bytes, expected: s.size } })
    if (cur.state.bytes !== cur.state.size) return sizeMismatch(cur.state)
    
    
    
    
    if (ctx.locks.isInOnComplete(id)) return busy(ctx.notifyRetryAfterSec)

    const r = await ctx.locks.run(id, async (guard) => {
      const now = await liveState(ctx.storage, id)
      if (now.kind === 'gone') return gone()
      if (!mine(now, subject)) return notFound()
      if (now.state.bytes !== now.state.size) return sizeMismatch(now.state)
      if (!now.state.committed) {
        if (guard.lost) return busy()
        await ctx.storage.commit(id)
      }
      const n = await notifyUnderLock(ctx, id, guard, 'receiver.complete', ctx.onCompleteTimeoutMs)
      if (n.kind === 'failed') {
        reportError(ctx.onError, n.error, { piece: 'receiver', route: 'complete', captureId: id })
        return errorResponse(503, 'E_NOTIFY_FAILED', 'the upload is stored but its notification failed; retry complete later',
          { headers: { 'retry-after': String(ctx.notifyRetryAfterSec) } })
      }
      if (n.kind === 'lost') return busy()
      const after = await liveState(ctx.storage, id)
      return after.kind === 'state' ? stateResponse(200, after.state) : notFound()
    })
    return r === BUSY ? busy() : r
  }

  
  async function abandon(subject: string, id: string, cur: Live): Promise<Response> {
    if (!mine(cur, subject)) return notFound()
    if (cur.state.committed) return errorResponse(409, 'E_ALREADY_COMPLETE', 'a complete upload is removed by the backend, not by its owner')
    const r = await ctx.locks.run(id, async (guard) => {
      const now = await liveState(ctx.storage, id)
      if (now.kind === 'gone') return gone()
      if (!mine(now, subject)) return notFound()
      if (now.state.committed) return errorResponse(409, 'E_ALREADY_COMPLETE', 'a complete upload is removed by the backend, not by its owner')
      if (guard.lost) return busy()
      await ctx.storage.remove(id, null)
      return emptyResponse(204)
    })
    return r === BUSY ? busy() : r
  }
}

type StartShape =
  | { ok: true; size: number; mimeType: string; manifest: Record<string, unknown> }
  | { ok: false; message: string }



function startShape(body: unknown, id: string): StartShape {
  const fail = (message: string): StartShape => ({ ok: false, message })
  if (!isRecord(body)) return fail('the body must be { size, mimeType, manifest }')
  const { size, mimeType, manifest } = body
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) return fail('size must be a positive integer')
  if (!isRecordingMimeType(mimeType)) {
    return fail(`mimeType must be a video/* or audio/* media type of at most ${MIME_TYPE_MAX} printable ASCII characters`)
  }
  if (!isRecord(manifest)) return fail('manifest must be an object')
  if (deeperThan(manifest, MANIFEST_MAX_DEPTH)) return fail(`manifest is nested deeper than ${MANIFEST_MAX_DEPTH} levels`)
  if (manifest.version !== 1) return fail('manifest.version must be 1')
  if (manifest.captureId !== id) return fail('manifest.captureId must be the captureId of the route')
  for (const k of ['userProtocolId', 'protocolMechanicId'] as const) {
    const v = manifest[k]
    if (typeof v !== 'string' || !UUID_LC.test(v)) return fail(`manifest.${k} must be a lower-case uuid`)
  }
  if (!isRecord(manifest.recorder) || manifest.recorder.mimeType !== mimeType) {
    return fail('manifest.recorder.mimeType must equal mimeType')
  }
  return { ok: true, size, mimeType, manifest }
}
