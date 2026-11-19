/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UUID_LC, errorResponse, guarded, reportError } from '../httpCommon'
import { liveState, type ReceiverContext } from './context'
import { checkVideo } from './signedUrl'
import { isRecordingMimeType } from './mimeType'
import { UploadStorageError } from './storage'











export function createMediaHandler(ctx: ReceiverContext): (req: Request) => Promise<Response> {
  const notFound = () => errorResponse(404, 'E_NOT_FOUND', 'not found')
  return guarded(async (req) => {
    if (req.method !== 'GET') return errorResponse(405, 'E_METHOD_NOT_ALLOWED', 'GET only', { headers: { allow: 'GET' } })
    const url = new URL(req.url)
    const m = /\/([^/]+)\/video$/.exec(url.pathname)
    
    if (m === null || !UUID_LC.test(m[1]) || ctx.urlSecret === null) return notFound()
    const id = m[1]
    const report = (e: unknown) => reportError(ctx.onError, e, { piece: 'media', route: 'video', captureId: id })
    const exps = url.searchParams.getAll('exp')
    const sigs = url.searchParams.getAll('sig')
    
    const ok = exps.length === 1 && sigs.length === 1 && await checkVideo(ctx.urlSecret, id, exps[0], sigs[0], Date.now())
    if (!ok) return errorResponse(403, 'E_BAD_SIGNATURE', 'bad or expired video URL')
    try {
      const cur = await liveState(ctx.storage, id)
      if (cur.kind !== 'state' || !cur.state.committed) return notFound()
      
      
      
      if (!isRecordingMimeType(cur.state.mimeType)) throw new UploadStorageError(`the stored mimeType of ${id} is not a media type`)
      const body = await ctx.storage.read(id)
      if (body === null) return notFound()
      try {
        return new Response(body, {
          status: 200,
          headers: {
            'content-type': cur.state.mimeType,
            'content-length': String(cur.state.bytes),
            'cache-control': 'no-store',
            
            'x-content-type-options': 'nosniff',
            'content-disposition': 'attachment',
          },
        })
      } catch (e) {
        
        void body.cancel().catch(() => undefined)
        throw e
      }
    } catch (e) {
      report(e)
      if (e instanceof UploadStorageError) return errorResponse(500, 'E_STORAGE', 'the upload storage could not answer safely')
      return errorResponse(500, 'E_INTERNAL', 'internal error')
    }
  }, (e) => reportError(ctx.onError, e, { piece: 'media' }))
}
