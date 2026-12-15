/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



export interface CaptureTimerSeams {
  _sleep?: (ms: number) => Promise<void>
  
  _qualityTimer?: (fn: () => void, ms: number) => () => void
}

const unref = (t: unknown): void => { (t as { unref?: () => void }).unref?.() }


export function captureSleep(seams: CaptureTimerSeams): (ms: number) => Promise<void> {
  return (ms) => (seams._sleep ? seams._sleep(ms) : new Promise<void>((r) => { unref(setTimeout(r, ms)) }))
}


export function captureTimer(seams: CaptureTimerSeams): (fn: () => void, ms: number) => () => void {
  return seams._qualityTimer ?? ((fn, ms) => {
    const id = setInterval(fn, ms)
    unref(id)
    return () => clearInterval(id)
  })
}
