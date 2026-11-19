/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






type Sentinel = { release(): Promise<void> }
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> }

export async function keepScreenOn(): Promise<{ supported: boolean; release(): void }> {
  const api = (typeof navigator !== 'undefined' ? (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock : undefined) ?? null
  if (!api || typeof document === 'undefined') return { supported: false, release: () => {} }
  let sentinel: Sentinel | null = null
  let released = false
  const take = async () => {
    let s: Sentinel
    try { s = await api.request('screen') } catch { return }
    
    
    if (released) { void s.release().catch(() => {}); return }
    if (sentinel && sentinel !== s) void sentinel.release().catch(() => {})
    sentinel = s
  }
  const again = () => { if (!released && document.visibilityState === 'visible') void take() }
  await take()
  document.addEventListener('visibilitychange', again)
  return {
    supported: true,
    release: () => {
      released = true
      document.removeEventListener('visibilitychange', again)
      void sentinel?.release().catch(() => {})
      sentinel = null
    },
  }
}
