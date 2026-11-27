/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { Engine2Transport } from './transport'
import type { ProtocolWarningEvent } from './types'

export interface StreamProcessingError {
  category: string; message: string; stepOrder?: number
  
  protocolMechanicId?: string
}
export interface StreamInterpretation {
  interpretation: string
  structured?: unknown
  metadata?: Record<string, unknown>
  stepOrder?: number
  
  
  protocolMechanicId?: string
  raw: unknown
}

export interface ProtocolStreamHandlers {
  onConnected: () => void
  onWarning: (w: ProtocolWarningEvent) => void
  onProcessingError: (e: StreamProcessingError) => void
  onInterpretation: (i: StreamInterpretation) => void
  
  
  
  onReconcile: () => void
}

const BACKOFF_MS = [500, 1_000, 2_000, 5_000, 10_000]


const UNAVAILABLE_AFTER = 3





export function openProtocolStream(
  transport: Pick<Engine2Transport, 'openRawStream'>,
  up: string,
  h: ProtocolStreamHandlers,
  opts: { _sleep?: (ms: number) => Promise<void> } = {},
): () => void {
  let closed = false
  let attempt = 0
  let everConnected = false
  let warnedUnavailable = false
  
  
  
  
  let seenLite = false
  const seenUnknown = new Set<string>()
  let abort: () => void = () => {}
  const sleep = opts._sleep ?? ((ms: number) => new Promise<void>((r) => {
    const t = setTimeout(r, ms); (t as unknown as { unref?: () => void }).unref?.()
  }))

  const onEvent = (event: string, data: unknown) => {
    if (closed) return
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
    const payload = (d.payload && typeof d.payload === 'object' ? d.payload : {}) as Record<string, unknown>
    
    
    const stepOrder = typeof d.stepOrder === 'number' ? d.stepOrder : undefined
    switch (event) {
      case 'connected':
        attempt = 0            
        everConnected = true   
        h.onConnected()
        break
      
      
      case 'hci.warning':
        h.onWarning({
          code: 'hci.warning',
          hci: typeof payload.hci === 'string' ? payload.hci : undefined,
          message: String(payload.message ?? ''),
          stepOrder,
        })
        break
      case 'processing.error':
        h.onProcessingError({
          category: String(payload.errorCategory ?? 'unknown'),
          message: String(payload.message ?? 'processing.error'),
          stepOrder,
          ...(typeof d.protocolMechanicId === 'string' ? { protocolMechanicId: d.protocolMechanicId } : {}),
        })
        break
      case 'constellation.complete':
        h.onInterpretation({
          interpretation: typeof payload.interpretation === 'string' ? payload.interpretation : '',
          structured: payload.structured_data,
          metadata: (payload.metadata && typeof payload.metadata === 'object'
            ? payload.metadata as Record<string, unknown>
            : undefined),
          stepOrder,
          ...(typeof d.protocolMechanicId === 'string' ? { protocolMechanicId: d.protocolMechanicId } : {}),
          raw: data,
        })
        break
      
      
      
      
      
      case 'quality.warning':
        h.onWarning({
          code: 'quality.warning',
          message: String(payload.message ?? 'quality.warning'),
          stepOrder,
        })
        break
      
      
      case 'lite.complete':
        if (!seenLite) {
          seenLite = true
          h.onWarning({ code: 'lite.complete', message: 'a lite analysis completed; the canonical interpretation is still pending' })
        }
        break
      
      
      
      
      
      
      
      case 'session.abandoned': {
        const pm = typeof d.protocolMechanicId === 'string' ? d.protocolMechanicId : null
        const inactive = typeof payload.inactiveSeconds === 'number' ? payload.inactiveSeconds : null
        h.onWarning({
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
      
      
      case 'baseline.status':
      case 'baseline.computed':
        break
      
      
      
      
      default:
        if (!seenUnknown.has(event)) {
          seenUnknown.add(event)
          h.onWarning({
            code: 'stream.unknown-event',
            message: `the stream emitted "${event}", which this SDK version does not handle`,
            stepOrder,
          })
        }
        break
    }
  }

  const connect = () => {
    if (closed) return
    abort = transport.openRawStream(up, onEvent, (reason) => {
      if (closed) return
      void (async () => {
        
        h.onReconcile()
        
        
        
        if (!everConnected && !warnedUnavailable && attempt + 1 >= UNAVAILABLE_AFTER) {
          warnedUnavailable = true
          h.onWarning({
            code: 'stream.unavailable',
            message: `could not open /stream/${up} after ${attempt + 1} attempts (${String(reason)}). ` +
              'Capturing in degraded mode: early failure detection is lost and only the HTTP reconciliation ' +
              'remains. Check that the proxy forwards /stream/{userProtocolId}.',
          })
        }
        await sleep(BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)])
        if (!closed) connect()
      })()
    })
  }

  connect()
  return () => { closed = true; abort() }
}
