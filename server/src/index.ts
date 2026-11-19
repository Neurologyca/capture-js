/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */

import { createHttp, type TokenCache } from './http'
import { isTokenSource, type TokenSource } from './tokenSource'
import {
  createUser, updateUser, listUsers, deleteUser,
  type AppUser, type CreateUserInput, type UpdateUserInput, type ListedUser,
  type ListUsersOptions, type ListUsersResult, type DeleteUserResult,
} from './users'
import {
  listProtocolLibrary, enrol, getNextPosition, listEnrolments,
  type ProtocolSummary, type Enrolment, type NextPosition, type EnrolOptions,
} from './enrolment'
import {
  getResults, getProtocolResults, listSessions, analyze, analyzeForAudiences,
  type AnalysisRef, type GetResultsResult, type GetProtocolResultsResult, type MechanicResults,
  type StepSpeech, type SpeechByStep, type AnalyzeOptions, type AnalyzeResult,
  type AudienceReading, type AnalyzeForAudiencesOptions,
} from './results'
import {
  buildTenantKit,
  type TenantKit, type KitGap, type BuildTenantKitOptions, type TenantConfigShape,
} from './tenantKit'

export { assertServerEnvironment } from './guard'
export { createHttp, TOKEN_MINT_TIMEOUT_MS, TOKEN_CACHE_TIMEOUT_MS, type TokenCache } from './http'
export { createTokenSource, type TokenSource, type CreateTokenSourceOptions } from './tokenSource'
export type { CorsOptions, HandlerErrorContext, HandlerErrorHook } from './httpCommon'
export {
  createEngineProxy, ownsAll, proxyTimeoutMs, PROXY_TIMEOUT_MS, ANALYZE_TIMEOUT_MS,
  type EngineRoute, type ProxyCors, type CreateEngineProxyOptions,
} from './proxy'
export { ENGINE_ROUTES, type EngineRouteName, type EngineRouteSpec } from './proxyRoutes'
export type {
  UploadState, UploadTombstone, UploadStorage, UploadLease, UploadInit, UploadCreateResult, UploadAppendResult,
} from './upload/storage'
export { UploadStorageError } from './upload/storage'
export {
  verifyProcessorSignature, memoryNonceStore, CLOCK_TOLERANCE_MS, NONCE_TTL_MS,
  type ProcessorPurpose, type NonceStore, type SignatureVerdict,
} from './processor/signature'
export {
  createProcessorClient, ProcessorError,
  type ProcessorClient, type ProcessorJob, type ProcessorJobStatus, type ProcessorSubmit, type ProcessorJobTaxonomy, type CreateProcessorClientOptions,
  type ProcessorWebhookDelivery, type ProcessorWebhookStatus, type ProcessorCallOptions,
  PROCESSOR_TIMEOUT_MS, PROCESSOR_ERROR_BODY_MAX_BYTES,
} from './processor/client'
export {
  createWebhookHandler, WEBHOOK_BODY_MAX, type ProcessorWebhookEvent, type CreateWebhookHandlerOptions, type ProcessorInterpretation,
} from './processor/webhookHandler'
export {
  createProcessorTokenHandler, TOKEN_BODY_MAX, type ProcessorTokenRequest, type CreateProcessorTokenHandlerOptions,
} from './processor/tokenHandler'
export { UploadBusyError } from './upload/lock'
export { createUploadReceiver, type UploadReceiver } from './upload/receiver'
export type { CreateUploadReceiverOptions } from './upload/context'
export { UploadStateError, OnCompleteTimeoutError, type UploadStateCode } from './upload/context'
export { EngineAdminError, type AdminErrorCode } from './errors'
export { validateNarrative, DEFAULT_NARRATIVE, type NarrativeInput, type NarrativeValidation } from './narrative'
export { readScoreIndex, type ScoreIndex, type ScoreIndexKey, type ScoreIndexStatus, type ReadScoreIndexOptions } from './scoreIndex'
export {
  createUser, updateUser, listUsers, deleteUser,
  type AppUser, type CreateUserInput, type UpdateUserInput, type ListedUser,
  type ListUsersOptions, type ListUsersResult, type DeleteUserResult,
} from './users'
export {
  listProtocolLibrary, enrol, getNextPosition, listEnrolments,
  type ProtocolSummary, type Enrolment, type NextPosition, type EnrolOptions,
} from './enrolment'
export {
  getResults, getProtocolResults, listSessions, analyze, analyzeForAudiences,
  type AnalysisRef, type GetResultsResult, type GetProtocolResultsResult, type MechanicResults,
  type StepSpeech, type SpeechByStep, type AnalyzeOptions, type AnalyzeResult,
  type AudienceReading, type AnalyzeForAudiencesOptions,
} from './results'
export { createEnrolmentHandler, type CreateEnrolmentHandlerOptions } from './handler'


export {
  buildTenantKit, MEASUREMENT_CONTEXT_ID,
  type TenantKit, type KitGap, type BuildTenantKitOptions, type TenantConfigShape,
} from './tenantKit'

export interface CreateEngineAdminOptions {
  baseUrl: string
  apiKey: string
  cache?: TokenCache
  
  
  tokens?: TokenSource
  
  
  
  onWarning?: (message: string) => void
  fetch?: typeof fetch
}

/**
 * Composes every admin capability this package has into ONE object, wired to a single `createHttp`
 * instance — one token cache, one credential, minted at most once per call (see http.ts).
 *
 * The guiding rule, unbroken by anything below: every method is exactly one documented Engine call
 * (listProtocolLibrary crosses six catalogue reads into a tree, and analyzeForAudiences runs one
 * POST /analyze per audience, each carrying `audience` in the body — no PATCH, no hidden batch —
 * both are named for what they compose). An integrator can always ignore this function and call the
 * Engine directly without losing anything; that is what keeps this a convenience rather than a cage.
 */
export function createEngineAdmin(opts: CreateEngineAdminOptions) {
  
  if (opts.tokens !== undefined && !isTokenSource(opts.tokens)) {
    throw new TypeError('createEngineAdmin: opts.tokens must be a TokenSource (createTokenSource), with get() and invalidate()')
  }
  const http = createHttp({ baseUrl: opts.baseUrl, apiKey: opts.apiKey, cache: opts.cache, tokens: opts.tokens, fetch: opts.fetch })
  const defaultWarn = opts.onWarning

  return {
    createUser: (input: CreateUserInput): Promise<AppUser> => createUser(http, input),
    updateUser: (externalId: string, input: UpdateUserInput): Promise<void> => updateUser(http, externalId, input),
    listUsers: (listOpts: ListUsersOptions = {}): Promise<ListUsersResult> => listUsers(http, listOpts),
    
    deleteUser: (externalId: string): Promise<DeleteUserResult> => deleteUser(http, externalId),

    listProtocolLibrary: (): Promise<ProtocolSummary[]> => listProtocolLibrary(http),
    
    
    
    enrol: (
      externalId: string,
      protocolPid: string,
      enrolOpts: EnrolOptions = {},
    ): Promise<{ userProtocolId: string; status: string }> =>
      enrol(http, externalId, protocolPid, { onWarning: enrolOpts.onWarning ?? defaultWarn }),
    listEnrolments: (externalId: string): Promise<Enrolment[]> => listEnrolments(http, externalId),
    
    
    getNextPosition: (userProtocolId: string): Promise<NextPosition | null> =>
      getNextPosition(http, userProtocolId),

    getResults: (ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>): Promise<GetResultsResult> =>
      getResults(http, ref),
    getProtocolResults: (ref: Pick<AnalysisRef, 'userProtocolId'>): Promise<GetProtocolResultsResult> =>
      getProtocolResults(http, ref),
    listSessions: (ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>): Promise<unknown[]> =>
      listSessions(http, ref),
    analyze: (
      ref: Pick<AnalysisRef, 'userProtocolId' | 'protocolMechanicId'>,
      analyzeOpts: AnalyzeOptions = {},
    ): Promise<AnalyzeResult> =>
      analyze(http, ref, { ...analyzeOpts, onWarning: analyzeOpts.onWarning ?? defaultWarn }),
    
    
    
    
    analyzeForAudiences: (
      ref: AnalysisRef,
      audiences: readonly [string, ...string[]],
      forOpts: AnalyzeForAudiencesOptions = {},
    ): Promise<AudienceReading[]> =>
      analyzeForAudiences(http, ref, audiences, { ...forOpts, onWarning: forOpts.onWarning ?? defaultWarn }),

    
    
    
    buildTenantKit: (
      protocolPid: string,
      kitOpts: Omit<BuildTenantKitOptions, 'engineBase'> = {},
    ): Promise<TenantKit> =>
      buildTenantKit(http, protocolPid, {
        ...kitOpts,
        engineBase: opts.baseUrl,
        onWarning: kitOpts.onWarning ?? defaultWarn,
      }),
  }
}



export type EngineAdmin = ReturnType<typeof createEngineAdmin>
export { createStartupReportReceiver, type CreateStartupReportReceiverOptions, type StartupReportReceiver } from './startupReports/receiver'
export type { StartupReportStorage, StartupReportRecord } from './startupReports/storage'
