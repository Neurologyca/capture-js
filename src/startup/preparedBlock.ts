/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */



import type { PreparedBlock, PreparedOrigin, PreparedPartUse } from './types'

export interface PreparedPartFacts {
  
  adopted: boolean
  
  stale: boolean
  
  alreadyAdopted: boolean
}

export interface PreparedBlockInput {
  
  
  loan: { prepareId: string | null; origin?: { face: PreparedOrigin | null; speech: PreparedOrigin | null } | null } | null
  
  
  requested: { face: boolean; speech: boolean }
  face: PreparedPartFacts
  speech: PreparedPartFacts
  
  
  faceReloaded?: boolean
}


function partUse(requested: boolean, f: PreparedPartFacts): PreparedPartUse {
  if (!requested) return 'not-prepared'
  if (f.adopted) return 'adopted'
  if (f.stale) return 'stale'
  return 'unused'
}

 
export function preparedBlockOf(input: PreparedBlockInput): PreparedBlock | null {
  if (input.loan === null) return null
  return {
    prepareId: input.loan.prepareId,
    level: 'memory',
    face: partUse(input.requested.face, input.face),
    speech: partUse(input.requested.speech, input.speech),
    ...(input.loan.origin ? { origin: { face: input.loan.origin.face, speech: input.loan.origin.speech } } : {}),
    ...(input.faceReloaded === true ? { faceReloaded: true } : {}),
  }
}
