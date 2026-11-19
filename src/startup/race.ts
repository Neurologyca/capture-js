/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



const MAX_TIMEOUT_MS = 2_147_483_647


export function raceDeadline<T>(p: Promise<T>, ms: number | null, onTimeout: () => Error): Promise<T> {
  if (ms === null) return p
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(onTimeout()), Math.min(ms, MAX_TIMEOUT_MS))
    p.then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e: unknown) => { clearTimeout(timer); reject(e) },
    )
  })
}


export function raceAbort<T>(p: Promise<T>, signal: AbortSignal | undefined, onAbort: () => Error): Promise<T> {
  if (!signal) return p
  
  if (signal.aborted) { p.catch(() => {}); return Promise.reject(onAbort()) }
  return new Promise<T>((resolve, reject) => {
    const off = () => signal.removeEventListener('abort', listener)
    const listener = () => { off(); reject(onAbort()) }
    signal.addEventListener('abort', listener, { once: true })
    p.then(
      (v) => { off(); resolve(v) },
      (e: unknown) => { off(); reject(e) },
    )
  })
}
