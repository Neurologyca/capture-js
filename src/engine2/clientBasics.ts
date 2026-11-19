/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */







import { Engine2Transport } from './transport'
import { ProtocolUsageError, SessionDirtyError } from './errors'
import type { CaptureProtocolOpts, ProtocolSessionHandle } from './protocolSession'
import type { TokenProvider } from '../types'
import type { ProtocolWarningEvent, Taxonomy2 } from './types'








export const OUTCOME_DEADLINE_MS = 240_000



export const owns = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)











export function warnIfInsecureBaseUrl(url: string, onWarning?: (w: ProtocolWarningEvent) => void): void {
  let parsed: URL
  try { parsed = new URL(url) } catch { return }   
  if (parsed.protocol !== 'http:') return
  if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return
  
  
  onWarning?.({
    code: 'config.insecure-base-url',
    message: `baseUrl points at ${parsed.origin}, which uses http:, not https: — biometric landmarks and any transcript text ` +
      'would travel unencrypted. Use https:, or a relative path (e.g. "/engine") that inherits the ' +
      "page's own scheme.",
  })
}







export function warnIfNoWarningSink(onWarning: unknown, message: string): void {
  if (!onWarning) console.warn(message)
}







export function warnIfTokenMissing(
  getToken: unknown, baseUrl: string, onWarning?: (w: ProtocolWarningEvent) => void, credentials?: RequestCredentials,
): void {
  if (getToken || credentials === 'include') return
  let target: URL
  try { target = new URL(baseUrl) } catch { return }   
  const here = typeof location !== 'undefined' && typeof location.origin === 'string' ? location.origin : null
  if (here !== null && target.origin === here) return
  
  onWarning?.({
    code: 'token.missing',
    message: `There is no getToken and baseUrl points at ${target.origin}, which is not this page's origin (or there is no page origin to compare): no request will carry Authorization. ` +
      'That is right only behind a proxy that puts its own token (createEngineProxy of capture-server); the Engine ' +
      'itself answers 401. Point baseUrl at your proxy (e.g. "/engine"), or pass getToken; for your proxy on another ' +
      "origin, pass credentials: 'include'.",
  })
}

export function assertBaseUrl(baseUrl: string | undefined, factory = 'createProtocolClient'): asserts baseUrl is string {
  if (!baseUrl) throw new Error(`${factory}: baseUrl is required (or a tenant config carrying engineBaseUrl)`)
  assertNoCredentialsInBaseUrl(baseUrl, factory, 'baseUrl')
}






export function assertNoCredentialsInBaseUrl(url: string, factory: string, option: string): void {
  let u: URL
  try { u = new URL(url, 'http://base.invalid') } catch { return }
  if (u.username !== '' || u.password !== '') {
    throw new TypeError(`${factory}: ${option} must not carry credentials (user:pass@); the Engine's credential goes through getToken or your proxy. The URL is not repeated here so the secret stays out of logs.`)
  }
}

export function assertContextId(taxonomy: Taxonomy2 | undefined, factory = 'createProtocolClient'): asserts taxonomy is Taxonomy2 {
  if (!taxonomy?.contextId) {
    throw new Error(
      `${factory}: taxonomy.contextId is required (without it the interpretation service resolves the target by phrase, silently)`,
    )
  }
}

export function buildTransport(config: {
  _transport?: Engine2Transport; getToken?: TokenProvider; requestTimeoutMs?: number; credentials?: RequestCredentials
  onWarning?: (w: ProtocolWarningEvent) => void
}, baseUrl: string): Engine2Transport {
  return config._transport ?? new Engine2Transport({
    baseUrl,
    getToken: config.getToken,
    requestTimeoutMs: config.requestTimeoutMs,
    credentials: config.credentials,
    onWarning: config.onWarning,
  })
}








const IN_FLIGHT_KEY = Symbol.for('@neurologyca/capture.inFlight')
type InFlightHolder = { [IN_FLIGHT_KEY]?: Set<string> }
function inFlightSlots(): Set<string> {
  const holder = globalThis as unknown as InFlightHolder
  return (holder[IN_FLIGHT_KEY] ??= new Set<string>())
}








type SlotHandle = Omit<ProtocolSessionHandle, 'stop'> & { stop(): Promise<unknown> }
export type WrappedHandle<S extends SlotHandle> = Omit<ProtocolSessionHandle, 'stop'> & { stop: S['stop'] }



export async function openInSlot<S extends SlotHandle>(
  opts: CaptureProtocolOpts, open: () => Promise<S>, hooks: { onOver?: () => void } = {},
): Promise<{ session: S; wrapped: WrappedHandle<S> }> {
  const key = `${opts.userProtocolId}|${opts.protocolMechanicId}`
  const inFlight = inFlightSlots()
  if (inFlight.has(key)) {
    throw new SessionDirtyError(
      `a capture is already running for (${opts.userProtocolId}, ${opts.protocolMechanicId}) in this page`,
    )
  }
  inFlight.add(key)
  let over = false
  
  const giveBack = (): void => {
    if (over) return
    over = true
    inFlight.delete(key)
    try { hooks.onOver?.() } catch {   }
  }
  let session: S
  try {
    session = await open()
  } catch (e) {
    giveBack()
    throw e
  }
  
  
  
  
  
  
  const release = <T>(p: Promise<T>): Promise<T> => p.then(
    (v) => { giveBack(); return v },
    (e) => { if (!(e instanceof ProtocolUsageError)) giveBack(); throw e },
  )
  
  
  
  
  let lastInner: unknown = null
  let lastWrapped: unknown = null
  const stop = () => {
    const inner = session.stop()
    if (inner !== lastInner) { lastInner = inner; lastWrapped = release(inner) }
    return lastWrapped
  }
  const wrapped: WrappedHandle<S> = {
    plan: session.plan,
    correlationId: session.correlationId,
    captureId: session.captureId,
    step: (order: number) => session.step(order),
    stepTiming: () => session.stepTiming(),
    stop: stop as S['stop'],
    abort: () => release(session.abort()),
  }
  return { session, wrapped }
}
