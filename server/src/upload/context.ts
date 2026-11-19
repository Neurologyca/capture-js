/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { assertCors, assertMountPath, assertOnError, isRecord, reportError, type CorsOptions, type HandlerErrorHook } from '../httpCommon'
import { LOCK_WAIT_MS, createCaptureLocks, type CaptureLocks, type LeaseGuard } from './lock'
import { isTombstone, type UploadState, type UploadStorage } from './storage'




export interface CreateUploadReceiverOptions {
  mountPath: string
  storage: UploadStorage
  
  
  
  
  authorize: (req: Request) => Promise<string | null>
  
  checkManifest: (subject: string, m: { captureId: string; userProtocolId: string; protocolMechanicId: string }) => Promise<boolean>
  
  onComplete?: (e: { captureId: string; subject: string; manifest: unknown; size: number; mimeType: string }) => Promise<void>
  
  
  
  
  
  
  onCompleteTimeoutMs?: number
  
  
  
  lockWaitMs?: number
  urlSecret?: string                
  maxBytes?: number                 
  maxOpenPerSubject?: number        
  abandonedAfterMs?: number         
  tombstoneTtlMs?: number           
  notifyRetryAfterSec?: number      
  leaseMs?: number                  
  busyRetryAfterSec?: number        
  
  
  checkManifestTimeoutMs?: number
  cors?: CorsOptions
  
  
  
  
  
  
  
  
  
  
  onError?: HandlerErrorHook
}

export interface ReceiverContext {
  mountPath: string
  storage: UploadStorage
  authorize: CreateUploadReceiverOptions['authorize']
  checkManifest: CreateUploadReceiverOptions['checkManifest']
  onComplete: NonNullable<CreateUploadReceiverOptions['onComplete']> | null
  urlSecret: string | null
  maxBytes: number
  maxOpenPerSubject: number
  abandonedAfterMs: number
  tombstoneTtlMs: number
  notifyRetryAfterSec: number
  leaseMs: number
  busyRetryAfterSec: number
  checkManifestTimeoutMs: number
  onError: HandlerErrorHook | undefined
  onCompleteTimeoutMs: number
  lockWaitMs: number
  cors: CorsOptions | undefined
  locks: CaptureLocks
}

const HOUR = 3_600_000
export const START_BODY_MAX = 1024 * 1024

export const ON_COMPLETE_TIMEOUT_MS = 40_000
const STORAGE_METHODS = ['get', 'create', 'append', 'commit', 'markNotified', 'read', 'remove', 'list', 'lease'] as const

function positiveInt(v: number | undefined, name: string, fallback: number): number {
  const n = v ?? fallback
  if (!Number.isSafeInteger(n) || n <= 0) throw new TypeError(`createUploadReceiver: ${name} must be a positive integer`)
  return n
}

export function resolveReceiverOptions(opts: CreateUploadReceiverOptions): ReceiverContext {
  if (typeof opts?.authorize !== 'function') {
    throw new TypeError('createUploadReceiver requires opts.authorize(req): the subject of the caller\'s own session, or null')
  }
  if (typeof opts.checkManifest !== 'function') {
    throw new TypeError(
      'createUploadReceiver requires opts.checkManifest(subject, manifest): without it any signed-in user ' +
      'could upload a capture for somebody else\'s protocol, and the processor would replay it with your token.',
    )
  }
  assertMountPath(opts.mountPath, 'createUploadReceiver')
  const storage = opts.storage
  if (!isRecord(storage) || STORAGE_METHODS.some((m) => typeof storage[m] !== 'function') ||
      !Number.isSafeInteger(storage.partBytes) || storage.partBytes <= 0) {
    throw new TypeError('createUploadReceiver requires opts.storage: an UploadStorage (localDiskStorage, or your own)')
  }
  if (opts.onComplete !== undefined && typeof opts.onComplete !== 'function') {
    throw new TypeError('createUploadReceiver: onComplete must be a function')
  }
  if (opts.urlSecret !== undefined && (typeof opts.urlSecret !== 'string' || opts.urlSecret.length < 32)) {
    throw new TypeError('createUploadReceiver: urlSecret must have at least 32 characters')
  }
  if (opts.urlSecret === undefined && typeof storage.presign !== 'function') {
    throw new TypeError('createUploadReceiver requires opts.urlSecret (at least 32 characters) when the storage has no presign()')
  }
  const tombstoneTtlMs = positiveInt(opts.tombstoneTtlMs, 'tombstoneTtlMs', 7 * 24 * HOUR)
  if (tombstoneTtlMs < 72 * HOUR) {
    throw new TypeError('createUploadReceiver: tombstoneTtlMs must be at least 72 h (as long as the phone keeps its copy)')
  }
  assertCors(opts.cors, 'createUploadReceiver')
  assertOnError(opts.onError, 'createUploadReceiver')
  const leaseMs = positiveInt(opts.leaseMs, 'leaseMs', 60_000)
  const lockWaitMs = positiveInt(opts.lockWaitMs, 'lockWaitMs', LOCK_WAIT_MS)
  return {
    mountPath: opts.mountPath,
    storage,
    authorize: opts.authorize,
    checkManifest: opts.checkManifest,
    onComplete: opts.onComplete ?? null,
    urlSecret: opts.urlSecret ?? null,
    maxBytes: positiveInt(opts.maxBytes, 'maxBytes', 1024 ** 3),
    maxOpenPerSubject: positiveInt(opts.maxOpenPerSubject, 'maxOpenPerSubject', 3),
    abandonedAfterMs: positiveInt(opts.abandonedAfterMs, 'abandonedAfterMs', 72 * HOUR),
    tombstoneTtlMs,
    notifyRetryAfterSec: positiveInt(opts.notifyRetryAfterSec, 'notifyRetryAfterSec', 30),
    leaseMs,
    busyRetryAfterSec: positiveInt(opts.busyRetryAfterSec, 'busyRetryAfterSec', 2),
    checkManifestTimeoutMs: positiveInt(opts.checkManifestTimeoutMs, 'checkManifestTimeoutMs', 10_000),
    onError: opts.onError,
    onCompleteTimeoutMs: positiveInt(opts.onCompleteTimeoutMs, 'onCompleteTimeoutMs', ON_COMPLETE_TIMEOUT_MS),
    lockWaitMs,
    cors: opts.cors,
    locks: createCaptureLocks(storage, leaseMs, lockWaitMs),
  }
}

export type Live = { kind: 'none' } | { kind: 'gone' } | { kind: 'state'; state: UploadState }




export async function liveState(storage: UploadStorage, captureId: string): Promise<Live> {
  const s = await storage.get(captureId)
  if (s === null) return { kind: 'none' }
  if (isTombstone(s)) return s.expiresAt > Date.now() ? { kind: 'gone' } : { kind: 'none' }
  return { kind: 'state', state: s }
}




export type UploadStateCode = 'E_NOT_FOUND' | 'E_UPLOAD_GONE' | 'E_NOT_COMMITTED'

export class UploadStateError extends Error {
  constructor(readonly captureId: string, readonly code: UploadStateCode, who: string) {
    super(`${who}: upload ${captureId} ${code === 'E_NOT_FOUND' ? 'does not exist'
      : code === 'E_UPLOAD_GONE' ? 'was removed' : 'is not committed'}`)
    this.name = 'UploadStateError'
    Object.setPrototypeOf(this, UploadStateError.prototype)
  }
}


export function notCommitted(cur: Live, captureId: string, who: string): UploadStateError {
  return new UploadStateError(captureId, cur.kind === 'none' ? 'E_NOT_FOUND' : cur.kind === 'gone' ? 'E_UPLOAD_GONE' : 'E_NOT_COMMITTED', who)
}


export class OnCompleteTimeoutError extends Error {
  constructor(readonly captureId: string, readonly timeoutMs: number) {
    super(`onComplete of upload ${captureId} did not end within ${timeoutMs} ms; it keeps running and holds the capture`)
    this.name = 'OnCompleteTimeoutError'
  }
}

const TIMED_OUT: unique symbol = Symbol('on-complete-timed-out')
function beforeTimeout<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(TIMED_OUT), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e: unknown) => { clearTimeout(t); reject(e) })
  })
}

export type NotifyOutcome = { kind: 'ok' } | { kind: 'failed'; error: unknown } | { kind: 'lost' }











export async function notifyUnderLock(
  ctx: ReceiverContext, captureId: string, guard: LeaseGuard, who = 'receiver.complete', timeoutMs?: number,
): Promise<NotifyOutcome> {
  const cur = await liveState(ctx.storage, captureId)
  if (cur.kind !== 'state' || !cur.state.committed) throw notCommitted(cur, captureId, who)
  if (cur.state.notified) return { kind: 'ok' }
  if (guard.lost) return { kind: 'lost' }
  const onComplete = ctx.onComplete
  if (onComplete !== null) {
    const { owner, manifest, size, mimeType } = cur.state
    const running = ctx.locks.withinOnComplete(captureId, () => onComplete({ captureId, subject: owner, manifest, size, mimeType }))
    try {
      if (timeoutMs === undefined) {
        await running
      } else if (await beforeTimeout(running, timeoutMs) === TIMED_OUT) {
        const late = (error: unknown) => reportError(ctx.onError, error, { piece: 'receiver', route: 'complete', captureId })
        guard.hold(running.then(async () => {
          if (!guard.lost) await ctx.storage.markNotified(captureId).catch(late)
        }, late))
        return { kind: 'failed', error: new OnCompleteTimeoutError(captureId, timeoutMs) }
      }
    } catch (error) {
      return { kind: 'failed', error }
    }
  }
  if (guard.lost) return { kind: 'lost' }
  await ctx.storage.markNotified(captureId)
  return { kind: 'ok' }
}
