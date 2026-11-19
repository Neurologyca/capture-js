/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
export interface NarrativeInput {
  voice?: string
  depth?: string
  language?: string
}

export type NarrativeValidation =
  | { ok: true }
  | { ok: false; field: string; got: string; allowed: string[] }



const ALLOWED_VOICE: readonly string[] = ['second', 'third']
const ALLOWED_DEPTH: readonly string[] = ['standard', 'professional']








export function validateNarrative(n: NarrativeInput): NarrativeValidation {
  if (n.voice !== undefined && !ALLOWED_VOICE.includes(n.voice)) {
    return { ok: false, field: 'voice', got: n.voice, allowed: [...ALLOWED_VOICE] }
  }
  if (n.depth !== undefined && !ALLOWED_DEPTH.includes(n.depth)) {
    return { ok: false, field: 'depth', got: n.depth, allowed: [...ALLOWED_DEPTH] }
  }
  return { ok: true }
}






export const DEFAULT_NARRATIVE = { voice: 'third', depth: 'professional', language: 'en' } as const
