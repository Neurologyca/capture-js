/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UUID_LC, reportError } from '../httpCommon'
import { UploadStateError, liveState, notCommitted, notifyUnderLock, type ReceiverContext } from './context'
import { BUSY, UploadBusyError } from './lock'









export interface ReceiverAdmin {
  
  
  
  
  
  
  
  notify(captureId: string): Promise<void>
  
  
  markNotified(captureId: string): Promise<void>
  
  pendingNotifications(): Promise<string[]>
  
  
  
  
  
  
  
  remove(captureId: string): Promise<void>
  
  
  
  
  
  
  
  sweep(now?: number): Promise<number>
}

function assertId(id: unknown, who: string): asserts id is string {
  if (typeof id !== 'string' || !UUID_LC.test(id)) throw new TypeError(`${who}: captureId must be a lower-case uuid`)
}

export function createReceiverAdmin(ctx: ReceiverContext): ReceiverAdmin {
  return {
    async notify(id) {
      assertId(id, 'receiver.notify')
      
      ctx.locks.assertNotInOnComplete(id)
      let r
      try {
        r = await ctx.locks.run(id, (guard) => notifyUnderLock(ctx, id, guard, 'receiver.notify'))
      } catch (e) {
        if (e instanceof UploadStateError && e.code === 'E_UPLOAD_GONE') return       
        throw e
      }
      if (r === BUSY || r.kind === 'lost') throw new UploadBusyError(id, 'lease')
      if (r.kind === 'failed') throw r.error
    },

    async markNotified(id) {
      assertId(id, 'receiver.markNotified')
      ctx.locks.assertNotInOnComplete(id)
      const r = await ctx.locks.run(id, async (guard) => {
        const cur = await liveState(ctx.storage, id)
        if (cur.kind !== 'state' || !cur.state.committed) throw notCommitted(cur, id, 'receiver.markNotified')
        if (cur.state.notified) return 'done' as const
        if (guard.lost) return BUSY
        await ctx.storage.markNotified(id)
        return 'done' as const
      })
      if (r === BUSY) throw new UploadBusyError(id, 'lease')
    },

    async pendingNotifications() {
      return (await ctx.storage.list({ committed: true, notified: false })).filter((id) => UUID_LC.test(id))
    },

    
    
    
    
    
    
    
    
    async remove(id) {
      assertId(id, 'receiver.remove')
      ctx.locks.assertNotInOnComplete(id)
      const r = await ctx.locks.run(id, async (guard) => {
        let cur
        try {
          cur = await liveState(ctx.storage, id)
        } catch (e) {
          if (!guard.lost) await ctx.storage.remove(id, null)
          throw e
        }
        if (cur.kind !== 'state') return 'done' as const
        if (guard.lost) return BUSY
        await ctx.storage.remove(id, cur.state.committed ? Date.now() + ctx.tombstoneTtlMs : null)
        return 'done' as const
      })
      if (r === BUSY) throw new UploadBusyError(id, 'lease')
    },

    
    
    
    
    async sweep(now = Date.now()) {
      const cutoff = now - ctx.abandonedAfterMs
      let removed = 0
      const errors: unknown[] = []
      let ids: string[] = []
      try { ids = await ctx.storage.list({ committed: false, touchedBefore: cutoff }) } catch (e) { errors.push(e) }
      for (const id of ids) {
        if (!UUID_LC.test(id)) continue
        try {
          const r = await ctx.locks.run(id, async (guard) => {
            const cur = await liveState(ctx.storage, id)
            if (cur.kind !== 'state' || cur.state.committed || !(cur.state.touchedAt < cutoff) || guard.lost) return false
            await ctx.storage.remove(id, null)
            return true
          })
          if (r === true) removed++
        } catch (e) { errors.push(e) }
      }
      
      
      
      if (typeof ctx.storage.sweep === 'function') {
        const onCommittedUnreadable = (captureId: string, error: Error) => reportError(ctx.onError, error, { piece: 'receiver', captureId })
        try { await ctx.storage.sweep(now, { unreadableOlderThanMs: ctx.tombstoneTtlMs, onCommittedUnreadable }) } catch (e) { errors.push(e) }
      }
      if (errors.length === 1) throw errors[0]
      if (errors.length > 1) throw new AggregateError(errors, `receiver.sweep: ${errors.length} errors; every other capture was swept`)
      return removed
    },
  }
}
