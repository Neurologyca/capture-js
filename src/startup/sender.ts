/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { shouldSendReport } from './report'
import type { StartupSeams } from './run'
import type { StartupReport } from './types'

export interface StartupReportSender {
  send(report: StartupReport): void
}




export function createStartupReportSender(opts: { url: string; on: 'all' | 'failures'; seams?: StartupSeams }): StartupReportSender {
  const { url, on, seams } = opts
  return {
    send(report) {
      if (!url || !shouldSendReport(report, on)) return
      const body = JSON.stringify(report)
      let sent = false
      try {
        const beacon = seams?.sendBeacon ?? (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
          ? (u: string, b: string) => navigator.sendBeacon(u, b) : undefined)
        sent = beacon ? beacon(url, body) === true : false
      } catch { sent = false }
      if (sent) return
      try {
        const f = seams?.fetch ?? (typeof fetch === 'function' ? fetch : undefined)
        if (!f) return
        void Promise.resolve(f(url, {
          method: 'POST', body, keepalive: true, mode: 'no-cors', credentials: 'include',
          headers: { 'content-type': 'text/plain;charset=UTF-8' },
        })).catch(() => {})
      } catch {   }
    },
  }
}
