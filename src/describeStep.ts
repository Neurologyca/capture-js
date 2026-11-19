/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */








import type { PlanStep, StepPhase } from './engine2/types'

export interface StepFacts {
  order: number
  type: string
  optional: boolean | null
  expectsSpeech: PlanStep['expectsSpeech']   
  minSeconds: number | null                
  maxSeconds: number | null                
  responseClock: 'paused' | 'running' | (string & {}) | null   
  deliveryMode: string | null              
  
  
  text: { mediaPid: string | null; lang: string; value: string } | null
  
  texts: Array<{ mediaPid: string | null; body: Record<string, string> }>
  
  assets: Array<{ mediaPid: string | null; kind: string; location: string }>
  phases: StepPhase[]
  rounds: number | null
  
  
  
  
  bands: ReadonlyArray<{ toSeconds: number; colour: string }> | null
  
  
  unknown: Array<'duration' | 'text' | 'responseClock' | 'bands'>
}

const pidOf = (pid: unknown): string | null => (typeof pid === 'string' && pid !== '' ? pid : null)


function readable(body: unknown): Record<string, string> | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null
  const out: Record<string, string> = {}
  for (const [tag, v] of Object.entries(body as Record<string, unknown>)) if (typeof v === 'string' && v.trim() !== '') out[tag] = v
  return Object.keys(out).length > 0 ? out : null
}





function firstText(texts: StepFacts['texts'], lang: string | undefined): StepFacts['text'] {
  const wanted = [lang, lang?.split('-')[0], 'en'].filter((l): l is string => !!l)
  for (const tag of wanted) {
    for (const t of texts) if (tag in t.body) return { mediaPid: t.mediaPid, lang: tag, value: t.body[tag] }
  }
  const t = texts[0]
  if (!t) return null
  const [tag, value] = Object.entries(t.body)[0]
  return { mediaPid: t.mediaPid, lang: tag, value }
}



function bandsOf(arc: unknown): { bands: StepFacts['bands']; absent: boolean } {
  if (arc === undefined || arc === null) return { bands: null, absent: true }
  const bands: Array<{ toSeconds: number; colour: string }> = []
  if (Array.isArray(arc)) {
    for (const e of arc as unknown[]) {
      if (e === null || typeof e !== 'object') continue
      const { to, colour } = e as Record<string, unknown>
      if (typeof to === 'number' && Number.isFinite(to) && to > 0 && typeof colour === 'string' && colour.trim() !== '') {
        bands.push({ toSeconds: to, colour })
      }
    }
  }
  return { bands: bands.length > 0 ? bands : null, absent: false }
}

const isHttp = (location: string | null): location is string => {
  if (location === null) return false
  try {
    const p = new URL(location).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

export function describeStep(step: PlanStep, opts: { lang?: string } = {}): StepFacts {
  const texts: StepFacts['texts'] = []
  const assets: StepFacts['assets'] = []
  for (const m of step.media) {
    const body = readable(m.body)
    if (body) texts.push({ mediaPid: pidOf(m.pid), body })
    if (isHttp(m.location)) assets.push({ mediaPid: pidOf(m.pid), kind: m.kind, location: m.location })
  }
  const clock = step.delivery?.response_clock
  const mode = step.delivery?.mode
  const responseClock = typeof clock === 'string' && clock !== '' ? clock : null
  const arc = bandsOf(step.delivery?.arc)
  const unknown: StepFacts['unknown'] = []
  if (step.minTimeSeconds === null && step.maxTimeSeconds === null) unknown.push('duration')
  if (texts.length === 0) unknown.push('text')
  if (responseClock === null) unknown.push('responseClock')
  if (arc.bands === null && !arc.absent) unknown.push('bands')
  const expectsSpeech = step.expectsSpeech ?? null
  return {
    order: step.order,
    type: step.type,
    optional: step.optional,
    expectsSpeech,
    minSeconds: step.minTimeSeconds,
    maxSeconds: step.maxTimeSeconds,
    responseClock,
    deliveryMode: typeof mode === 'string' && mode !== '' ? mode : null,
    text: firstText(texts, opts.lang),
    texts,
    assets,
    phases: step.phases.map((p) => ({ ...p })),
    rounds: step.rounds,
    bands: arc.bands,
    unknown,
  }
}
