/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */













/** The key an index is published under in the structured data. `wellness_index` today; others may follow. */
export type ScoreIndexKey = 'wellness_index' | (string & {})

/** `ok`: every indicator of the index was available. `degraded`: some were missing and the value was computed
 *  from the rest, a less reliable reading (`label` already says so). `not_shown`: too few; `value` and `band` are null. */
export type ScoreIndexStatus = 'ok' | 'degraded' | 'not_shown'

export interface ScoreIndex {
  /** Integer 0-100, used as it comes (already rounded). `null` only when `status` is `not_shown`. */
  value: number | null
  /** The reading range `value` falls in (`low` / `medium` / `high` for `wellness_index`). A label, not a text to
   *  show: each index defines its own. `null` only when `status` is `not_shown`. */
  band: string | null
  /** The indicators that had a value in this reading. */
  indicatorsUsed: string[]
  /** The indicators of the index that had none. */
  degradedSignals: string[]
  status: ScoreIndexStatus
  /** The whole sentence to show next to the index, written by the interpretation service in the narrative's
   *  language (already marking a less reliable reading when `degraded`). Show it as it comes: do not compose,
   *  translate or extend it. `null` when `status` is `not_shown`, when the interpretation predates it, and when it is
   *  not a string (it never makes the index unreadable). */
  label: string | null
}

export interface ReadScoreIndexOptions {
  /** Called once when the key is present but its content does not have the index's shape. */
  onWarning?: (w: { code: 'score-index.malformed'; message: string }) => void
}

const STATUSES: readonly string[] = ['ok', 'degraded', 'not_shown']

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string')
}

/**
 * Reads one index from an interpretation's structured data. `null` when there is none — the domain declares no
 * such index, the analysis predates it, or `structured` itself is absent — and also when the key is present but
 * malformed, which `opts.onWarning` reports (`score-index.malformed`). Never throws.
 */
export function readScoreIndex(
  structured: unknown,
  key: ScoreIndexKey = 'wellness_index',
  opts: ReadScoreIndexOptions = {},
): ScoreIndex | null {
  if (!structured || typeof structured !== 'object' || Array.isArray(structured)) return null
  if (!Object.prototype.hasOwnProperty.call(structured, key)) return null
  const raw = (structured as Record<string, unknown>)[key]
  const problem = shapeProblem(raw)
  if (problem !== null) {
    opts.onWarning?.({ code: 'score-index.malformed', message: `structured data \`${key}\` ignored: ${problem}` })
    return null
  }
  const r = raw as Record<string, unknown>
  return {
    value: r.value as number | null,
    band: r.band as string | null,
    indicatorsUsed: [...(r.indicators_used as string[])],
    degradedSignals: [...(r.degraded_signals as string[])],
    status: r.status as ScoreIndexStatus,
    label: r.status !== 'not_shown' && typeof r.label === 'string' ? r.label : null,
  }
}

function shapeProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'not an object'
  const r = raw as Record<string, unknown>
  if (typeof r.status !== 'string' || !STATUSES.includes(r.status)) return `unknown status ${JSON.stringify(r.status)}`
  if (r.value !== null && !(typeof r.value === 'number' && Number.isInteger(r.value) && r.value >= 0 && r.value <= 100)) {
    return 'value is not an integer 0-100 or null'
  }
  if (r.band !== null && typeof r.band !== 'string') return 'band is not a string or null'
  if (!isStringArray(r.indicators_used)) return 'indicators_used is not a list of strings'
  if (!isStringArray(r.degraded_signals)) return 'degraded_signals is not a list of strings'
  const hidden = r.status === 'not_shown'
  if (hidden !== (r.value === null) || hidden !== (r.band === null)) {
    return `status ${r.status} with value ${JSON.stringify(r.value)} and band ${JSON.stringify(r.band)}`
  }
  return null
}
