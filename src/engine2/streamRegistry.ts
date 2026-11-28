/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { StreamInUseError, UnknownOptionError } from './errors'
import { openStreamConnection, type StreamConnection } from './streamConnection'
import type { Engine2Transport } from './transport'
import type { ProtocolWarningEvent } from './types'
import type { BaselineComputedEvent, BaselineStatusEvent, ProtocolStreamHandlers } from './protocolStream'

/** Why a stream handle closed: `'closed'` by its own `close()`, `'capture-ended'` when the last capture that used it
 *  ended, `'replaced'` by a later `openStream` of the same enrolment. More reasons may be added. */
export type StreamCloseReason = 'closed' | 'capture-ended' | 'replaced'

/** The callbacks of `client.openStream`. Each is optional; an exception thrown by one is swallowed. */
export interface OpenStreamOptions {
  /** The stream connected (again after every reconnection). */
  onConnected?: () => void
  /** `baseline.status`: the state of the stored baseline of the enrolment's user; it comes again on every reconnection. */
  onBaselineStatus?: (e: BaselineStatusEvent) => void
  /** `baseline.computed`: a baseline attempt finished computing. */
  onBaselineComputed?: (e: BaselineComputedEvent) => void
  /** Only `stream.unavailable` and `stream.unknown-event`: the capture's own warnings go to its client's `onWarning`. */
  onWarning?: (w: ProtocolWarningEvent) => void
  /** Called once, synchronously, when the handle closes. An `openStream` of the same enrolment called from inside
   *  `onClose('replaced')` throws `StreamInUseError`: the `openStream` that replaced this handle opens the new one. */
  onClose?: (reason: StreamCloseReason) => void
}

/** The stream of one enrolment, opened before a capture so that `captureProtocol` of the same enrolment on the same
 *  client reuses its connection. It closes when the last capture that used it ends, or with `close()`. */
export interface ProtocolStreamHandle {
  /** The enrolment whose stream this is. */
  readonly userProtocolId: string
  /** True once closed; a closed handle fires no more callbacks. */
  readonly closed: boolean
  /** Closes the handle (idempotent). With a capture using the connection, the connection stays until that capture
   *  ends. */
  close(): void
}




export interface CaptureStreams {
  forCapture(up: string, h: ProtocolStreamHandlers, openPrivate: () => () => void): () => void
}

export interface StreamRegistry extends CaptureStreams {
  open(up: string, opts: OpenStreamOptions): ProtocolStreamHandle
}

const OPEN_STREAM_OPTIONS: Record<keyof OpenStreamOptions, true> = {
  onConnected: true, onBaselineStatus: true, onBaselineComputed: true, onWarning: true, onClose: true,
}


export function assertOpenStreamArgs(up: unknown, opts: unknown): void {
  if (typeof up !== 'string' || up === '') {
    
    throw new UnknownOptionError(`openStream: userProtocolId must be a non-empty string (got ${typeof up === 'string' ? 'an empty string' : up === null ? 'null' : typeof up}).`)
  }
  if (opts === undefined) return
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new UnknownOptionError('openStream: the options must be an object of callbacks.')
  }
  for (const [key, value] of Object.entries(opts)) {
    if (value === undefined) continue
    if (!Object.prototype.hasOwnProperty.call(OPEN_STREAM_OPTIONS, key)) {
      throw new UnknownOptionError(
        `openStream: unknown option "${key}". Valid options: ${Object.keys(OPEN_STREAM_OPTIONS).join(', ')}.`,
      )
    }
    
    if (typeof value !== 'function') {
      throw new UnknownOptionError(`openStream: option "${key}" must be a function (got ${value === null ? 'null' : typeof value}).`)
    }
  }
}



interface Shared {
  conn: StreamConnection
  attached: number
  handleClosed: boolean
  detachHandle: () => void
  onClose: ((reason: StreamCloseReason) => void) | undefined
}



export function createStreamRegistry(
  transport: Pick<Engine2Transport, 'openRawStream'>,
  opts: { _sleep?: (ms: number) => Promise<void> } = {},
): StreamRegistry {
  const shared = new Map<string, Shared>()
  const privates = new Map<string, number>()
  
  
  const replacing = new Set<string>()

  
  const closeHandle = (s: Shared, reason: StreamCloseReason) => {
    if (s.handleClosed) return
    s.handleClosed = true
    s.detachHandle()
    try { s.onClose?.(reason) } catch {   }
  }
  const drop = (up: string, s: Shared) => {
    s.conn.close()
    if (shared.get(up) === s) shared.delete(up)
  }

  return {
    open(up, o) {
      if (replacing.has(up)) {
        throw new StreamInUseError(
          `openStream: the handle of ${up} is being replaced by another openStream; do not reopen it from onClose('replaced').`,
        )
      }
      
      const old = shared.get(up)
      if (old) {
        if (old.attached > 0) {
          throw new StreamInUseError(
            `openStream: a capture of ${up} is using this client's stream of it; open a new one when that capture ends.`,
          )
        }
        drop(up, old)
        replacing.add(up)
        try { closeHandle(old, 'replaced') } finally { replacing.delete(up) }
      }
      if ((privates.get(up) ?? 0) > 0) {
        throw new StreamInUseError(
          `openStream: a capture of ${up} has its own stream open in this client; open one when that capture ends.`,
        )
      }
      const conn = openStreamConnection(transport, up, opts)
      const s: Shared = { conn, attached: 0, handleClosed: false, detachHandle: () => {}, onClose: o.onClose }
      try {
        
        s.detachHandle = conn.attach({
          kind: 'handle',
          onConnected: o.onConnected, onWarning: o.onWarning,
          onBaselineStatus: o.onBaselineStatus, onBaselineComputed: o.onBaselineComputed,
        })
      } catch (e) {
        
        
        conn.close()
        throw e
      }
      shared.set(up, s)
      return {
        userProtocolId: up,
        get closed() { return s.handleClosed },
        close() {
          if (s.handleClosed) return
          closeHandle(s, 'closed')
          
          if (s.attached === 0) drop(up, s)
        },
      }
    },

    forCapture(up, h, openPrivate) {
      const s = shared.get(up)
      if (s && !s.handleClosed) {
        s.attached++
        const detach = s.conn.attach({ ...h, kind: 'session' })
        let done = false
        return () => {
          if (done) return
          done = true
          detach()
          s.attached--
          
          
          if (s.attached === 0) { closeHandle(s, 'capture-ended'); drop(up, s) }
        }
      }
      
      const release = () => {
        const n = (privates.get(up) ?? 1) - 1
        if (n > 0) privates.set(up, n); else privates.delete(up)
      }
      privates.set(up, (privates.get(up) ?? 0) + 1)
      let close: () => void
      try { close = openPrivate() } catch (e) { release(); throw e }
      let done = false
      return () => {
        if (done) return
        done = true
        release()
        close()
      }
    },
  }
}
