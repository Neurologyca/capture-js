/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { errorResponse } from '../httpCommon'
import { verifyProcessorSignature, type NonceStore, type ProcessorPurpose } from './signature'





export const PROCESSOR_SECRET_MIN = 32

export function assertProcessorSecret(secret: unknown, who: string): asserts secret is string {
  if (typeof secret !== 'string' || secret.length < PROCESSOR_SECRET_MIN) {
    throw new TypeError(`${who} requires opts.secret, the secret shared with the processor, of at least ${PROCESSOR_SECRET_MIN} characters`)
  }
}






export async function verifyOrFail(
  headers: Headers, rawBody: Uint8Array, secret: string, nonces: NonceStore, purpose: ProcessorPurpose,
  report: (error: unknown) => void = () => undefined,
): Promise<Response | null> {
  let v: Awaited<ReturnType<typeof verifyProcessorSignature>>
  try {
    v = await verifyProcessorSignature(headers, rawBody, secret, nonces, Date.now(), purpose)
  } catch (e) {
    report(e)
    return errorResponse(500, 'E_INTERNAL', 'signature verification failed; retry later')
  }
  if (!v.ok) return errorResponse(401, 'E_UNAUTHORIZED', `bad processor signature: ${v.reason}`)
  return null
}
