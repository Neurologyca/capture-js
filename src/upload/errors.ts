/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






export type UploadRecordingErrorCode =
  | 'E_UPLOAD_NETWORK' | 'E_UPLOAD_NOT_NOTIFIED' | 'E_UPLOAD_AUTH' | 'E_UPLOAD_REJECTED' | 'E_UPLOAD_CONFLICT'
  | 'E_UPLOAD_TOO_LARGE' | 'E_UPLOAD_LOCAL_UNREADABLE' | 'E_UPLOAD_PROTOCOL' | 'E_UPLOAD_ABORTED'



const RETRYABLE: Record<UploadRecordingErrorCode, boolean> = {
  E_UPLOAD_NETWORK: true,            
  E_UPLOAD_NOT_NOTIFIED: true,       
  E_UPLOAD_AUTH: true,               
  E_UPLOAD_REJECTED: false,          
  E_UPLOAD_CONFLICT: false,          
  E_UPLOAD_TOO_LARGE: false,         
  E_UPLOAD_LOCAL_UNREADABLE: false,  
  E_UPLOAD_PROTOCOL: false,          
  E_UPLOAD_ABORTED: true,            
}

export class UploadRecordingError extends Error {
  readonly code: UploadRecordingErrorCode
  
  readonly status: number | null
  readonly retryable: boolean
  
  readonly retryAfterMs: number | null
  constructor(code: UploadRecordingErrorCode, message: string, o: { status?: number | null; retryAfterMs?: number | null; cause?: unknown } = {}) {
    super(message)
    this.name = 'UploadRecordingError'
    Object.setPrototypeOf(this, UploadRecordingError.prototype)
    this.code = code
    this.status = o.status ?? null
    this.retryable = RETRYABLE[code]
    this.retryAfterMs = o.retryAfterMs ?? null
    if (o.cause !== undefined) (this as { cause?: unknown }).cause = o.cause
  }
}

/** @internal */
export const UPLOAD_RETRYABLE: Readonly<Record<UploadRecordingErrorCode, boolean>> = RETRYABLE
