/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */


export function trimTrailingSlashes(s: string): string {
  let end = s.length
  while (end > 0 && s.charCodeAt(end - 1) === 0x2f) end--
  return end === s.length ? s : s.slice(0, end)
}
