/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { TaxonomyInvalidError } from './errors'
import type { Taxonomy2 } from './types'















export function validateTaxonomy(tx: Taxonomy2): void {
  
  
  
  if (tx.situationId && !tx.hciId) {
    throw new TaxonomyInvalidError(
      'situationId requires hciId: a situation belongs to a CHCI, and the interpretation service gives it priority over the CHCI',
    )
  }
}
