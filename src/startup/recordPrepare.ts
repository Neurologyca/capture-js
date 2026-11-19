/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






import { PrepareError } from '../engine2/errors'
import { assertRecordingPrepareOptions } from '../engine2/prepareOptions'
import type { ProtocolWarningEvent } from '../engine2/types'
import { beginStartup } from './run'
import type {
  PrepareResult, RecordingPrepareOptions, ResolvedStartup, StartupMessageKey, StartupReport, StartupStage, StartupStageEvent,
} from './types'

export interface RecordingPrepareDeps {
  
  startup: ResolvedStartup
  onStartupStage?: (e: StartupStageEvent) => void
  onWarning?: (w: ProtocolWarningEvent) => void
  
  canRecordMp4: () => boolean
  now: () => number
  wallNow: () => number
  
  
  seams?: Parameters<typeof beginStartup>[0]['seams']
}


const STAGES: readonly StartupStage[] = ['device']

export function prepareRecording(deps: RecordingPrepareDeps, opts?: RecordingPrepareOptions): Promise<PrepareResult> {
  try { assertRecordingPrepareOptions(opts) } catch (e) { return Promise.reject(e) }
  const callGate = opts?.timeouts?.gateMs
  const gateMs = callGate === undefined ? deps.startup.timeouts.gateMs : callGate
  const throwOnFailure = opts?.throwOnFailure ?? false
  const signal = opts?.signal
  const run = beginStartup({
    kind: 'prepare', mode: 'record', level: null,
    startup: { ...deps.startup, timeouts: { ...deps.startup.timeouts, gateMs } },
    onStartupStage: deps.onStartupStage, onWarning: deps.onWarning,
    now: deps.now, wallNow: deps.wallNow,
    speechRequested: false, kodecVersion: null, stages: STAGES,
    device: { canRecordMp4: deps.canRecordMp4, recordingStorage: true },
    seams: deps.seams,
  })
  run.noteTranscription('not-requested')

  return new Promise<PrepareResult>((resolve, reject) => {
    let settled = false
    const onAbort = (): void => deliver('aborted')
    function deliver(outcome: 'ready' | 'failed' | 'aborted'): void {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      run.noteOutcome(outcome, null)
      
      const report = run.finish(outcome === 'aborted' ? 'rejected' : 'resolved') as StartupReport
      
      const key: StartupMessageKey = outcome === 'ready' ? 'startup.ready' : outcome === 'aborted' ? 'prepare.aborted' : 'prepare.record-unsupported'
      const result: PrepareResult = {
        outcome, partialReason: null, level: null,
        face: 'not-requested', transcription: 'not-requested',
        capture: report.capture, transcriptionGate: report.transcriptionGate,
        estimatedSpeechMs: null, cache: null, cutBy: null,
        stages: report.stages, device: report.device, report,
        messageKey: key, userMessage: run.tracker.text(key),
      }
      if (throwOnFailure && outcome !== 'ready') reject(new PrepareError(`the preparation ended ${outcome}`, { reason: outcome, result }))
      else resolve(result)
    }
    if (signal?.aborted) { deliver('aborted'); return }
    signal?.addEventListener('abort', onAbort, { once: true })
    
    
    void run.diagnosisSettled().then((d) => deliver(d?.capture === 'unsupported' ? 'failed' : 'ready'))
  })
}
