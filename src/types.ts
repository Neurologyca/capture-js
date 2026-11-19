/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { FeatureMeta } from '@neurologyca/kodec'






export interface ChannelSelection { pulse?: boolean; audio?: boolean; hands?: boolean; body?: boolean }





export interface FrameGaze {
  point: { x: number; y: number }
  region: { x: number; y: number }
  spread: number
  isFixating: boolean
  stimulus: { x: number; y: number; w: number; h: number } | null
}







export interface BackendFrame {
  clientTsMs: number
  landmarks: [number, number, number][]
  blendshapes: number[]
  headPose: { pitch: number; yaw: number; roll: number } | null
  rppg?: { r: number; g: number; b: number }
  audio?: {
    energy: number; zcr: number; vad: boolean
    f0: number; voiced: boolean; hnr: number
    centroid: number; rolloff: number
    f1: number; f2: number
  }
  hands?: number
  body?: boolean
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  featuresMeta?: FeatureMeta
  mediaTimeMs?: number
  gaze?: FrameGaze
}



export interface EngineToken {
  token: string
  expiresAt?: number
}




export type TokenProvider = () => Promise<EngineToken>


export type HciMeans = Record<string, number>


export interface LiveSignal {
  clientTsMs: number
  headPose: { pitch: number; yaw: number; roll: number } | null
}









export type { KodecPacket as LiveSignals, LandmarksEvent as LiveLandmarks } from '@neurologyca/kodec'


export type { FeatureMeta } from '@neurologyca/kodec'
