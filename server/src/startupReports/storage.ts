/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



export interface StartupReportRecord {
  /** Epoch milliseconds the receiver accepted the report. */
  receivedAt: number
  /** Present (and `true`) when the report's `schema` is newer than the receiver knows and only its envelope was checked. */
  unvalidated?: true
  report: Record<string, unknown>
}

export interface StartupReportStorage {
  /** Keeps one record. */
  append(record: StartupReportRecord): Promise<void>
  /** Every record with `since <= receivedAt <= until` (both optional), oldest first. */
  read(range: { since?: number; until?: number }): Promise<StartupReportRecord[]>
  /** Drops what is older than `retentionMs`, then the oldest until the total is within `maxBytes`. Returns how many stored items it removed (the disk adapter counts files). */
  sweep(now: number, limits: { retentionMs: number; maxBytes: number }): Promise<number>
  /** The bytes stored now, counted as `maxBytes` counts them. The receiver counts each record it adds as its JSON line in UTF-8 plus one byte, and reads this to start and after each sweep. */
  bytes(): Promise<number>
}
