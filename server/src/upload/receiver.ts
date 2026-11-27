/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UUID_LC } from '../httpCommon'
import { createReceiverAdmin } from './admin'
import { liveState, resolveReceiverOptions, type CreateUploadReceiverOptions } from './context'
import { createMediaHandler } from './media'
import { createReceiverHandler } from './routes'
import { EXP, signVideo } from './signedUrl'
import type { UploadState } from './storage'
import { trimTrailingSlashes } from '../trailingSlashes'

export interface UploadReceiver {
  
  handler: (req: Request) => Promise<Response>
  
  
  
  
  
  
  
  mediaHandler: (req: Request) => Promise<Response>
  
  
  
  signedUrl(captureId: string, opts: { baseUrl: string; ttlMs?: number }): Promise<string>
  manifest(captureId: string): Promise<unknown | null>  
  notify(captureId: string): Promise<void>
  markNotified(captureId: string): Promise<void>
  pendingNotifications(): Promise<string[]>
  
  
  
  remove(captureId: string): Promise<void>
  sweep(now?: number): Promise<number>
}


const VIDEO_URL_TTL_MS = 24 * 3_600_000

const MAX_VIDEO_URL_TTL_MS = 7 * 24 * 3_600_000

function assertBaseUrl(baseUrl: unknown): asserts baseUrl is string {
  let u: URL | null = null
  
  if (typeof baseUrl === 'string' && !/[?#]/.test(baseUrl)) { try { u = new URL(baseUrl) } catch { u = null } }
  if (u === null || !/^https?:$/.test(u.protocol) || u.username !== '' || u.password !== '') {
    throw new TypeError('receiver.signedUrl: baseUrl must be the absolute http(s) URL where mediaHandler is mounted, ' +
      'without query, fragment or credentials')
  }
}


/**
 * The receiver of uploadRecording. Refuses to be built without `authorize` and
 * `checkManifest`. `signedUrl` and `manifest` take no lock, so onComplete may call them; `notify`,
 * `markNotified` and `remove` of the same capture may not (UploadBusyError).
 */
export function createUploadReceiver(opts: CreateUploadReceiverOptions): UploadReceiver {
  const ctx = resolveReceiverOptions(opts)
  const admin = createReceiverAdmin(ctx)
  const committed = async (id: unknown, who: string): Promise<UploadState | 'gone' | null> => {
    if (typeof id !== 'string' || !UUID_LC.test(id)) throw new TypeError(`${who}: captureId must be a lower-case uuid`)
    const cur = await liveState(ctx.storage, id)
    if (cur.kind === 'gone') return 'gone'
    return cur.kind === 'state' && cur.state.committed ? cur.state : null
  }
  return {
    handler: createReceiverHandler(ctx),
    mediaHandler: createMediaHandler(ctx),
    async signedUrl(id, o) {
      const baseUrl = o?.baseUrl
      assertBaseUrl(baseUrl)
      const ttl = o.ttlMs ?? VIDEO_URL_TTL_MS
      if (!Number.isSafeInteger(ttl) || ttl <= 0) throw new TypeError('receiver.signedUrl: ttlMs must be a positive integer')
      
      
      
      
      const cap = Math.min(ctx.tombstoneTtlMs, MAX_VIDEO_URL_TTL_MS)
      if (ttl > cap) {
        throw new TypeError(`receiver.signedUrl: ttlMs may not exceed ${cap} ms (7 days, and never more than ` +
          `tombstoneTtlMs, ${ctx.tombstoneTtlMs} ms)`)
      }
      const c = await committed(id, 'receiver.signedUrl')
      if (c === 'gone') throw new Error(`receiver.signedUrl: upload ${id} was removed`)
      if (c === null) throw new Error(`receiver.signedUrl: upload ${id} is not committed`)
      if (typeof ctx.storage.presign === 'function') return ctx.storage.presign(id, ttl)
      const exp = String(Date.now() + ttl)
      
      
      if (!Number.isSafeInteger(Number(exp)) || !EXP.test(exp)) {
        throw new TypeError('receiver.signedUrl: ttlMs puts the expiry past the safe integer range')
      }
      return `${trimTrailingSlashes(baseUrl)}/${id}/video?exp=${exp}&sig=${await signVideo(ctx.urlSecret!, id, exp)}`
    },
    async manifest(id) {
      const c = await committed(id, 'receiver.manifest')
      return c === null || c === 'gone' ? null : c.manifest
    },
    notify: admin.notify,
    markNotified: admin.markNotified,
    pendingNotifications: admin.pendingNotifications,
    remove: admin.remove,
    sweep: admin.sweep,
  }
}
