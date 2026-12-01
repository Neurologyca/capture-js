/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { CaptureAbortedError, CaptureLostError, CaptureStartError, PrepareError, RecorderUnsupportedError } from '../engine2/errors'




export type MediaProblem = 'denied' | 'no-device' | 'in-use' | 'constraints' | 'insecure-context' | 'no-frames' | 'recorder-unsupported' | 'model-load' | 'camera-lost'

export function classifyMediaError(
  e: unknown,
  env: { isSecureContext?: boolean; hasMediaDevices?: boolean } = {},
): MediaProblem | null {
  
  
  const ctx = {
    isSecureContext: env.isSecureContext ?? (typeof isSecureContext === 'boolean' ? isSecureContext : undefined),
    hasMediaDevices: env.hasMediaDevices ?? (typeof navigator !== 'undefined' ? !!navigator.mediaDevices : undefined),
  }
  
  if (e instanceof CaptureAbortedError || (e as { code?: unknown })?.code === 'E_CAPTURE_ABORTED') return null
  if (e instanceof CaptureLostError || (e as { code?: unknown })?.code === 'E_CAPTURE_LOST') return 'camera-lost'
  
  if (e instanceof PrepareError || (e as { code?: unknown })?.code === 'E_PREPARE') return null
  
  
  if (e instanceof CaptureStartError || (e as { code?: unknown })?.code === 'E_CAPTURE') {
    return (e as { stage?: unknown }).stage === 'face-model' ? 'model-load' : 'no-frames'
  }
  if (e instanceof RecorderUnsupportedError || (e as { code?: unknown })?.code === 'E_RECORDER_UNSUPPORTED') return 'recorder-unsupported'
  const name = (e as { name?: unknown })?.name
  
  
  
  
  const media = ['NotAllowedError', 'SecurityError', 'NotFoundError', 'NotReadableError', 'AbortError', 'OverconstrainedError'].includes(String(name))
  const missingApi = e instanceof TypeError && ctx.hasMediaDevices === false
  if ((media || missingApi) && (ctx.isSecureContext === false || ctx.hasMediaDevices === false)) return 'insecure-context'
  switch (name) {
    case 'NotAllowedError': case 'SecurityError': return 'denied'
    case 'NotFoundError': return 'no-device'
    case 'NotReadableError': case 'AbortError': return 'in-use'
    case 'OverconstrainedError': return 'constraints'
    default: return null
  }
}
