/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


import { capabilities, learnedState } from '@neurologyca/kodec'
import type { ModelSelection } from '../frameSource'
import type { KodecProbe } from '../startup/device'
import type { TranscribeConfig } from '../stt'

export function makeKodecProbe(opts: {
  capture?: 'auto' | 'mstp' | 'rvfc'
  models?: ModelSelection
  transcribe?: TranscribeConfig | null
}): KodecProbe {
  const t = opts.transcribe ?? null
  return {
    async capabilities() {
      
      
      
      const gateOpts = {
        ...(opts.capture ? { capture: opts.capture } : {}),
        ...(opts.models ? { models: opts.models } : {}),
        ...(t?.model ? { model: t.model } : {}),
        ...(t?.dtype !== undefined ? { dtype: t.dtype } : {}),
        ...(t?.device !== undefined ? { device: t.device } : {}),
        ...(t?.allowWasmWorker !== undefined ? { allowWasmWorker: t.allowWasmWorker } : {}),
        ...(t?.selfHost?.wasmPaths ? { wasmPaths: t.selfHost.wasmPaths } : {}),
      }
      
      
      
      
      
      
      
      const c = await capabilities(gateOpts)
      const tr = c.transcription
      return {
        captureRoute: c.capture.route,
        transcription: {
          possible: tr.possible,
          blocker: tr.blocker,
          effectiveExecutor: tr.effectiveExecutor,
          
          executorAfterVeto: tr.executorAfterVeto === 'webgpu' || tr.executorAfterVeto === 'wasm' ? tr.executorAfterVeto : null,
          expectedArtifact: tr.artifactItWouldUse,
          weightsMb: typeof tr.weightsMb === 'number' ? tr.weightsMb : null,
          vetoProvisional: t === null ? null : typeof tr.vetoProvisional === 'boolean' ? tr.vetoProvisional : null,
          jspi: tr.jspi,
          jspiHeldBack: tr.jspiHeldBack,
          
          ...(tr.speechPrefetchHeldBack === null || tr.speechPrefetchHeldBack === 'webkit' || tr.speechPrefetchHeldBack === 'no-window'
            ? { speechPrefetchHeldBack: tr.speechPrefetchHeldBack } : {}),
          runtimeOrt: tr.runtimeOrt,
          exhausted: tr.exhausted,
        },
      }
    },
    learned() {
      const l = learnedState()
      
      if (!l) return null
      return {
        veto: l.veto === null ? 'none' : l.veto.provisional ? 'provisional' : 'definitive',
        attemptInFlight: l.attemptInFlight,
        storageAvailable: l.storageAvailable,
      }
    },
  }
}
