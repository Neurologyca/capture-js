/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */





const TOKEN = String.raw`[A-Za-z0-9!#$%&'*+.^_\`|~-]+`
const QUOTED = String.raw`"[ !#-\[\]-~]*"`
export const MIME_TYPE = new RegExp(
  String.raw`^(?:video|audio)/${TOKEN}(?:[ \t]*;[ \t]*${TOKEN}=(?:${TOKEN}(?:,[ \t]*${TOKEN})*|${QUOTED}))*$`,
)
export const MIME_TYPE_MAX = 255

export function isRecordingMimeType(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MIME_TYPE_MAX && MIME_TYPE.test(v)
}
