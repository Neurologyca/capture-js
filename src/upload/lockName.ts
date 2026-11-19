/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


export const UPLOAD_LOCK_PREFIX = 'neuro-upload:'

export function uploadLockName(captureId: string): string {
  return `${UPLOAD_LOCK_PREFIX}${captureId}`
}





export async function uploadsInFlight(locks: LockManager | null | undefined): Promise<Set<string>> {
  const out = new Set<string>()
  if (!locks || typeof locks.query !== 'function') return out
  try {
    const snap = await locks.query()
    for (const l of [...(snap.held ?? []), ...(snap.pending ?? [])]) {
      if (typeof l.name === 'string' && l.name.startsWith(UPLOAD_LOCK_PREFIX)) out.add(l.name.slice(UPLOAD_LOCK_PREFIX.length))
    }
  } catch {   }
  return out
}

export function browserLocks(): LockManager | null {
  return (typeof navigator !== 'undefined' && (navigator as Navigator & { locks?: LockManager }).locks) || null
}
