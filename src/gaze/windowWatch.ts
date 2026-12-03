/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { GazeTracker } from './gazeTracker'
import type { ProtocolWarningEvent } from '../engine2/types'



export const WINDOW_SETTLE_MS = 500

export const WINDOW_TOLERANCE_PX = 4

export interface GazeWindowLike {
  innerWidth: number
  innerHeight: number
  addEventListener(type: 'resize', fn: () => void): void
  removeEventListener(type: 'resize', fn: () => void): void
}






export function watchGazeWindow(
  gaze: Pick<GazeTracker, 'calibrated' | 'calibratedWindow' | '_busy'>,
  onWarning: (w: ProtocolWarningEvent) => void,
  win: GazeWindowLike | null,
): () => void {
  if (!win) return () => {}
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  
  let warnedFor: { width: number; height: number } | null = null

  const arm = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(check, WINDOW_SETTLE_MS)
  }
  const check = (): void => {
    timer = null
    if (stopped) return
    const cw = gaze.calibratedWindow
    if (gaze._busy === true || !gaze.calibrated || cw == null) { arm(); return }
    const w = win.innerWidth, h = win.innerHeight
    const mismatch = Math.abs(w - cw.width) > WINDOW_TOLERANCE_PX || Math.abs(h - cw.height) > WINDOW_TOLERANCE_PX
    if (!mismatch) { warnedFor = null; return }
    if (warnedFor === cw) return
    warnedFor = cw
    try {
      onWarning({
        code: 'gaze.window-changed',
        message: `the window is ${w}x${h} and the gaze was calibrated at ${cw.width}x${cw.height}: the gaze may be off. `
          + 'Calibrate again (gaze.calibrate()) in the window the stimuli are shown in.',
      })
    } catch {   }
  }
  const onResize = (): void => { if (!stopped) arm() }

  win.addEventListener('resize', onResize)
  arm()
  return () => {
    if (stopped) return
    stopped = true
    if (timer !== null) { clearTimeout(timer); timer = null }
    win.removeEventListener('resize', onResize)
  }
}
