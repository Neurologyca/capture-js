/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */







import { CHUNK_TTL_MS, sharedChunkStore, sweepExpiredBounded, type ChunkStore, type RecordingRow } from './chunkStore'
import { IO_TIMEOUT_MS, type RecordingResult } from './recordingSession'
import type { ProtocolWarningEvent } from '../engine2/types'

export interface ListPendingRecordingsOptions {
  onWarning?: (w: ProtocolWarningEvent) => void
  /** @internal */ _chunkStore?: ChunkStore
  /** @internal */ _now?: () => number
  /** @internal */ _ioTimeoutMs?: number
}

function within(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms) })
  return Promise.race([p.then(() => true), late]).finally(() => clearTimeout(timer))
}

function bounded<T>(p: Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  p.catch(() => {})
  const late = new Promise<{ ok: false }>((r) => { timer = setTimeout(() => r({ ok: false }), ms) })
  return Promise.race([p.then((value) => ({ ok: true as const, value })), late]).finally(() => clearTimeout(timer))
}




export async function listPendingRecordings(opts: ListPendingRecordingsOptions = {}): Promise<RecordingResult[]> {
  const store = opts._chunkStore ?? sharedChunkStore().store
  
  if (store.kind === 'memory') return []
  const now = opts._now ?? Date.now
  const io = opts._ioTimeoutMs ?? IO_TIMEOUT_MS
  let unopened: string | null = null
  try {
    if (!(await within(store.ready(), io))) unopened = `no answer within ${io} ms`
  } catch (e) {
    unopened = e instanceof Error ? e.message : String(e)
  }
  if (unopened !== null) {
    try {
      opts.onWarning?.({
        code: 'recording.storage-blocked',
        message: `the recordings database could not be opened (${unopened}), so no pending recording can be listed now. ` +
          'A tab with an older SDK open on this site is the usual cause; they are listed once it closes.',
      })
    } catch {   }
    return []
  }
  
  
  
  
  await sweepExpiredBounded(store, { nowMs: now(), timeoutMs: io, onWarning: opts.onWarning })
  
  
  
  const unreadable = (why: string, captureId?: string) => {
    try {
      opts.onWarning?.({
        code: 'recording.pending-unreadable',
        ...(captureId !== undefined ? { captureId } : {}),
        message: captureId !== undefined
          ? `the pending recording ${captureId} cannot be read now (${why}). It is kept, not deleted, and expires after 72 h. Record again with a new captureId.`
          : `the pending recordings cannot be listed right now (${why}); the list is empty.`,
      })
    } catch {   }
  }
  let rows: RecordingRow[]
  try {
    const got = await bounded(store.listRecordings(), io)
    if (!got.ok) { unreadable(`no answer within ${io} ms`); return [] }
    rows = got.value
  } catch (e) {
    unreadable(e instanceof Error ? e.message : String(e))
    return []
  }
  rows = [...rows].sort((a, b) => a.completedAt - b.completedAt)
  const out: RecordingResult[] = []
  for (const row of rows) {
    if (now() - row.completedAt > CHUNK_TTL_MS) continue
    const captureId = row.captureId
    let blob: Blob
    try {
      const got = await bounded(store.assemble(captureId, row.mimeType), io)
      if (!got.ok) { unreadable(`no answer within ${io} ms`, captureId); continue }
      blob = got.value
    } catch (e) {
      unreadable(e instanceof Error ? e.message : String(e), captureId)
      continue
    }
    
    
    if (blob.size !== row.size) {
      unreadable(`its chunks add up to ${blob.size} bytes, the row says ${row.size}`, captureId)
      continue
    }
    out.push({
      blob, manifest: row.manifest, storage: 'indexeddb',
      
      
      release: async () => {
        await store.delete(captureId)
        void sweepExpiredBounded(store, { nowMs: now(), timeoutMs: io, onWarning: opts.onWarning })
      },
    })
  }
  return out
}
