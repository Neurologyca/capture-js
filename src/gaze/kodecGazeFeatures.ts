/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




















import type { GazeFeatures } from './gazePipeline'

type Lm = [number, number, number][]
export interface EulerAngles { pitch: number; yaw: number; roll: number }

function irisXNorm(lm: Lm): number {
  const eyeWL = Math.max(0.001, Math.abs(lm[33][0] - lm[133][0]))
  const eyeWR = Math.max(0.001, Math.abs(lm[263][0] - lm[362][0]))
  const avgEyeW = (eyeWL + eyeWR) / 2
  const midX = ((lm[33][0] + lm[133][0]) / 2 + (lm[263][0] + lm[362][0]) / 2) / 2
  const leftX = (lm[468][0] + lm[469][0] + lm[470][0] + lm[471][0] + lm[472][0]) / 5
  const rightX = (lm[473][0] + lm[474][0] + lm[475][0] + lm[476][0] + lm[477][0]) / 5
  return Math.max(0, Math.min(1, ((leftX + rightX) / 2 - midX) / avgEyeW + 0.5))
}

function irisYNorm(lm: Lm): number {
  const canthusY = (lm[133][1] + lm[362][1]) / 2
  const leftY = (lm[468][1] + lm[469][1] + lm[470][1] + lm[471][1] + lm[472][1]) / 5
  const rightY = (lm[473][1] + lm[474][1] + lm[475][1] + lm[476][1] + lm[477][1]) / 5
  const irisY = (leftY + rightY) / 2
  const eyeWL = Math.max(0.001, Math.abs(lm[33][0] - lm[133][0]))
  const eyeWR = Math.max(0.001, Math.abs(lm[263][0] - lm[362][0]))
  return Math.max(-0.5, Math.min(0.5, (irisY - canthusY) / ((eyeWL + eyeWR) / 2)))
}

export function toEyetrackerAngles(p: EulerAngles): { pitch: number; yaw: number } {
  const ca = Math.cos(p.pitch), sa = Math.sin(p.pitch)
  const cb = Math.cos(p.yaw), sb = Math.sin(p.yaw)
  const cc = Math.cos(p.roll), sc = Math.sin(p.roll)
  const r00 = cc * cb
  const r01 = cc * sb * sa - sc * ca
  const r02 = cc * sb * ca + sc * sa
  return { yaw: Math.atan2(r01, r00), pitch: Math.asin(Math.max(-1, Math.min(1, -r02))) }
}




function lidOpenNorm(lm: Lm, w: number, h: number): number {
  const P = (i: number): [number, number] => [lm[i][0] * w, lm[i][1] * h]
  const o1 = P(33), o2 = P(263)
  const cx = (o1[0] + o2[0]) / 2, cy = (o1[1] + o2[1]) / 2
  const th = Math.atan2(o2[1] - o1[1], o2[0] - o1[0]), ct = Math.cos(-th), st = Math.sin(-th)
  const rotY = (p: [number, number]) => cy + (p[0] - cx) * st + (p[1] - cy) * ct
  const eye = (out: number, inn: number, up: number, lo: number) => {
    const a = P(out), b = P(inn)
    const width = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))
    return (rotY(P(lo)) - rotY(P(up))) / width
  }
  return (eye(33, 133, 159, 145) + eye(263, 362, 386, 374)) / 2
}


const DEFAULT_IMAGE = { width: 640, height: 480 }

export function featuresFromKodec(lm: Lm, pose: EulerAngles | null, image?: { width: number; height: number } | null): GazeFeatures | null {
  if (!pose || lm.length < 478) return null
  const angles = toEyetrackerAngles(pose)
  const img = image && image.width > 0 && image.height > 0 ? image : DEFAULT_IMAGE
  return {
    irisX: irisXNorm(lm),
    irisY: irisYNorm(lm),
    pitch: angles.pitch,
    yaw: angles.yaw,
    eyeOpenLeft: Math.max(0, lm[374][1] - lm[386][1]),
    eyeOpenRight: Math.max(0, lm[145][1] - lm[159][1]),
    headPitch: pose.pitch,
    headYaw: pose.yaw,
    faceY: lm[1][1],
    lidOpen: lidOpenNorm(lm, img.width, img.height),
  }
}
