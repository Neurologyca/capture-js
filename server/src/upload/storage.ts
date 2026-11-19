/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





export interface UploadState {
  owner: string
  size: number                
  mimeType: string
  manifest: unknown
  bytes: number               
  committed: boolean          
  notified: boolean           
  touchedAt: number           
}

export interface UploadTombstone { removedAt: number; expiresAt: number }

export interface UploadLease {
  readonly token: string                  
  renew(ms: number): Promise<boolean>     
  release(): Promise<void>                
}

export type UploadInit = Omit<UploadState, 'bytes' | 'committed' | 'notified' | 'touchedAt'>

export type UploadCreateResult =
  | { ok: true; state: UploadState }
  | { ok: false; reason: 'exists' | 'quota'; state?: UploadState | UploadTombstone }

export type UploadAppendResult = { ok: true; bytes: number } | { ok: false; bytes: number | null }

export interface UploadStorage {
  
  readonly partBytes: number
  get(captureId: string): Promise<UploadState | UploadTombstone | null>
  
  
  
  
  
  
  create(captureId: string, init: UploadInit, maxOpen: number, opts?: {
    onUnreadable?: (captureId: string, error: Error) => void
  }): Promise<UploadCreateResult>
  
  
  
  append(captureId: string, expectedOffset: number, data: Uint8Array): Promise<UploadAppendResult>
  commit(captureId: string): Promise<void>
  markNotified(captureId: string): Promise<void>
  
  
  read(captureId: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array> | null>
  
  presign?(captureId: string, ttlMs: number): Promise<string>
  
  remove(captureId: string, tombstoneUntil: number | null): Promise<void>
  list(filter: { owner?: string; committed?: boolean; notified?: boolean; touchedBefore?: number }): Promise<string[]>
  
  lease(captureId: string, ms: number): Promise<UploadLease | null>
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  sweep?(now?: number, opts?: {
    unreadableOlderThanMs?: number
    onCommittedUnreadable?: (captureId: string, error: Error) => void
  }): Promise<number>
}



export class UploadStorageError extends Error {
  readonly code = 'E_STORAGE'
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'UploadStorageError'
  }
}

export function isTombstone(x: UploadState | UploadTombstone): x is UploadTombstone {
  return 'removedAt' in x
}
