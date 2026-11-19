/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */










import { createRecordingSession, type RecordingResult, type RecordingSessionHandle } from './recordingSession'
import {
  CLIENT_OPTIONS, RECORDING_CAPTURE_OPTIONS, owns, assertKnownCaptureOptions, assertKnownFactoryOptions, assertLiveOnlyOptionsInRecordMode, assertValidRecordingOptions, warnIfInsecureBaseUrl, warnIfTokenMissing,
  warnIfNoWarningSink, assertAnalyzeTimeout, resolveEngineTarget, assertBaseUrl, assertContextId,
  sweepRecordingsAtConstruction, startupLanguageContext, buildTransport, recordingDeps, recordingPrepareDeps, openInSlot, withRecordingExtras, readMethods,
  type RecordingOptions, type RecordingSeams,
} from '../engine2/clientCore'
import { assertStartupOptions, resolveStartup } from '../startup/options'
import { prepareRecording } from '../startup/recordPrepare'
import type { PrepareResult, RecordingPrepareOptions, StartupOptions, StartupStageEvent } from '../startup/types'
import { assertStepDurationsOption, type StepDurationsMode } from '../engine2/stepTiming'
import { assertCredentialsOption } from '../credentials'
import type { CaptureProtocolOpts } from '../engine2/protocolSession'
import type { Engine2Transport } from '../engine2/transport'
import type { TenantConfig } from '../engine2/tenantConfig'
import type { HciMeans, TokenProvider } from '../types'
import type { AnalyzeAnswer, Baseline2Info, ProtocolError, ProtocolState, ProtocolWarningEvent, Taxonomy2 } from '../engine2/types'





export interface RecordingClientConfig {
  
  tenant?: TenantConfig
  baseUrl?: string
  
  getToken?: TokenProvider
  taxonomy?: Taxonomy2
  requestTimeoutMs?: number
  /**
   * The `credentials` mode of this client's requests to the Engine or your proxy: `'omit'`, `'same-origin'` or
   * `'include'`. Absent, the browser's default (`'same-origin'`). Use `'include'` when your proxy lives on another
   * origin and authorizes by a session cookie; that proxy must answer with your exact origin and
   * `access-control-allow-credentials: true`, and the browser only sends cookies valid for the proxy's host (on
   * another site, a third-party cookie some browsers block). It carries only your session: the Engine's credential
   * stays on your server. The startup report is not affected: it always carries cookies.
   */
  credentials?: RequestCredentials
  
  analyzeTimeoutMs?: number
  
  
  
  stepDurations?: StepDurationsMode
  onWarning?: (w: ProtocolWarningEvent) => void
  onError?: (e: ProtocolError) => void
  
  onRecording?: (r: RecordingResult) => void
  
  recording?: RecordingOptions
  
  
  
  startup?: StartupOptions
  
  onStartupStage?: (e: StartupStageEvent) => void
  
  /** @internal */ _transport?: Engine2Transport
  /** @internal */ _recording?: RecordingSeams
}

export interface RecordingClientHandle {
  
  
  captureProtocol(opts: CaptureProtocolOpts): Promise<RecordingSessionHandle>
  retrieveResults(up: string, pm: string): Promise<{
    hcis: HciMeans; hcisByStep: Record<string, HciMeans>; frameCount: number; raw: unknown
  }>
  
  analyze(up: string, pm: string): Promise<AnalyzeAnswer>
  getBaselineInfo(userId: string): Promise<Baseline2Info | null>
  getProtocolState(userProtocolId: string): Promise<ProtocolState>
  /** Diagnoses this device for a recording before `captureProtocol()`: secure context, camera API, MP4 recording,
   *  IndexedDB and free space, each bounded by `timeouts.gateMs`. Loads nothing, asks for no permission and never
   *  contacts the Engine. Resolves `'ready'` or `'failed'` (a check the recording cannot run without failed), or
   *  `'aborted'` by its `signal`; rejects with `UnknownOptionError` on a bad option (`models` and `level` included) and
   *  with `PrepareError` only under `throwOnFailure`. Accepted while a recording of this client runs. */
  prepare(opts?: RecordingPrepareOptions): Promise<PrepareResult>
  /** Does nothing: a recording's preparation keeps nothing loaded. There for symmetry with the live client. */
  release(): void
}

const FACTORY = 'createRecordingClient'



const RECORDING_CLIENT_OPTIONS: Record<keyof RecordingClientConfig, true> = {
  tenant: true, baseUrl: true, getToken: true, taxonomy: true, requestTimeoutMs: true, credentials: true, analyzeTimeoutMs: true,
  onWarning: true, onError: true, onRecording: true, recording: true, stepDurations: true, startup: true, onStartupStage: true, _transport: true, _recording: true,
}




function assertKnownClientOptions(config: RecordingClientConfig): void {
  assertKnownFactoryOptions(config, FACTORY, RECORDING_CLIENT_OPTIONS, (key) => (owns(CLIENT_OPTIONS, key)
    ? `${FACTORY}: "${key}" is an option of createProtocolClient (the live capture, or its mode switch); ` +
      'a recording does not read it. Drop it, or use createProtocolClient from @neurologyca/capture.'
    : null))
}



function warnIgnoredStartupCaps(config: RecordingClientConfig): void {
  const t = config.startup?.timeouts
  const named = (['vision', 'speech'] as const).filter((k) => t?.[k] !== undefined).map((k) => `startup.timeouts.${k}`)
  if (named.length === 0) return
  config.onWarning?.({
    code: 'recording.option-ignored',
    message: `${FACTORY} does not read these options, so they do nothing for a recording: ${named.join(', ')}. ` +
      'A recording has no vision or speech phase; startup.timeouts.gateMs still bounds the diagnosis.',
  })
}

export function createRecordingClient(config: RecordingClientConfig): RecordingClientHandle {
  
  assertKnownClientOptions(config)
  
  
  const { baseUrl, taxonomy, subcontextByMechanic } = resolveEngineTarget(config)
  assertBaseUrl(baseUrl, FACTORY)
  assertValidRecordingOptions(config.recording, FACTORY)
  assertStepDurationsOption(config.stepDurations, FACTORY)
  assertCredentialsOption(config.credentials, FACTORY)
  
  assertStartupOptions(config.startup, FACTORY)
  warnIfInsecureBaseUrl(baseUrl, config.onWarning)
  warnIfTokenMissing(config.getToken, baseUrl, config.onWarning, config.credentials)
  warnIfNoWarningSink(
    config.onWarning,
    `[@neurologyca/capture] ${FACTORY} was built without onWarning: every warning this SDK emits ` +
    '(a lost or muted microphone, a phone rotated mid-recording, recordings kept in memory, a late ' +
    'chunk dropped…) will be discarded. Pass onWarning.',
  )
  assertAnalyzeTimeout(config.analyzeTimeoutMs, FACTORY)
  assertContextId(taxonomy, FACTORY)
  sweepRecordingsAtConstruction(config._recording, config.onWarning)
  warnIgnoredStartupCaps(config)

  const startup = resolveStartup(config.startup, startupLanguageContext(config.tenant?.transcribe ? config.tenant.transcribe.language : undefined))
  const transport = buildTransport(config, baseUrl)

  return {
    async captureProtocol(opts: CaptureProtocolOpts): Promise<RecordingSessionHandle> {
      
      assertKnownCaptureOptions(opts, FACTORY, RECORDING_CLIENT_OPTIONS, RECORDING_CAPTURE_OPTIONS)
      assertLiveOnlyOptionsInRecordMode(opts)
      const { session, wrapped } = await openInSlot(opts,
        () => createRecordingSession(recordingDeps({ ...config, startup, onStartupStage: config.onStartupStage }, transport, taxonomy, subcontextByMechanic), opts))
      return withRecordingExtras(wrapped, session)
    },
    ...readMethods(transport, config),
    prepare(opts?: RecordingPrepareOptions): Promise<PrepareResult> {
      return prepareRecording(recordingPrepareDeps(config, startup), opts)
    },
    release(): void {   },
  }
}
