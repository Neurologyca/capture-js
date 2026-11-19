/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */




import { UnknownOptionError } from './engine2/errors'

const VALID: readonly RequestCredentials[] = ['omit', 'same-origin', 'include']



export function assertCredentialsOption(value: unknown, where: string): asserts value is RequestCredentials | undefined {
  if (value === undefined || (typeof value === 'string' && (VALID as readonly string[]).includes(value))) return
  
  
  const shown = typeof value === 'string' && /^[A-Za-z-]{1,20}$/.test(value) ? JSON.stringify(value)
    : value === null ? 'null' : `a value of type ${typeof value}`
  throw new UnknownOptionError(
    `${where}: credentials must be 'omit', 'same-origin' or 'include' (got ${shown}). It is the fetch credentials ` +
      'mode, not a secret: the Engine\'s credential never goes in the browser.',
  )
}


export const credentialsInit = (c: RequestCredentials | undefined): { credentials?: RequestCredentials } =>
  (c === undefined ? {} : { credentials: c })
