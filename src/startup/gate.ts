/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { raceDeadline } from './race'


export type TranscriptionGate = (opts?: Record<string, unknown>) => Promise<{ possible: boolean; blocker?: string | null }>

class GateTimeout extends Error {}




export function boundTranscriptionGate(gate: TranscriptionGate, ms: number | null, onPending: () => void): TranscriptionGate {
  if (ms === null) return gate
  return async (opts) => {
    const timeout = new GateTimeout(`the transcription gate did not answer within ${ms} ms`)
    try {
      return await raceDeadline(Promise.resolve().then(() => gate(opts)), ms, () => timeout)
    } catch (e) {
      if (e !== timeout) throw e
      onPending()
      return { possible: true, blocker: null }
    }
  }
}
