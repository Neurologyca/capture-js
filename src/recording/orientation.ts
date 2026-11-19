/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





export interface OrientationSource {
  
  
  handheld: boolean | null
  angle(): number | null
  isPortrait(): boolean
  
  
  
  onChange(cb: () => void): () => void
}

export interface NavigatorLike {
  userAgent: string
  maxTouchPoints?: number
  
  userAgentData?: { mobile?: boolean }
}















export function isHandheld(nav: NavigatorLike | undefined): boolean | null {
  if (!nav || typeof nav.userAgent !== 'string') return null
  if (nav.userAgentData?.mobile === true) return true
  const ua = nav.userAgent
  if (/Android|iPhone|iPod|iPad/i.test(ua)) return true
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true
  return false
}



export function browserOrientation(
  win: Window = window,
  nav: NavigatorLike | undefined = typeof navigator !== 'undefined' ? (navigator as NavigatorLike) : undefined,
  handheldOverride?: boolean,
): OrientationSource {
  const handheld = handheldOverride ?? isHandheld(nav)
  const mq = win.matchMedia?.('(orientation: portrait)')
  const angle = () => (win.screen?.orientation ? win.screen.orientation.angle : null)
  const isPortrait = () => (mq ? mq.matches : win.innerHeight >= win.innerWidth)
  
  
  
  
  
  
  if (handheld === false) {
    return {
      handheld, angle, isPortrait,
      onChange: (cb) => {
        const so = win.screen?.orientation
        if (!so?.addEventListener) return () => {}
        const h = () => cb()
        so.addEventListener('change', h)
        return () => so.removeEventListener('change', h)
      },
    }
  }
  return {
    handheld, angle, isPortrait,
    onChange: (cb) => {
      const h = () => cb()
      mq?.addEventListener?.('change', h)
      win.addEventListener('orientationchange', h)
      return () => { mq?.removeEventListener?.('change', h); win.removeEventListener('orientationchange', h) }
    },
  }
}

export function waitForPortrait(src: OrientationSource, signal?: AbortSignal): Promise<void> {
  if (src.isPortrait()) return Promise.resolve()
  if (signal?.aborted) return Promise.reject(new Error('aborted while waiting for portrait'))
  return new Promise((resolve, reject) => {
    const cleanup = () => { off(); signal?.removeEventListener('abort', onAbort) }
    const onAbort = () => { cleanup(); reject(new Error('aborted while waiting for portrait')) }
    const off = src.onChange(() => { if (src.isPortrait()) { cleanup(); resolve() } })
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
