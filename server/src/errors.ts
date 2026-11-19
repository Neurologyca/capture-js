/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



export type AdminErrorCode =
  | 'E_ROLE_UNKNOWN' | 'E_NARRATIVE_INVALID'
  | 'E_PROTOCOL_DRAFT' | 'E_PROTOCOL_UNKNOWN' | 'E_USER_EXISTS' | 'E_USER_UNKNOWN'
  | 'E_RATE_LIMITED' | 'E_ENGINE_HTTP'
  
  
  
  
  | 'E_MINT_TIMEOUT'
  
  
  
  
  
  | 'E_USER_BLOCKED'
  
  
  
  
  
  | 'E_CREDENTIAL_FORBIDDEN'
  
  
  | 'E_PROTOCOL_BASELINE'
  
  
  | 'E_CONTEXT_NOT_ASSIGNED'
  
  
  | 'E_USER_AMBIGUOUS'
  
  
  
  | 'E_PROTOCOL_STATE_CHANGED'
  
  
  
  
  | 'E_KIT_NO_CONTEXT'
  
  
  
  
  
  
  | 'E_KIT_TAXONOMY_UNREADABLE'
  
  
  
  
  
  
  
  
  | 'E_AUDIENCE_KEPT_PREVIOUS'
  
  
  
  
  
  
  | 'E_AUDIENCE_INVALID'
  
  
  
  
  
  
  
  
  
  
  
  | 'E_PROTOCOL_DEPRECATED'
  
  
  
  
  
  
  
  | 'E_CATALOGUE_NO_PID'













export class EngineAdminError extends Error {
  constructor(
    readonly code: AdminErrorCode,
    message: string,
    readonly opts: { status?: number; retryAfterMs?: number; cause?: unknown } = {},
  ) {
    super(message)
    this.name = 'EngineAdminError'
    Object.setPrototypeOf(this, EngineAdminError.prototype)
  }
  get status(): number | undefined { return this.opts.status }
  get retryAfterMs(): number | undefined { return this.opts.retryAfterMs }
  get cause(): unknown { return this.opts.cause }
}
