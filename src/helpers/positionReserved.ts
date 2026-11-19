/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { ProtocolConflictError } from '../engine2/conflict'
import type { PositionHolder } from '../engine2/errors'




export async function startOrAsk<T>(
  start: (discardPending: boolean) => Promise<T>,
  ask: (holder: PositionHolder | null) => Promise<boolean>,
): Promise<T | null> {
  try {
    return await start(false)
  } catch (e) {
    const reserved = e instanceof ProtocolConflictError ? e.reason === 'POSITION_RESERVED' : (e as { reason?: unknown })?.reason === 'POSITION_RESERVED'
    if (!reserved) throw e
    const holder = (e as ProtocolConflictError).conflict?.holder ?? null
    
    
    
    
    if (holder?.receivingPackets === true) throw e
    return (await ask(holder)) ? start(true) : null
  }
}
