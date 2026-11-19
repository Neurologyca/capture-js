/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { EngineAdminError } from './errors'
import { pathId } from './httpCommon'
import { readAnalysisInProgress } from './analysisInProgress'









export interface Http {
  request(method: string, path: string, body?: unknown, opts?: { headers?: Record<string, string> }): Promise<unknown>
}






export interface AnalysisRef {
  userProtocolId: string
  protocolMechanicId: string
}

export interface GetResultsResult {
  
  
  
  rawResults: unknown
  aggResults: unknown
  /** What each step asked and what was said in it, keyed by step order like `aggResults`. `{}` when the
   * Engine answered with nothing to say; `null` when the Engine sent no such block at all. */
  speech: SpeechByStep | null
}

/** One step of the speech block. A field is present only when it has text. */
export interface StepSpeech {
  /** The question shown in that step, in the language of the person's narrative. */
  questionText?: string
  /** What was said during that step. */
  transcript?: string
}

/** Step order (as a string, e.g. `"1"`) → that step's speech. */
export type SpeechByStep = Record<string, StepSpeech>

/** One mechanic of an enrolment, as `getProtocolResults` returns it. */
export interface MechanicResults extends GetResultsResult {
  protocolMechanicId: string
  order: number | null
}

export interface GetProtocolResultsResult {
  mechanics: MechanicResults[]
}





function readSpeech(raw: unknown): SpeechByStep | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: SpeechByStep = {}
  for (const [step, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    const entry: StepSpeech = {}
    if (typeof v.questionText === 'string' && v.questionText !== '') entry.questionText = v.questionText
    if (typeof v.transcript === 'string' && v.transcript !== '') entry.transcript = v.transcript
    if (entry.questionText !== undefined || entry.transcript !== undefined) out[step] = entry
  }
  return out
}

function readResults(data: Record<string, unknown> | null): GetResultsResult {
  return {
    rawResults: data?.rawResults ?? null,
    aggResults: data?.aggResults ?? null,
    speech: readSpeech(data?.speech),
  }
}


export async function getResults(
  http: Http,
  ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>,
): Promise<GetResultsResult> {
  const data = (await http.request(
    'GET',
    `/results/${pathId(ref.userProtocolId, 'getResults', 'userProtocolId')}/${pathId(ref.protocolMechanicId, 'getResults', 'protocolMechanicId')}`,
  )) as Record<string, unknown> | null

  return readResults(data)
}





export async function getProtocolResults(
  http: Http,
  ref: Pick<AnalysisRef, 'userProtocolId'>,
): Promise<GetProtocolResultsResult> {
  const data = (await http.request('GET', `/results/${pathId(ref.userProtocolId, 'getProtocolResults', 'userProtocolId')}`)) as
    | Record<string, unknown>
    | null
  const list = Array.isArray(data?.mechanics) ? (data.mechanics as unknown[]) : []
  return {
    mechanics: list
      .filter((m): m is Record<string, unknown> => m !== null && typeof m === 'object')
      .map((m) => ({
        protocolMechanicId: String(m.protocolMechanicId ?? ''),
        order: typeof m.order === 'number' ? m.order : null,
        ...readResults(m),
      })),
  }
}






export async function listSessions(
  http: Http,
  ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>,
): Promise<unknown[]> {
  const data = (await http.request(
    'GET',
    `/user-protocols/${pathId(ref.userProtocolId, 'listSessions', 'userProtocolId')}/${pathId(ref.protocolMechanicId, 'listSessions', 'protocolMechanicId')}/sessions`,
  )) as { sessions?: unknown[] } | null

  return data?.sessions ?? []
}

export interface AnalyzeOptions {
  onWarning?: (message: string) => void
  
  
  /**
   * `/analyze` PERSISTS and answers with the stored analysis on every call, UNLESS this is `true`, in
   * which case the interpretation service actually re-runs the synthesis — and BILLS again. Leave this `false` to
   * safely re-fetch whatever is already there; only set it when you deliberately want (and are
   * willing to pay for) a fresh reading.
   */
  reAnalyze?: boolean
  
  
  
  
  /**
   * The audience this reading is written for, sent as `audience` in the request body. The Engine
   * takes it per request and falls back to the person's own `app_user.audience` when absent.
   *
   * ⚠️ The Engine treats a blank or whitespace-only value as ABSENT and silently uses the person's
   * default, so this refuses one here rather than letting a caller believe they chose an audience
   * they did not get.
   */
  audience?: string
  
  
  /**
   * Sent as `X-Correlation-Id` on this call. Typically the one read off a browser SessionReport.
   *
   * ⚠️ When absent, NO header is sent and the Engine mints its own. That is deliberate: an id
   * minted here would join no hop above this package, which is the only thing the field is for.
   *
   * The Engine does not reject an invalid id: it replaces it in silence, and the response still
   * answers 200. This option cannot prevent that, only make it detectable one hop further up
   * (`createEngineProxy` exposes the header on the response side).
   */
  correlationId?: string
}

export interface AnalyzeResult {
  
  
  
  interpretation: string | null
  metadata: unknown
  /**
   * The interpretation's structured data (`structured_data`), whole and unjudged; `null` when the response carries
   * none. An index the interpretation service computes for some domains lives inside it: read it with
   * `readScoreIndex(result.structured)`.
   */
  structured: unknown
  raw: unknown
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  reAnalyzed: boolean
  
  
  
  
  
  
  
  
  
  
  
  
  
  keptPrevious: boolean
  
  
  
  
  
  
  
  /**
   * What the Engine SAYS about where this analysis came from, read off the ROOT of the response:
   * `true` on a cache hit and on a kept-previous analysis (`re_analyze_kept_previous: true`), `false`
   * on a freshly generated one.
   *
   * ⚠️ `null` means the key did not come — absent is not zero. None of the ways that happens means
   * "freshly generated": an older Engine that does not send the flag, or `/analyze/lite` and
   * `/analyze/stream`, which never carry it.
   */
  fromCache: boolean | null
  
  
  
  audienceRequested: string | null
  
  
  
  
  
  
  
  
  
  
  
  
  
  /**
   * The two fields that COULD tell which audience the Engine actually used — handed over raw,
   * deliberately unjudged. This SDK does not compare them to `audienceRequested` by equality and does
   * not throw when they disagree or are absent; `AnalyzeOptions.onWarning` carries the one warning
   * that reasons about them.
   *
   * ⚠️ **`audience_applied` names TWO DIFFERENT fields in TWO DIFFERENT places of the same response.**
   *  - `metadata.audience_applied` is the interpretation service's own field, and stays `null`.
   *  - `audience_applied` at the ROOT of the response, next to `from_cache`, is the Engine's own
   *    field: the effective audience — the override that was sent, or the person's own if none was.
   * `audienceApplied` reads the ROOT field first and `metadata.audience_applied` as a fallback (both
   * shapes exist).
   *
   * ⚠️ **This is NOT proof the audience was actually applied.** When an override is sent, the Engine's
   * `audience_applied` is an echo of what was asked for, not confirmation the profile was used. It
   * only becomes informative on the OTHER path (no override sent, the person's own audience used),
   * and the two cases cannot be told apart from here.
   *
   * There is no reliable echo beyond that: `profileName` (`interpretation_profile_name`) does reveal a
   * silent fallback, but it is a per-tenant profile name, not an audience label.
   */
  audienceEvidence: { profileName: string | null; audienceApplied: string | null }
  /**
   * `true` when the Engine is still analysing this session (its `202 ANALYSIS_IN_PROGRESS`): `interpretation` is
   * `null` because it is not ready yet, not because there is none. Ask again after `retryAfterMs`.
   */
  inProgress: boolean
  /** With `inProgress`, the wait the Engine asks for before asking again, in ms; `null` when it does not say. */
  retryAfterMs: number | null
}






















const audienceWarned = new WeakSet<object>()



export async function analyze(
  http: Http,
  ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>,
  opts: AnalyzeOptions = {},
): Promise<AnalyzeResult> {
  if (opts.audience !== undefined && opts.audience.trim() === '') {
    throw new EngineAdminError(
      'E_AUDIENCE_INVALID',
      'audience was blank: the Engine treats a blank audience as absent and silently uses the ' +
        "person's default, so asking for one and getting another would go unnoticed. Pass a real " +
        'label or omit the option.',
    )
  }

  const body: Record<string, unknown> = {
    userProtocolId: ref.userProtocolId,
    protocolMechanicId: ref.protocolMechanicId,
  }
  
  
  
  
  
  
  
  if (opts.reAnalyze) {
    body.reAnalyze = true
    body.re_analyze = true
  }
  if (opts.audience !== undefined) body.audience = opts.audience

  const data = await http.request(
    'POST',
    '/analyze',
    body,
    opts.correlationId !== undefined ? { headers: { 'X-Correlation-Id': opts.correlationId } } : undefined,
  )
  
  
  const busy = readAnalysisInProgress(data)
  if (busy) {
    return {
      interpretation: null, metadata: null, structured: null, raw: data, reAnalyzed: false, keptPrevious: false,
      fromCache: null, audienceRequested: opts.audience !== undefined ? opts.audience : null,
      audienceEvidence: { profileName: null, audienceApplied: null }, inProgress: true, retryAfterMs: busy.retryAfterMs,
    }
  }
  const root = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  
  
  
  const payload = (root.payload && typeof root.payload === 'object' ? root.payload : root) as Record<string, unknown>
  const interpretation = typeof payload.interpretation === 'string' ? payload.interpretation : null
  const metadata = payload.metadata
  const structured = payload.structured_data ?? null
  const m = (metadata && typeof metadata === 'object' ? metadata : null) as Record<string, unknown> | null

  
  
  
  
  
  
  
  const audienceApplied =
    typeof root.audience_applied === 'string'
      ? root.audience_applied
      : m && typeof m.audience_applied === 'string' ? m.audience_applied : null

  const { failed, warnings, audienceWarning } = inspectAnalysisMetadata(metadata, opts.audience, audienceApplied)
  for (const w of warnings) opts.onWarning?.(w)
  
  
  
  
  
  if (audienceWarning !== null) {
    if (audienceWarning.kind === 'absent') {
      if (!audienceWarned.has(http)) {
        audienceWarned.add(http)
        opts.onWarning?.(audienceWarning.message)
      }
    } else {
      opts.onWarning?.(audienceWarning.message)
    }
  }
  if (failed !== null) {
    throw new EngineAdminError('E_ENGINE_HTTP', failed, { cause: data })
  }

  const keptPrevious = root.re_analyze_kept_previous === true
  const fromCache = typeof root.from_cache === 'boolean' ? root.from_cache : null
  
  
  
  const reAnalyzed = fromCache === null ? opts.reAnalyze === true && !keptPrevious : fromCache === false

  const audienceRequested = opts.audience !== undefined ? opts.audience : null
  
  
  
  const audienceEvidence = {
    profileName: m && typeof m.interpretation_profile_name === 'string' ? m.interpretation_profile_name : null,
    audienceApplied,
  }

  return {
    interpretation, metadata, structured, raw: data, reAnalyzed, keptPrevious, fromCache, audienceRequested, audienceEvidence,
    inProgress: false, retryAfterMs: null,
  }
}





















































function inspectAnalysisMetadata(
  metadata: unknown,
  requestedAudience?: string,
  audienceApplied?: string | null,
): {
  failed: string | null
  warnings: string[]
  
  
  
  
  
  
  audienceWarning: { kind: 'absent' | 'mismatch'; message: string } | null
} {
  const warnings: string[] = []
  let failed: string | null = null
  let audienceWarning: { kind: 'absent' | 'mismatch'; message: string } | null = null
  const m = (metadata && typeof metadata === 'object' ? metadata : null) as Record<string, unknown> | null
  if (!m) return { failed, warnings, audienceWarning }

  
  
  
  if (m.kpi_source === 'frames_discarded') {
    warnings.push('the interpretation service discarded every frame we sent (kpi_source=frames_discarded)')
  } else if (m.kpi_source === 'aggregate_only') {
    warnings.push('the analysis used aggregates only — no frames reached the interpretation service')
  }

  const target = m.target_source
  if (target === 'auto_matched' || target === 'auto_generated') {
    warnings.push(
      `the target was resolved as ${String(target)}, not from the declared taxonomy (expected "explicit"). ` +
        'Check that POST /context ran before the first frame.',
    )
  }

  
  
  if ('contract_version' in m && m.contract_version !== 2) {
    warnings.push(`contract_version=${String(m.contract_version)} (expected 2)`)
  }

  const coverage = m.hci_coverage as { missing?: unknown } | undefined
  if (coverage && Array.isArray(coverage.missing) && coverage.missing.length > 0) {
    warnings.push(`the interpretation service was missing ${coverage.missing.length} HCI(s): ${coverage.missing.join(', ')}`)
  }

  
  
  
  
  
  
  if (m.status === 'failed') {
    failed =
      'the analysis came back with status="failed": the synthesis node did not run, so the ' +
      'interpretation is a placeholder and must not be handed back as a result. The payload\'s own ' +
      'root `warnings` field carries the reason.'
  } else if (m.status === 'degraded') {
    warnings.push(
      'the analysis is degraded: an enrichment node failed and the narrative was built on partial ' +
        'inputs. The payload\'s own root `warnings` field carries which one.',
    )
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  if (requestedAudience != null) {
    const rawApplied = audienceApplied ?? null
    if (rawApplied == null) {
      audienceWarning = {
        kind: 'absent',
        message:
          `audience "${requestedAudience}" was requested, but audience_applied came back null: there is ` +
          'no reliable evidence of which audience the Engine actually used. (audience_applied names ' +
          "TWO different fields sharing one name: metadata's copy, the interpretation service's own, which stays " +
          'null, and the root-level one, ' +
          'the Engine\'s own; both are checked here, via AnalyzeResult.audienceEvidence, and both were ' +
          'absent this time.) See AnalyzeResult.audienceEvidence for the raw fields, including ' +
          'interpretation_profile_name, which CAN reveal a silent fallback but is a per-tenant profile ' +
          'name, not an audience label.',
      }
    } else if (rawApplied !== requestedAudience) {
      audienceWarning = {
        kind: 'mismatch',
        message:
          `audience "${requestedAudience}" was requested and audience_applied came back ` +
          `${JSON.stringify(rawApplied)} — they differ, but this field is ` +
          "an ECHO of what was requested when an override is sent, not " +
          'confirmation the profile was applied, so this discrepancy is reported, not judged. See ' +
          'AnalyzeResult.audienceEvidence for the raw fields.',
      }
    }
  }

  return { failed, warnings, audienceWarning }
}

export interface AudienceReading {
  audience: string
  interpretation: string | null
  metadata: unknown
  
  
  fromCache: boolean | null
  /** `true` when that reading is still being generated by the Engine — see `AnalyzeResult.inProgress`. */
  inProgress: boolean
  /** With `inProgress`, the wait the Engine asks for, in ms; `null` when it does not say. */
  retryAfterMs: number | null
}

export interface AnalyzeForAudiencesOptions {
  
  
  
  
  
  
  
  
  onWarning?: (message: string) => void
  
  
  
  
  
  
  
  correlationId?: string
}












/**
 * Two readings of the SAME session, for two different audiences. `audience` travels as a
 * per-request argument on POST /analyze, so this never touches the PERSON: no PATCH, no shared state
 * left behind, and two readings of one session for two audiences cannot overwrite each other.
 *
 * Runs the audiences IN SERIES, one at a time — a simple, predictable order for delivering
 * `onWarning` per audience (each request is self-contained).
 *
 * Does NOT set `re_analyze: true`: the Engine keys its stored analysis by (session, audience), so
 * asking for the same audience twice is a legitimate, CHEAP cache hit instead of a fresh (and
 * billed) run every time. `AudienceReading.fromCache` carries whatever `analyze()` read off that
 * reading's own response — `null` when the Engine did not say (see `AnalyzeResult.fromCache`), not
 * "definitely not from cache".
 *
 * ⚠️ THROWS `E_AUDIENCE_KEPT_PREVIOUS` the moment any reading comes back with `keptPrevious: true`,
 * instead of pushing it into the array under that audience's label. The Engine can decide, silently,
 * to discard the fresh analysis it just ran and serve back whatever was stored before — which, since
 * the stored analysis is kept per audience, cannot belong to a different audience, but can be an
 * OLDER reading of this SAME audience, possibly stale. A caller about to save each reading under its
 * own audience key needs N DISTINCT, fresh readings, so this refuses one that is not.
 * Throwing means a caller never has to check `keptPrevious` on every element themselves — the
 * readings obtained before the failing one are attached to the error's `cause` (`readingsSoFar`),
 * but are not returned as if the run had succeeded.
 */
export async function analyzeForAudiences(
  http: Http,
  ref: AnalysisRef,
  audiences: readonly [string, ...string[]],
  opts: AnalyzeForAudiencesOptions = {},
): Promise<AudienceReading[]> {
  const out: AudienceReading[] = []

  for (const audience of audiences) {
    const result = await analyze(http, ref, { audience, onWarning: opts.onWarning, correlationId: opts.correlationId })
    if (result.keptPrevious) {
      
      
      
      
      throw new EngineAdminError(
        'E_AUDIENCE_KEPT_PREVIOUS',
        `the Engine served a previously-stored analysis for audience "${audience}" instead of the ` +
          'one it just ran (re_analyze_kept_previous: true). The Engine does this when re_analyze was ' +
          "true or the stored analysis was 'degraded'/'failed' and triggered its lazy retry — either " +
          'the interpretation service failed, or the fresh analysis ranked worse than the stored one. The stored ' +
          'analysis is kept per audience, so it cannot belong to a different audience — but it can ' +
          'be an OLDER reading for this one, which is not what was asked for.',
        { cause: { audience, raw: result.raw, readingsSoFar: out } },
      )
    }
    out.push({
      audience, interpretation: result.interpretation, metadata: result.metadata, fromCache: result.fromCache,
      inProgress: result.inProgress, retryAfterMs: result.retryAfterMs,
    })
  }

  return out
}
