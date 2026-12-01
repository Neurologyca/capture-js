/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
 
export type VisibilityDocument = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

 
export interface VisibilityWatch {
   
  hiddenMs(): number | null
   
  stop(): void
}

 
export function watchVisibility(
  doc: VisibilityDocument | null,
  now: () => number,
  onChange: (hidden: boolean) => void,
): VisibilityWatch {
  if (doc == null) return { hiddenMs: () => null, stop: () => {} }
  let total = 0
  let hiddenSince: number | null = null
  let stopped = false
  const tell = (hidden: boolean) => { try { onChange(hidden) } catch {   } }
  const onVisibility = () => {
    if (stopped) return
    const hidden = doc.visibilityState === 'hidden'
    if (hidden === (hiddenSince !== null)) return
    if (hidden) hiddenSince = now()
    else { total += Math.max(0, now() - (hiddenSince as number)); hiddenSince = null }
    tell(hidden)
  }
  doc.addEventListener('visibilitychange', onVisibility)
  if (doc.visibilityState === 'hidden') { hiddenSince = now(); tell(true) }
  return {
    hiddenMs: () => total + (hiddenSince !== null ? Math.max(0, now() - hiddenSince) : 0),
    stop: () => {
      if (stopped) return
      stopped = true
      if (hiddenSince !== null) { total += Math.max(0, now() - hiddenSince); hiddenSince = null }
      doc.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
