/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { BackendFrame, TokenProvider } from '../types'
import type { SttResult } from '../stt'
import type { SpeechSlice } from '../speechAccumulator'
import { consumeSse } from '../sseStream'
import type { SendOutcome } from './stepBatcher'
import type { ProtocolPlan, StepDelivery, ProtocolWarningEvent, SessionAttempt, Baseline2Info, Taxonomy2 } from './types'
import { conflictFrom, ProtocolConflictError } from './conflict'
import { normalizeCaptureId } from './captureId'
import { parseRetryAfter } from '../retryAfter'
import { credentialsInit } from '../credentials'

export interface Engine2TransportOpts {
  baseUrl: string
  
  
  getToken?: TokenProvider
  requestTimeoutMs?: number
  
  credentials?: RequestCredentials
  onWarning?: (w: ProtocolWarningEvent) => void
  /** @internal */
  _sleep?: (ms: number) => Promise<void>
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)


export const DEFAULT_TIMEOUT_MS = 15_000

const EPOCH_MS_FLOOR = 1_000_000_000_000


const EXPECTED_LANDMARKS = 478


const RATE_LIMIT_REASON = 'CAPTURE_TOKEN_RATE_LIMIT'
const RATE_LIMIT_DEFAULT_WAIT_MS = 60_000
const RATE_LIMIT_MAX_WAIT_MS = 120_000
const RATE_LIMIT_MAX_WAITS = 5

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown) {
    super(message)
    this.name = 'HttpError'
    Object.setPrototypeOf(this, HttpError.prototype)
  }
}





function epochMs(name: string, v: number): number {
  if (!Number.isFinite(v)) throw new RangeError(`${name} must be a finite epoch in ms, got ${String(v)}`)
  return Math.round(v)
}

export class Engine2Transport {
  private token = ''
  private tokenExpiresAt = 0
  
  
  
  
  
  private warnedLandmarksRoutes = new Set<'protocol' | 'baseline'>()
  private _lastServerDate: Date | null = null

  
  
  
  
  get lastServerDate(): Date | null { return this._lastServerDate }

  
  
  get requestTimeoutMs(): number { return this.opts.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS }

  constructor(protected opts: Engine2TransportOpts) {}

  
  invalidateToken(): void { this.token = ''; this.tokenExpiresAt = 0 }

  protected async ensureToken(): Promise<string> {
    
    if (!this.opts.getToken) return ''
    const now = Date.now()
    if (this.token && (!this.tokenExpiresAt || this.tokenExpiresAt - 5_000 > now)) return this.token
    
    
    
    
    this.minting ??= this.mintToken().finally(() => { this.minting = null })
    return this.minting
  }

  private minting: Promise<string> | null = null

  private async mintToken(): Promise<string> {
    const { token, expiresAt } = await this.opts.getToken!()
    if (expiresAt != null && expiresAt > 0 && expiresAt < EPOCH_MS_FLOOR) {
      
      
      
      
      this.opts.onWarning?.({
        code: 'token.expiresAt',
        message: `getToken returned expiresAt=${expiresAt}, which looks like seconds (POST /token returns ` +
          'expiresIn in seconds) rather than epoch ms. The value is ignored and the token is cached with no ' +
          'expiry, so expect one 401 near minute 61 (recovered automatically). Convert it: ' +
          'expiresAt = Date.now() + expiresIn * 1000.',
      })
    }
    this.token = String(token ?? '').trim()
    this.tokenExpiresAt = expiresAt != null && expiresAt >= EPOCH_MS_FLOOR ? expiresAt : 0
    return this.token
  }

  protected async authHeaders(json = true): Promise<Record<string, string>> {
    const h: Record<string, string> = {}
    if (json) h['Content-Type'] = 'application/json'
    const t = await this.ensureToken()
    if (t) h.Authorization = `Bearer ${t}`
    return h
  }

  
  
  
  
  
  
  
  private correlationHeaders(id?: string): Record<string, string> {
    return id ? { 'X-Correlation-Id': id } : {}
  }

  
  
  
  
  
  
  protected async fetchT(
    path: string, init: RequestInit = {}, ms?: number, external?: AbortSignal, waited?: { ms: number },
  ): Promise<Response> {
    for (let waits = 0; ; waits++) {
      const res = await this.fetchOnce(path, init, ms, external)
      if (res.status !== 429 || waits >= RATE_LIMIT_MAX_WAITS) return res
      const body = (await res.clone().json().catch(() => null)) as { reason?: unknown } | null
      if (body?.reason !== RATE_LIMIT_REASON) return res
      const wait = Math.max(1_000, parseRetryAfter(res.headers.get('retry-after')) ?? RATE_LIMIT_DEFAULT_WAIT_MS)
      if (wait > RATE_LIMIT_MAX_WAIT_MS) return res
      this.opts.onWarning?.({
        code: 'transport.rate-limited',
        message: `${init.method ?? 'GET'} ${path.split('?')[0]} → 429 ${RATE_LIMIT_REASON}: the capture token's ` +
          `per-minute limit for this capture was reached. Nothing was processed; sending the same request again ` +
          `in ${Math.ceil(wait / 1000)} s.`,
      })
      await this.waitOrAbort(wait, external)
      if (waited) waited.ms += wait
    }
  }

  
  private async waitOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (!signal) return this.sleep(ms)
    if (signal.aborted) throw new DOMException('aborted', 'AbortError')
    let onAbort = () => {}
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new DOMException('aborted', 'AbortError'))
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try { await Promise.race([this.sleep(ms), aborted]) } finally { signal.removeEventListener('abort', onAbort) }
  }

  private async fetchOnce(path: string, init: RequestInit, ms?: number, external?: AbortSignal): Promise<Response> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), ms ?? this.opts.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS)
    const onExt = () => ctrl.abort()
    if (external) { if (external.aborted) ctrl.abort(); else external.addEventListener('abort', onExt, { once: true }) }
    try {
      const res = await fetch(`${this.opts.baseUrl}${path}`, { ...init, ...credentialsInit(this.opts.credentials), signal: ctrl.signal })
      
      
      
      const d = res.headers.get('date')
      if (d) { const parsed = new Date(d); if (!Number.isNaN(parsed.getTime())) this._lastServerDate = parsed }
      return res
    } finally {
      clearTimeout(timer)
      external?.removeEventListener('abort', onExt)
    }
  }

  
  
  async getJson(path: string, signal?: AbortSignal): Promise<unknown> {
    const res = await this.fetchT(path, { method: 'GET', headers: await this.authHeaders(false) }, undefined, signal)
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new HttpError(res.status, `GET ${path} → ${res.status}`, body)
    return body
  }

  async getPlan(up: string, pm: string): Promise<ProtocolPlan> {
    const b = (await this.getJson(
      `/user-protocols/${encodeURIComponent(up)}/mechanics/${encodeURIComponent(pm)}`,
    )) as Record<string, unknown> | null
    
    
    
    const wrapped = b?.mechanic != null
    const mech = (b?.mechanic ?? b ?? {}) as Record<string, unknown>
    const raw = Array.isArray(mech.steps) ? (mech.steps as unknown[]) : []
    
    
    
    const steps = raw
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s) => ({
        order: typeof s.order === 'number' ? s.order : 0,
        type: String(s.type ?? ''),
        
        pid: typeof s.pid === 'string' && s.pid !== '' ? s.pid : null,
        description: typeof s.description === 'string' ? s.description : null,
        category: typeof s.category === 'string' ? s.category : null,
        
        
        minTimeSeconds: typeof s.minTimeSeconds === 'number' ? s.minTimeSeconds : null,
        maxTimeSeconds: typeof s.maxTimeSeconds === 'number' ? s.maxTimeSeconds : null,
        targetConstellationHciId: typeof s.targetConstellationHciId === 'string' ? s.targetConstellationHciId : null,
        
        
        delivery: isPlainObject(s.delivery) ? (s.delivery as StepDelivery) : null,
        optional: typeof s.optional === 'boolean' ? s.optional : null,
        
        expectsSpeech: typeof s.expectsSpeech === 'string' && s.expectsSpeech !== '' ? s.expectsSpeech : null,
        presentationSeconds: typeof s.presentationSeconds === 'number' ? s.presentationSeconds : null,
        rounds: typeof s.rounds === 'number' ? s.rounds : null,
        
        
        
        phases: Array.isArray(s.phases)
          ? (s.phases as Record<string, unknown>[])
            .filter((f) => f && typeof f === 'object')
            .map((f) => ({
              order: typeof f.order === 'number' ? f.order : 0,
              phase: String(f.phase ?? ''),
              seconds: typeof f.seconds === 'number' ? f.seconds : 0,
              mediaPid: typeof f.mediaPid === 'string' ? f.mediaPid : null,
            }))
          : [],
        media: Array.isArray(s.media)
          ? (s.media as Record<string, unknown>[])
            .filter((m) => m && typeof m === 'object')
            .map((m) => ({
              pid: String(m.pid ?? ''),
              kind: String(m.kind ?? ''),
              location: typeof m.location === 'string' ? m.location : null,
              
              
              
              body: m.body !== null && typeof m.body === 'object'
                ? (m.body as Record<string, string>)
                : null,
            }))
          : [],
      }))
      .sort((x, y) => x.order - y.order)
    return {
      flowMode: mech.flowMode === 'free' ? 'free' : 'fixed',
      mechanicName: String(mech.name ?? ''),
      steps,
      
      position: wrapped && typeof b?.order === 'number' ? (b.order as number) : null,
      timeBetweenSessionsSeconds:
        wrapped && typeof b?.timeBetweenSessionsSeconds === 'number'
          ? (b.timeBetweenSessionsSeconds as number)
          : null,
    }
  }

  
  
  async getSessions(up: string, pm: string): Promise<SessionAttempt[]> {
    const b = await this.getJson(`/user-protocols/${encodeURIComponent(up)}/${encodeURIComponent(pm)}/sessions`)
    const arr = Array.isArray(b)
      ? b
      : Array.isArray((b as { sessions?: unknown })?.sessions)
        ? (b as { sessions: unknown[] }).sessions
        : []
    return (arr as Record<string, unknown>[])
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        status: String(a.status ?? ''),
        createdAt: String(a.createdAt ?? a.created_at ?? ''),
        captureId: typeof a.captureId === 'string' && a.captureId.trim() !== '' ? a.captureId : null,
      }))
  }

  async getProtocol(up: string): Promise<{
    
    
    status: string | null
    sessionsCompleted: number
    nextProtocolMechanic: { protocolMechanicId: string; order: number | null; mechanicName: string | null } | null
    
    
    
    mechanics: { protocolMechanicId: string; order: number | null; mechanicName: string | null; completed: boolean }[]
    
    
    
    baselineWarning: { missing: boolean; expired: boolean; message: string } | null
    
    
    interpreted: boolean | null
  }> {
    const b = (await this.getJson(`/user-protocols/${encodeURIComponent(up)}`)) as Record<string, unknown> | null
    const mechanics = Array.isArray(b?.mechanics) ? (b!.mechanics as Record<string, unknown>[]) : []
    const bw = b?.baselineWarning as Record<string, unknown> | undefined
    const npm = b?.nextProtocolMechanic as Record<string, unknown> | null | undefined
    return {
      status: typeof b?.status === 'string' ? b.status : null,
      sessionsCompleted: typeof b?.sessionsCompleted === 'number' ? (b.sessionsCompleted as number) : 0,
      
      
      
      nextProtocolMechanic: npm && typeof npm === 'object'
        ? {
            protocolMechanicId: String(npm.protocolMechanicId ?? ''),
            order: typeof npm.order === 'number' ? (npm.order as number) : null,
            mechanicName: typeof npm.mechanicName === 'string' ? npm.mechanicName : null,
          }
        : null,
      mechanics: mechanics.map((m) => ({
        protocolMechanicId: String(m.protocolMechanicId ?? m.id ?? ''),
        
        
        
        
        order: typeof m.order === 'number' ? (m.order as number) : null,
        
        mechanicName: typeof m.mechanicName === 'string' ? m.mechanicName : null,
        completed: m.completed === true,
      })),
      baselineWarning: bw && typeof bw === 'object'
        ? { missing: bw.missing === true, expired: bw.expired === true, message: String(bw.message ?? '') }
        : null,
      interpreted: typeof (b?.protocol as Record<string, unknown> | undefined)?.interpreted === 'boolean'
        ? ((b!.protocol as Record<string, unknown>).interpreted as boolean) : null,
    }
  }

  
  
  async getResults(up: string, pm: string, signal?: AbortSignal): Promise<unknown> {
    return this.getJson(`/results/${encodeURIComponent(up)}/${encodeURIComponent(pm)}`, signal)
  }

  
  
  async getBaseline(userId: string): Promise<Baseline2Info | null> {
    const res = await this.fetchT(`/users/${encodeURIComponent(userId)}/baseline`, {
      method: 'GET', headers: await this.authHeaders(false),
    })
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (res.status === 404) {
      
      
      
      
      
      
      
      
      
      const detail = String(body?.message ?? body?.detail ?? '')
      if (/no baseline found/i.test(detail)) return null
      
      
      throw new HttpError(
        404,
        `GET /users/${userId}/baseline → 404 "${detail || 'Not found.'}". Either the user does not exist in ` +
        'this tenant, or the proxy does not forward /users/*/baseline.',
        body,
      )
    }
    if (!res.ok) throw new HttpError(res.status, `GET /users/${userId}/baseline → ${res.status}`, body)
    
    
    
    return {
      lastUpdatedAt: typeof body?.lastUpdatedAt === 'string' ? body.lastUpdatedAt : null,
      isValid: body?.isValid === true,
      expiryDays: typeof body?.expiryDays === 'number' ? (body.expiryDays as number) : null,
    }
  }

  

  
  
  
  
  
  
  
  
  
  
  
  private conflictOr(status: number, body: unknown): ProtocolConflictError | null {
    if (status !== 409) return null
    const got = conflictFrom(body)
    if (!got) return null
    for (const code of got.warnings) {
      this.opts.onWarning?.({ code, message: `409 ${got.error.reason}: ${code}` })
    }
    return got.error
  }

  
  
  
  
  
  
  
  
  
  private warnLandmarkCount(frames: BackendFrame[], route: 'protocol' | 'baseline', stepOrder?: number): void {
    
    const n = frames.find((f) => (f.landmarks?.length ?? 0) > 0)?.landmarks.length
    if (n != null && n !== EXPECTED_LANDMARKS && !this.warnedLandmarksRoutes.has(route)) {
      this.warnedLandmarksRoutes.add(route)
      this.opts.onWarning?.({
        code: 'frames.landmarkCount',
        message: `frames carry ${n} landmarks, expected ${EXPECTED_LANDMARKS}. The Engine accepts them with 202 ` +
          'and then discards them silently: the session never closes, /results stays empty and no error is ever ' +
          'raised. Check the kodec version.',
        ...(stepOrder != null ? { stepOrder } : {}),
      })
    }
  }

  private sleep(ms: number): Promise<void> {
    if (this.opts._sleep) return this.opts._sleep(ms)
    return new Promise((r) => { const t = setTimeout(r, ms); (t as unknown as { unref?: () => void }).unref?.() })
  }

  
  
  
  
  
  
  
  
  
  
  async postContext(
    up: string, pm: string, tx: Taxonomy2 | null,
    reservation?: { captureId: string; capturedAt: number; recordingEndedAt?: number },
    opts?: { discardPending?: boolean },
  ): Promise<void> {
    
    
    
    
    const body: Record<string, string | number | boolean> = {}
    if (tx) {
      body.constellationContextId = tx.contextId
      if (tx.subcontextId) body.subcontextId = tx.subcontextId
      if (tx.hciId) body.constellationHciId = tx.hciId
      if (tx.situationId) body.situationId = tx.situationId
    }
    if (reservation) {
      body.captureId = normalizeCaptureId(reservation.captureId)
      body.deferred = true
      body.capturedAt = epochMs('capturedAt', reservation.capturedAt)
      
      if (reservation.recordingEndedAt !== undefined) body.recordingEndedAt = epochMs('recordingEndedAt', reservation.recordingEndedAt)
    }
    if (opts?.discardPending === true) body.discardPending = true
    const res = await this.fetchT(`/user-protocols/${encodeURIComponent(up)}/${encodeURIComponent(pm)}/context`, {
      method: 'POST', headers: await this.authHeaders(), body: JSON.stringify(body),
    })
    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      throw this.conflictOr(res.status, payload) ?? new HttpError(res.status, `POST context → ${res.status}`, payload)
    }
  }

  
  
  
  
  
  
  
  
  
  
  
  async noticeRecordingEnded(up: string, pm: string, n: { captureId: string; recordingEndedAt: number }, o: { signal?: AbortSignal } = {}): Promise<void> {
    const body = { captureId: normalizeCaptureId(n.captureId), recordingEndedAt: epochMs('recordingEndedAt', n.recordingEndedAt) }
    const headers = await this.authHeaders()
    if (o.signal?.aborted) throw new Error('noticeRecordingEnded: aborted before the request left')
    const res = await this.fetchT(`/user-protocols/${encodeURIComponent(up)}/${encodeURIComponent(pm)}/context`, {
      method: 'POST', headers, body: JSON.stringify(body),
    })
    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      throw this.conflictOr(res.status, payload) ?? new HttpError(res.status, `POST context (recording ended) → ${res.status}`, payload)
    }
  }

  
  async patchQuery(up: string, pm: string, phrase: string): Promise<void> {
    const res = await this.fetchT(`/user-protocols/${encodeURIComponent(up)}/${encodeURIComponent(pm)}/query`, {
      method: 'PATCH', headers: await this.authHeaders(), body: JSON.stringify({ phrase: phrase.slice(0, 280) }),
    })
    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      throw this.conflictOr(res.status, payload) ?? new HttpError(res.status, `PATCH query → ${res.status}`, payload)
    }
  }

  
  
  async sendKpnEmo(
    up: string, pm: string, frames: BackendFrame[],
    opts: {
      order: number; final: boolean; triggerAnalysis: boolean; step: number
      
      
      
      
      
      
      
      mechanicComplete: boolean
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      sleepBand?: boolean
      speech?: SttResult
      
      
      
      
      sttCutBy?: unknown
      sttByStep?: SpeechSlice[]
      
      
      
      
      
      
      
      
      captureId?: string
      
      
      
      
      
      
      
      mediaId?: string
      
      
      stepPid?: string
      
      
      framesJson?: string
      signal?: AbortSignal
    },
  ): Promise<SendOutcome> {
    const body = {
      userProtocolId: up, protocolMechanicId: pm,
      step: opts.step,
      kpnfile: { order: opts.order, status: opts.final ? 'Final' : 'Partial' },
      triggerAnalysis: opts.triggerAnalysis,
      mechanicComplete: opts.mechanicComplete,
      
      
      kCoef: false,
      frames,
      
      
      
      ...(opts.speech ? { speech: opts.speech } : {}),
      
      
      
      ...(opts.sleepBand !== undefined ? { sleepBand: opts.sleepBand } : {}),
      
      
      ...(opts.captureId !== undefined ? { captureId: opts.captureId } : {}),
      ...(opts.mediaId !== undefined ? { mediaId: opts.mediaId } : {}),
      ...(opts.stepPid !== undefined ? { stepPid: opts.stepPid } : {}),
      ...(opts.sttCutBy !== undefined ? { sttCutBy: opts.sttCutBy } : {}),
      ...(opts.sttByStep !== undefined ? { sttByStep: opts.sttByStep } : {}),
    }
    this.warnLandmarkCount(frames, 'protocol', opts.step)
    
    
    let bodyStr: string
    if (opts.framesJson) {
      const { frames: _frames, ...rest } = body
      bodyStr = `${JSON.stringify(rest).slice(0, -1)},"frames":${opts.framesJson}}`
    } else {
      bodyStr = JSON.stringify(body)
    }

    const maxAttempts = opts.final ? 2 : 3
    const backoff = [500, 1_000, 2_000]
    const started = Date.now()
    
    const waited = { ms: 0 }
    let retriedAuth = false
    let last = ''
    
    
    const giveUp = (why: string): SendOutcome => opts.final
      ? { ok: false, kind: 'step-lost', message: `Final of step ${opts.step} ${why}: ${last}` }
      : { ok: false, kind: 'exhausted', message: `packet ${opts.order} of step ${opts.step} ${why}: ${last}` }

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: 'capture torn down' }
      
      
      
      const remaining = 30_000 - (Date.now() - started - waited.ms)
      if (remaining <= 0) return giveUp('exceeded 30s')
      let res: Response
      try {
        res = await this.fetchT('/process-kpn-emo', {
          method: 'POST', headers: await this.authHeaders(), body: bodyStr,
        }, Math.min(remaining, this.opts.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS), opts.signal, waited)
      } catch (e) {
        
        if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: 'capture torn down' }
        last = `transport: ${String(e)}`
        if (attempt < maxAttempts - 1) await this.sleep(backoff[Math.min(attempt, backoff.length - 1)])
        continue
      }

      if (res.status >= 200 && res.status < 300) return { ok: true }
      const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null
      last = `${res.status} ${String(payload?.message ?? payload?.detail ?? '')}`.trim()

      
      
      if (res.status === 401 && !retriedAuth && this.opts.getToken) {
        retriedAuth = true
        this.invalidateToken()
        attempt--            
        continue
      }
      if (res.status === 401) return { ok: false, kind: 'terminal', status: 401, message: last }
      
      
      
      
      if (res.status === 400) {
        const raw = JSON.stringify(payload ?? {})
        
        
        if (/KPN-EMO-STEP\b(?!-)/i.test(raw)) return { ok: false, kind: 'usage', usage: 'step', status: 400, message: last }
        if (/KPN-EMO-MEDIA/i.test(raw)) return { ok: false, kind: 'usage', usage: 'media', status: 400, message: last }
      }
      
      
      
      
      const conflict = this.conflictOr(res.status, payload)
      if (conflict) {
        return { ok: false, kind: 'conflict', status: 409, message: conflict.message, conflict }
      }
      if (res.status >= 400 && res.status < 500) return { ok: false, kind: 'terminal', status: res.status, message: last }

      
      
      
      
      if (opts.final) return giveUp('failed')
      if (attempt < maxAttempts - 1) await this.sleep(backoff[Math.min(attempt, backoff.length - 1)])
    }
    return giveUp('failed')
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  async cancelSession(up: string, pm: string, captureId?: string): Promise<{ cancelled: boolean; reason: string | null; status: number | null }> {
    const query = captureId ? `?captureId=${encodeURIComponent(normalizeCaptureId(captureId))}` : ''
    const path = `/user-protocols/${encodeURIComponent(up)}/${encodeURIComponent(pm)}/cancel`
    try {
      
      
      const res = await this.fetchOnce(path + query, { method: 'POST', headers: await this.authHeaders() })
      const body = (await res.json().catch(() => null)) as
        { cancelled?: unknown; reason?: unknown } | null

      if (!res.ok) {
        
        
        
        
        const reason = typeof body?.reason === 'string' ? body.reason : `http_${res.status}`
        return { cancelled: false, reason, status: res.status }
      }

      
      
      
      return {
        cancelled: body?.cancelled === true,
        reason: typeof body?.reason === 'string' ? body.reason : null,
        status: res.status,
      }
    } catch (e) {
      return { cancelled: false, reason: e instanceof Error ? `unreachable: ${e.message}` : 'unreachable', status: null }
    }
  }

  async postBaseline(
    userId: string,
    frames: BackendFrame[],
    
    opts: { order: number; final: boolean; framesJson?: string; signal?: AbortSignal },
  ): Promise<SendOutcome & {
    received?: number
    withoutFeaturesMeta?: number
    
    
    withoutFace?: number
    
    
    
    
    packetsReceived?: number
    packetsExpected?: number
    missingOrders?: number[]
    
    baselineAttemptId?: string
  }> {
    const body = { kpnfile: { order: opts.order, status: opts.final ? 'Final' : 'Partial' }, frames }
    this.warnLandmarkCount(frames, 'baseline')
    
    
    
    
    
    const bodyStr = opts.framesJson
      ? `{"kpnfile":${JSON.stringify(body.kpnfile)},"frames":${opts.framesJson}}`
      : JSON.stringify(body)

    
    const maxAttempts = 3
    const backoff = [500, 1_000, 2_000]
    const started = Date.now()
    const waited = { ms: 0 }   
    let retriedAuth = false
    let last = ''

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: 'baseline capture torn down' }
      const remaining = 30_000 - (Date.now() - started - waited.ms)
      if (remaining <= 0) return { ok: false, kind: 'exhausted', message: `baseline packet ${opts.order} exceeded 30s: ${last}` }
      let res: Response
      try {
        res = await this.fetchT(
          `/users/${encodeURIComponent(userId)}/baseline`,
          { method: 'POST', headers: await this.authHeaders(), body: bodyStr },
          Math.min(remaining, this.opts.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS), opts.signal, waited,
        )
      } catch (e) {
        if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: 'baseline capture torn down' }
        last = `transport: ${String(e)}`
        if (attempt < maxAttempts - 1) await this.sleep(backoff[Math.min(attempt, backoff.length - 1)])
        continue
      }
      const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null
      if (res.status >= 200 && res.status < 300) {
        
        
        const missing = payload?.missingOrders
        return {
          ok: true,
          received: typeof payload?.framesReceived === 'number' ? payload.framesReceived : undefined,
          withoutFeaturesMeta: typeof payload?.framesWithoutFeaturesMeta === 'number' ? payload.framesWithoutFeaturesMeta : undefined,
          withoutFace: typeof payload?.framesWithoutFace === 'number' ? payload.framesWithoutFace : undefined,
          packetsReceived: typeof payload?.packetsReceived === 'number' ? payload.packetsReceived : undefined,
          packetsExpected: typeof payload?.packetsExpected === 'number' ? payload.packetsExpected : undefined,
          missingOrders: Array.isArray(missing) && missing.every((o) => typeof o === 'number')
            ? (missing as number[])
            : undefined,
          baselineAttemptId: typeof payload?.baselineAttemptId === 'string' && payload.baselineAttemptId !== ''
            ? payload.baselineAttemptId
            : undefined,
        }
      }
      const msg = String(payload?.message ?? '')
      last = `${res.status} ${msg}`.trim()

      if (res.status === 401 && !retriedAuth && this.opts.getToken) { retriedAuth = true; this.invalidateToken(); attempt--; continue }
      if (res.status === 404) {
        return { ok: false, kind: 'terminal', status: 404, message:
          `POST /users/${encodeURIComponent(userId)}/baseline → 404 "${msg}". That external_id is not in this ` +
          'tenant — it must be the SAME value sent as `user` in POST /user-protocols, not an internal id.' }
      }
      
      
      if (res.status >= 400 && res.status < 500) return { ok: false, kind: 'terminal', status: res.status, message: last }
      if (/baseline protocol is not available/i.test(msg)) {
        return { ok: false, kind: 'terminal', status: res.status, message: last }
      }
      if (attempt < maxAttempts - 1) await this.sleep(backoff[Math.min(attempt, backoff.length - 1)])
    }
    return { ok: false, kind: 'exhausted', message: `baseline packet ${opts.order} failed: ${last}` }
  }

  
  
  
  openRawStream(
    up: string,
    onEvent: (event: string, data: unknown) => void,
    onClose: (reason: unknown) => void,
  ): () => void {
    const ctrl = new AbortController()
    void (async () => {
      try {
        const res = await fetch(`${this.opts.baseUrl}/stream/${encodeURIComponent(up)}`, {
          headers: await this.authHeaders(false), ...credentialsInit(this.opts.credentials), signal: ctrl.signal,
        })
        if (!res.ok || !res.body) { onClose(new Error(`stream responded ${res.status}`)); return }
        await consumeSse(res.body, onEvent)
        onClose(null)   
      } catch (e) {
        if (!ctrl.signal.aborted) onClose(e)
      }
    })()
    return () => ctrl.abort()
  }

  
  
  
  
  
  
  
  
  
  async analyze(
    up: string, pm: string, timeoutMs = 280_000, correlationId?: string,
  ): Promise<{ ok: boolean; status: number; output: unknown; correlationId: string | null; retryAfterMs: number | null }> {
    const res = await this.fetchT('/analyze', {
      method: 'POST',
      headers: { ...(await this.authHeaders()), ...this.correlationHeaders(correlationId) },
      body: JSON.stringify({ userProtocolId: up, protocolMechanicId: pm }),
    }, timeoutMs)
    return {
      ok: res.ok, status: res.status, output: await res.json().catch(() => null),
      
      
      
      correlationId: res.headers.get('X-Correlation-Id'),
      
      retryAfterMs: parseRetryAfter(res.headers.get('retry-after')),
    }
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  async analyzeStream(
    up: string, pm: string,
    onEvent: (event: string, data: unknown) => void,
    o: { timeoutMs?: number; signal?: AbortSignal; correlationId?: string } = {},
  ): Promise<{ ok: boolean; status: number; correlationId: string | null }> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 280_000)
    const onExt = () => ctrl.abort()
    if (o.signal) { if (o.signal.aborted) ctrl.abort(); else o.signal.addEventListener('abort', onExt, { once: true }) }
    try {
      const res = await fetch(`${this.opts.baseUrl}/analyze/stream`, {
        method: 'POST',
        headers: { ...(await this.authHeaders()), ...this.correlationHeaders(o.correlationId) },
        ...credentialsInit(this.opts.credentials),
        signal: ctrl.signal,
        body: JSON.stringify({ userProtocolId: up, protocolMechanicId: pm }),
      })
      const d = res.headers.get('date')
      if (d) { const parsed = new Date(d); if (!Number.isNaN(parsed.getTime())) this._lastServerDate = parsed }
      
      
      const returned = res.headers.get('X-Correlation-Id')
      if (!res.ok || !res.body) return { ok: false, status: res.status, correlationId: returned }
      await consumeSse(res.body, onEvent)
      return { ok: true, status: res.status, correlationId: returned }
    } catch (e) {
      void e
      return { ok: false, status: 0, correlationId: null }
    } finally {
      clearTimeout(timer)
      if (o.signal) o.signal.removeEventListener('abort', onExt)
    }
  }
}
