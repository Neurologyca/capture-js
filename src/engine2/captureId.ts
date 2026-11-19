/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UnknownOptionError } from './errors'














export function mintCaptureId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c && typeof c.randomUUID === 'function') {
    try { return c.randomUUID().toLowerCase() } catch {   }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  }).toLowerCase()
}



export function normalizeCaptureId(id: string): string { return id.toLowerCase() }


export function sameCaptureId(a: string | null | undefined, b: string | null | undefined): boolean {
  return a != null && b != null && a.toLowerCase() === b.toLowerCase()
}


export const CAPTURE_ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i




export function assertCaptureIdOption(id: unknown, where: string): void {
  if (id !== undefined && (typeof id !== 'string' || !CAPTURE_ID_SHAPE.test(id))) {
    throw new UnknownOptionError(`${where}: captureId must be a uuid (8-4-4-4-12 hex); got ${JSON.stringify(id)}.`)
  }
}
