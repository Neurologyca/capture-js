/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UnknownOptionError } from '../engine2/errors'
import { resolveStartupLocale } from './messages'
import {
  STARTUP_MESSAGE_KEYS,
  type ResolvedStartup, type StartupOptions, type StartupReportOptions, type StartupTimeoutGroup,
} from './types'

export const DEFAULT_STARTUP_TIMEOUTS = {
  vision: { stallMs: 20_000, totalMs: 120_000 },
  speech: { stallMs: 20_000, totalMs: 600_000 },
  gateMs: 5_000,
} as const

export const MAX_STARTUP_CONTEXT_KEYS = 8
export const MAX_STARTUP_CONTEXT_VALUE = 128


const STARTUP_KEYS: Record<keyof StartupOptions, true> = { timeouts: true, locale: true, messages: true, report: true, includeUserAgent: true }
const TIMEOUTS_KEYS: Record<keyof NonNullable<StartupOptions['timeouts']>, true> = { vision: true, speech: true, gateMs: true }
const TIMEOUT_GROUP_KEYS: Record<keyof StartupTimeoutGroup, true> = { stallMs: true, totalMs: true }
const REPORT_KEYS: Record<keyof StartupReportOptions, true> = { url: true, on: true, context: true }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function assertKeys(obj: Record<string, unknown>, allowed: Record<string, true>, path: string, factory: string): void {
  for (const key of Object.keys(obj)) {
    if (!Object.prototype.hasOwnProperty.call(allowed, key)) {
      throw new UnknownOptionError(`${factory}: unknown option ${path}.${key} (expected one of: ${Object.keys(allowed).join(', ')})`)
    }
  }
}

function assertObject(v: unknown, path: string, factory: string): asserts v is Record<string, unknown> {
  if (!isObject(v)) throw new UnknownOptionError(`${factory}: ${path} must be an object (got ${v === null ? 'null' : Array.isArray(v) ? 'an array' : typeof v})`)
}


function assertCap(v: unknown, path: string, factory: string): void {
  if (v === undefined || v === null) return
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
    throw new UnknownOptionError(`${factory}: ${path} must be null or a finite number above 0 (got ${String(v)})`)
  }
}

function assertReport(report: unknown, factory: string): void {
  assertObject(report, 'startup.report', factory)
  assertKeys(report, REPORT_KEYS, 'startup.report', factory)
  const { url, on, context } = report
  let okUrl = false
  if (typeof url === 'string' && url !== '') {
    try { okUrl = /^https?:$/.test(new URL(url, 'https://x.invalid').protocol) } catch { okUrl = false }
  }
  if (!okUrl) throw new UnknownOptionError(`${factory}: startup.report.url must be a non-empty http(s) URL, absolute or relative (got ${JSON.stringify(url)})`)
  if (on !== undefined && on !== 'all' && on !== 'failures') {
    throw new UnknownOptionError(`${factory}: startup.report.on must be 'all' or 'failures' (got ${JSON.stringify(on)})`)
  }
  if (context === undefined) return
  assertObject(context, 'startup.report.context', factory)
  const keys = Object.keys(context)
  if (keys.length > MAX_STARTUP_CONTEXT_KEYS) {
    throw new UnknownOptionError(`${factory}: startup.report.context takes at most ${MAX_STARTUP_CONTEXT_KEYS} keys (got ${keys.length})`)
  }
  for (const k of keys) {
    const val = context[k]
    if (typeof val !== 'string') throw new UnknownOptionError(`${factory}: startup.report.context.${k} must be a string (got ${typeof val})`)
    if (val.length > MAX_STARTUP_CONTEXT_VALUE) {
      throw new UnknownOptionError(`${factory}: startup.report.context.${k} is longer than ${MAX_STARTUP_CONTEXT_VALUE} characters`)
    }
  }
}

export function assertStartupOptions(startup: unknown, factory: string): void {
  if (startup === undefined) return
  assertObject(startup, 'startup', factory)
  assertKeys(startup, STARTUP_KEYS, 'startup', factory)
  const { timeouts, locale, messages, report, includeUserAgent } = startup
  if (timeouts !== undefined) {
    assertObject(timeouts, 'startup.timeouts', factory)
    assertKeys(timeouts, TIMEOUTS_KEYS, 'startup.timeouts', factory)
    for (const level of ['vision', 'speech'] as const) {
      const group = timeouts[level]
      if (group === undefined) continue
      assertObject(group, `startup.timeouts.${level}`, factory)
      assertKeys(group, TIMEOUT_GROUP_KEYS, `startup.timeouts.${level}`, factory)
      assertCap(group.stallMs, `startup.timeouts.${level}.stallMs`, factory)
      assertCap(group.totalMs, `startup.timeouts.${level}.totalMs`, factory)
    }
    assertCap(timeouts.gateMs, 'startup.timeouts.gateMs', factory)
  }
  if (locale !== undefined && locale !== 'es' && locale !== 'en') {
    throw new UnknownOptionError(`${factory}: startup.locale must be 'es' or 'en' (got ${JSON.stringify(locale)})`)
  }
  if (messages !== undefined) {
    assertObject(messages, 'startup.messages', factory)
    for (const key of Object.keys(messages)) {
      if (!(STARTUP_MESSAGE_KEYS as readonly string[]).includes(key)) {
        throw new UnknownOptionError(`${factory}: unknown message key startup.messages.${key} (expected one of: ${STARTUP_MESSAGE_KEYS.join(', ')})`)
      }
      if (typeof messages[key] !== 'string') {
        throw new UnknownOptionError(`${factory}: startup.messages.${key} must be a string (got ${typeof messages[key]})`)
      }
    }
  }
  if (report !== undefined) assertReport(report, factory)
  if (includeUserAgent !== undefined && typeof includeUserAgent !== 'boolean') {
    throw new UnknownOptionError(`${factory}: startup.includeUserAgent must be a boolean (got ${typeof includeUserAgent})`)
  }
}


const pick = (v: number | null | undefined, def: number): number | null => (v === undefined ? def : v)

export function resolveStartup(
  startup: StartupOptions | undefined,
  ctx: { transcribeLanguage: string | null | undefined; navigatorLanguage: string | null | undefined },
): ResolvedStartup {
  const d = DEFAULT_STARTUP_TIMEOUTS
  const t = startup?.timeouts
  const rep = startup?.report
  return {
    timeouts: {
      vision: { stallMs: pick(t?.vision?.stallMs, d.vision.stallMs), totalMs: pick(t?.vision?.totalMs, d.vision.totalMs) },
      speech: { stallMs: pick(t?.speech?.stallMs, d.speech.stallMs), totalMs: pick(t?.speech?.totalMs, d.speech.totalMs) },
      gateMs: pick(t?.gateMs, d.gateMs),
    },
    locale: resolveStartupLocale(startup?.locale, ctx.transcribeLanguage, ctx.navigatorLanguage),
    messages: { ...(startup?.messages ?? {}) },
    report: rep ? { url: rep.url, on: rep.on ?? 'all', context: rep.context ? { ...rep.context } : null } : null,
    includeUserAgent: startup?.includeUserAgent ?? true,
  }
}
