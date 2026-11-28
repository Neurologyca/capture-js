/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { Engine2Transport } from './transport'
import type { ProtocolWarningEvent } from './types'
import type {
  BaselineComputedEvent, BaselineState, BaselineStatusEvent, ProtocolStreamHandlers, StreamInterpretation,
  StreamProcessingError,
} from './protocolStream'

const BASELINE_STATES: readonly string[] = ['valid', 'invalid', 'expired', 'missing']
const COMPUTED_STATES: readonly string[] = ['valid', 'invalid']
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const oneOf = <T extends string>(v: unknown, set: readonly string[]): T | null =>
  (typeof v === 'string' && set.includes(v) ? v as T : null)
const top = (data: unknown): Record<string, unknown> =>
  (data && typeof data === 'object' ? data : {}) as Record<string, unknown>


export function decodeBaselineStatus(data: unknown): BaselineStatusEvent {
  const d = top(data)
  return {
    status: oneOf<BaselineState>(d.status, BASELINE_STATES),
    baselineAttemptId: str(d.baselineAttemptId),
    lastUpdatedAt: str(d.lastUpdatedAt),
    raw: data,
  }
}

export function decodeBaselineComputed(data: unknown): BaselineComputedEvent {
  const d = top(data)
  return {
    status: oneOf<'valid' | 'invalid'>(d.status, COMPUTED_STATES),
    baselineAttemptId: str(d.baselineAttemptId),
    timestamp: str(d.timestamp),
    raw: data,
  }
}



interface HandleStreamHandlers {
  onConnected?: () => void
  onWarning?: (w: ProtocolWarningEvent) => void
  onBaselineStatus?: (e: BaselineStatusEvent) => void
  onBaselineComputed?: (e: BaselineComputedEvent) => void
}



export type StreamListener =
  | (ProtocolStreamHandlers & { kind: 'session' })
  | (HandleStreamHandlers & { kind: 'handle' })

export interface StreamConnection {
  
  
  attach(l: StreamListener): () => void
  close(): void
  
  readonly live: boolean
  
  readonly failuresInARow: number
  
  readonly lastCloseReason: unknown
  readonly closed: boolean
}

const BACKOFF_MS = [500, 1_000, 2_000, 5_000, 10_000]


const UNAVAILABLE_AFTER = 3




interface Entry {
  listener: StreamListener
  everConnected: boolean
  warnedUnavailable: boolean
  seenLite: boolean
  seenUnknown: Set<string>
  
  misses: number
}





export function openStreamConnection(
  transport: Pick<Engine2Transport, 'openRawStream'>,
  up: string,
  opts: { _sleep?: (ms: number) => Promise<void> } = {},
): StreamConnection {
  let closed = false
  let live = false
  let failuresInARow = 0
  let lastCloseReason: unknown = null
  const entries: Entry[] = []
  let abort: () => void = () => {}
  const sleep = opts._sleep ?? ((ms: number) => new Promise<void>((r) => {
    const t = setTimeout(r, ms); (t as unknown as { unref?: () => void }).unref?.()
  }))

  
  
  
  
  
  
  
  const fanOut = (deliver: (e: Entry) => void, rethrow = true) => {
    const order = [...entries.filter((e) => e.listener.kind === 'handle'), ...entries.filter((e) => e.listener.kind === 'session')]
    let thrown: { error: unknown } | null = null
    for (const e of order) {
      if (closed) break
      if (!entries.includes(e)) continue
      try { deliver(e) } catch (error) {
        if (e.listener.kind === 'session' && thrown == null) thrown = { error }
      }
    }
    if (rethrow && thrown != null) throw thrown.error
  }

  const onEvent = (event: string, data: unknown) => {
    if (closed) return
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
    const payload = (d.payload && typeof d.payload === 'object' ? d.payload : {}) as Record<string, unknown>
    
    
    const stepOrder = typeof d.stepOrder === 'number' ? d.stepOrder : undefined
    
    
    const warn = (w: ProtocolWarningEvent) => fanOut((e) => { if (e.listener.kind === 'session') e.listener.onWarning?.(w) })
    switch (event) {
      case 'connected':
        failuresInARow = 0     
        live = true
        fanOut((e) => {
          e.everConnected = true   
          e.misses = 0
          e.listener.onConnected?.()
        })
        break
      
      
      case 'hci.warning':
        warn({
          code: 'hci.warning',
          hci: typeof payload.hci === 'string' ? payload.hci : undefined,
          message: String(payload.message ?? ''),
          stepOrder,
        })
        break
      case 'processing.error': {
        const err: StreamProcessingError = {
          category: String(payload.errorCategory ?? 'unknown'),
          message: String(payload.message ?? 'processing.error'),
          stepOrder,
          ...(typeof d.protocolMechanicId === 'string' ? { protocolMechanicId: d.protocolMechanicId } : {}),
        }
        fanOut((e) => { if (e.listener.kind === 'session') e.listener.onProcessingError(err) })
        break
      }
      case 'constellation.complete': {
        const i: StreamInterpretation = {
          interpretation: typeof payload.interpretation === 'string' ? payload.interpretation : '',
          structured: payload.structured_data,
          metadata: (payload.metadata && typeof payload.metadata === 'object'
            ? payload.metadata as Record<string, unknown>
            : undefined),
          stepOrder,
          ...(typeof d.protocolMechanicId === 'string' ? { protocolMechanicId: d.protocolMechanicId } : {}),
          raw: data,
        }
        fanOut((e) => { if (e.listener.kind === 'session') e.listener.onInterpretation(i) })
        break
      }
      
      
      
      
      
      case 'quality.warning':
        warn({
          code: 'quality.warning',
          message: String(payload.message ?? 'quality.warning'),
          stepOrder,
        })
        break
      
      
      case 'lite.complete':
        fanOut((e) => {
          if (e.listener.kind !== 'session' || e.seenLite) return
          e.seenLite = true
          e.listener.onWarning?.({ code: 'lite.complete', message: 'a lite analysis completed; the canonical interpretation is still pending' })
        })
        break
      
      
      
      
      
      
      
      case 'session.abandoned': {
        const pm = typeof d.protocolMechanicId === 'string' ? d.protocolMechanicId : null
        const inactive = typeof payload.inactiveSeconds === 'number' ? payload.inactiveSeconds : null
        warn({
          code: 'stream.session-abandoned',
          message: `the Engine closed an attempt of this enrolment for inactivity (${pm == null ? 'mechanic not given' : `mechanic ${pm}`}, ` +
            `${inactive == null ? 'inactivity not given' : `${inactive} s inactive`}): a live session, or a recording's reservation ` +
            'that expired. It is not an error of the person.',
        })
        break
      }
      
      case 'stream.end':
        break
      
      
      
      case 'results.ready':
        break
      
      
      case 'baseline.status': {
        const s = decodeBaselineStatus(data)
        fanOut((e) => e.listener.onBaselineStatus?.(s))
        break
      }
      case 'baseline.computed': {
        const c = decodeBaselineComputed(data)
        fanOut((e) => e.listener.onBaselineComputed?.(c))
        break
      }
      
      
      
      
      default:
        fanOut((e) => {
          if (e.seenUnknown.has(event)) return
          e.seenUnknown.add(event)
          e.listener.onWarning?.({
            code: 'stream.unknown-event',
            message: `the stream emitted "${event}", which this SDK version does not handle`,
            stepOrder,
          })
        })
        break
    }
  }

  const unavailableMessage = (attempts: number, reason: unknown) =>
    `could not open /stream/${up} after ${attempts} attempts (${String(reason)}). ` +
    'Capturing in degraded mode: early failure detection is lost and only the HTTP reconciliation ' +
    'remains. Check that the proxy forwards /stream/{userProtocolId}.'

  
  
  
  
  const tellWhereItStands = (entry: Entry) => {
    const wasLive = live
    if (!wasLive && failuresInARow < UNAVAILABLE_AFTER) return
    queueMicrotask(() => {
      if (closed || !entries.includes(entry) || live !== wasLive) return
      if (!live && failuresInARow < UNAVAILABLE_AFTER) return
      try {
        if (live) {
          entry.everConnected = true
          entry.misses = 0
          entry.listener.onConnected?.()
        } else {
          entry.warnedUnavailable = true
          entry.listener.onWarning?.({ code: 'stream.unavailable', message: unavailableMessage(failuresInARow, lastCloseReason) })
        }
      } catch {   }
    })
  }

  const connect = () => {
    if (closed) return
    abort = transport.openRawStream(up, onEvent, (reason) => {
      if (closed) return
      live = false
      failuresInARow++
      lastCloseReason = reason ?? null
      void (async () => {
        
        
        fanOut((e) => {
          e.misses++
          
          
          if (e.listener.kind === 'session') e.listener.onReconcile()
        }, false)
        
        
        
        fanOut((e) => {
          if (!e.everConnected && !e.warnedUnavailable && e.misses >= UNAVAILABLE_AFTER) {
            e.warnedUnavailable = true
            e.listener.onWarning?.({
              code: 'stream.unavailable',
              message: unavailableMessage(e.misses, reason),
            })
          }
        }, false)
        await sleep(BACKOFF_MS[Math.min(failuresInARow - 1, BACKOFF_MS.length - 1)])
        if (!closed) connect()
      })()
    })
  }

  
  
  let started = false
  return {
    attach(listener) {
      if (closed) return () => {}
      const entry: Entry = {
        listener, everConnected: false, warnedUnavailable: false, seenLite: false, seenUnknown: new Set(), misses: 0,
      }
      entries.push(entry)
      if (!started) { started = true; connect() } else tellWhereItStands(entry)
      return () => { const i = entries.indexOf(entry); if (i >= 0) entries.splice(i, 1) }
    },
    close() { if (closed) return; closed = true; live = false; abort() },
    get live() { return live },
    get failuresInARow() { return failuresInARow },
    get lastCloseReason() { return lastCloseReason },
    get closed() { return closed },
  }
}

