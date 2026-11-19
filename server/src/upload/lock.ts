/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { UploadLease, UploadStorage } from './storage'








export class UploadBusyError extends Error {
  readonly code = 'E_BUSY' as const
  constructor(readonly captureId: string, readonly reason: 'lease' | 'reentrant' | 'timeout') {
    super(reason === 'reentrant'
      
      
      ? `upload ${captureId}: its onComplete is running in this process; notify, markNotified and remove of this capture are refused until it ends — retry later`
      : reason === 'timeout'
        
        
        ? `upload ${captureId}: its lock was not free within the wait bound; retry later`
        : `upload ${captureId}: another process holds its lease; retry later`)
    this.name = 'UploadBusyError'
    Object.setPrototypeOf(this, UploadBusyError.prototype)
  }
}




export function isUploadBusy(e: unknown): boolean {
  if (e instanceof UploadBusyError) return true
  const x = e as { name?: unknown; code?: unknown } | null
  return x !== null && typeof x === 'object' && x.name === 'UploadBusyError' && x.code === 'E_BUSY'
}





export const LOCK_WAIT_MS = 45_000

export const BUSY: unique symbol = Symbol('upload-busy')
const TIMED_OUT: unique symbol = Symbol('lock-wait-timed-out')





export interface LeaseGuard {
  readonly lost: boolean
  
  
  
  
  hold(p: Promise<unknown>): void
}

export interface CaptureLocks {
  
  
  
  
  
  run<T>(captureId: string, fn: (guard: LeaseGuard) => Promise<T>): Promise<T | typeof BUSY>
  
  
  withinOnComplete<T>(captureId: string, cb: () => T | Promise<T>): Promise<T>
  assertNotInOnComplete(captureId: string): void      
  isInOnComplete(captureId: string): boolean
}

export function createCaptureLocks(
  storage: Pick<UploadStorage, 'lease'>, leaseMs: number, lockWaitMs: number = LOCK_WAIT_MS,
): CaptureLocks {
  if (typeof leaseMs !== 'number' || !Number.isFinite(leaseMs) || leaseMs <= 0) {
    throw new RangeError(`createCaptureLocks: leaseMs must be a positive finite number of milliseconds, got ${String(leaseMs)}`)
  }
  if (typeof lockWaitMs !== 'number' || !Number.isFinite(lockWaitMs) || lockWaitMs <= 0) {
    throw new RangeError(`createCaptureLocks: lockWaitMs must be a positive finite number of milliseconds, got ${String(lockWaitMs)}`)
  }
  const tails = new Map<string, Promise<void>>()
  const inOnComplete = new Set<string>()

  
  
  function lockLocal(id: string, deadline: number): Promise<(() => void) | null> {
    const prev = tails.get(id) ?? Promise.resolve()
    let release!: () => void
    const mine = new Promise<void>((r) => { release = r })
    const tail = prev.then(() => mine)
    tails.set(id, tail)
    const unlock = () => {
      release()
      if (tails.get(id) === tail) tails.delete(id)
    }
    return new Promise((resolve) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        void prev.then(unlock)
        resolve(null)
      }, Math.max(0, deadline - Date.now()))
      void prev.then(() => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(unlock)
      })
    })
  }

  
  function settledOrDeadline(p: Promise<void>, deadline: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const t = setTimeout(resolve, Math.max(0, deadline - Date.now()))
      p.then(() => { clearTimeout(t); resolve() }, () => { clearTimeout(t); resolve() })
    })
  }

  
  
  async function underLease<T>(
    lease: UploadLease, askedAt: number, fn: (guard: LeaseGuard) => Promise<T>, unlock: () => void,
  ): Promise<T> {
    
    
    let validUntil = askedAt + leaseMs
    let lost = false
    let inFlight: Promise<void> | null = null
    const holds: Promise<unknown>[] = []
    const markLost = () => { lost = true; clearInterval(timer) }       
    const isLost = () => { if (!lost && Date.now() >= validUntil) markLost(); return lost }
    const guard: LeaseGuard = {
      get lost() { return isLost() },
      hold(p) { holds.push(Promise.resolve(p).then(() => undefined, () => undefined)) },
    }
    
    
    const timer = setInterval(() => {
      if (isLost() || inFlight !== null) return
      const startedAt = Date.now()
      
      inFlight = Promise.resolve().then(() => lease.renew(leaseMs)).then(
        (ok) => { if (ok !== true || isLost()) markLost(); else validUntil = startedAt + leaseMs },
        () => { markLost() },
      ).finally(() => { inFlight = null })
    }, Math.max(1, Math.floor(leaseMs / 3)))
    const finish = async () => {
      try {
        clearInterval(timer)
        
        
        
        if (inFlight !== null && !isLost()) await settledOrDeadline(inFlight, validUntil)
        
        
        
        await settledOrDeadline(Promise.resolve().then(() => lease.release()), Date.now() + lockWaitMs)
      } finally {
        unlock()
      }
    }
    try {
      return await fn(guard)
    } finally {
      if (holds.length === 0) await finish()
      else void Promise.all(holds).then(finish).catch(() => undefined)
    }
  }

  
  function beforeDeadline<T>(p: Promise<T>, deadline: number): Promise<T | typeof TIMED_OUT> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve(TIMED_OUT), Math.max(0, deadline - Date.now()))
      p.then((v) => { clearTimeout(t); resolve(v) }, (e: unknown) => { clearTimeout(t); reject(e) })
    })
  }

  return {
    async run<T>(id: string, fn: (guard: LeaseGuard) => Promise<T>): Promise<T | typeof BUSY> {
      const deadline = Date.now() + lockWaitMs
      const unlock = await lockLocal(id, deadline)
      if (unlock === null) throw new UploadBusyError(id, 'timeout')
      let handedOver = false
      try {
        const askedAt = Date.now()
        const asked = Promise.resolve().then(() => storage.lease(id, leaseMs))
        const lease = await beforeDeadline(asked, deadline)
        if (lease === TIMED_OUT) {
          
          asked.then((l) => { if (l) void Promise.resolve().then(() => l.release()).catch(() => undefined) }, () => undefined)
          throw new UploadBusyError(id, 'timeout')
        }
        if (lease === null) return BUSY
        handedOver = true
        return await underLease(lease, askedAt, fn, unlock)
      } catch (e) {
        if (isUploadBusy(e) && !(e instanceof UploadBusyError)) throw new UploadBusyError(id, 'timeout')
        throw e
      } finally {
        if (!handedOver) unlock()
      }
    },
    async withinOnComplete<T>(id: string, cb: () => T | Promise<T>): Promise<T> {
      if (inOnComplete.has(id)) throw new UploadBusyError(id, 'reentrant')
      inOnComplete.add(id)
      try {
        return await cb()
      } finally {
        inOnComplete.delete(id)
      }
    },
    
    
    assertNotInOnComplete(id) {
      if (inOnComplete.has(id)) throw new UploadBusyError(id, 'reentrant')
    },
    isInOnComplete(id) {
      return inOnComplete.has(id)
    },
  }
}
