/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





export function guardUnload(isUnsafe: () => boolean = () => true): () => void {
  if (typeof window === 'undefined') return () => {}
  const onBeforeUnload = (ev: BeforeUnloadEvent | Event) => {
    if (!isUnsafe()) return
    ev.preventDefault()
    ;(ev as BeforeUnloadEvent).returnValue = ''
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  return () => window.removeEventListener('beforeunload', onBeforeUnload)
}
