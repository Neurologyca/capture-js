/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { UnknownOptionError } from './errors'





export function assertDiscardPendingOption(v: unknown, where: string): void {
  if (v !== undefined && typeof v !== 'boolean') {
    throw new UnknownOptionError(`${where}: discardPending must be a boolean (got ${JSON.stringify(v)}). Pass true only after the person confirmed discarding the attempt that holds the position.`)
  }
}
