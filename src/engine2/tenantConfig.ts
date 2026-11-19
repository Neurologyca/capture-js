/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { TranscribeConfig } from '../stt'
import type { Taxonomy2 } from './types'







export interface TenantConfig {
  
  engineBaseUrl: string
  taxonomy: {
    contextId: string
    hciId?: string
    situationId?: string
    
    
    
    subcontextByMechanic?: Record<string, string>
    
    subcontextId?: string
  }
  batchMs?: number
  fps?: number
  transcribe?: TranscribeConfig | false
  
  
  
  
  transcribeSteps?: string[]
}















const FORBIDDEN_FRAGMENTS = [
  'secret', 'apikey', 'securitykey', 'token', 'password', 'credential', 'privatekey', 'passwd', 'bearer',
]
const normalizeKey = (key: string): string => key.toLowerCase().replace(/[_-]/g, '')






const JWT_LIKE = /^ey[A-Za-z0-9_-]+\./





export function defineTenantConfig(config: TenantConfig): TenantConfig {
  
  
  
  const scan = (node: unknown, path: string[]): void => {
    if (typeof node === 'string') {
      if (JWT_LIKE.test(node)) {
        throw new Error(
          `neuro tenant config: "${path.join('.')}" looks like a JWT — it ships to the browser and would be ` +
          'public. Keep credentials in the backend environment and mint tokens there.',
        )
      }
      return
    }
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const where = [...path, key]
      const normalized = normalizeKey(key)
      if (FORBIDDEN_FRAGMENTS.some((f) => normalized.includes(f))) {
        throw new Error(
          `neuro tenant config: "${where.join('.')}" must never live in this file — it ships to the browser ` +
          'and would be public. Keep credentials in the backend environment and mint tokens there.',
        )
      }
      scan(value, where)
    }
  }
  scan(config, [])
  if (!config.engineBaseUrl) throw new Error('neuro tenant config: engineBaseUrl is required')
  if (!config.taxonomy?.contextId) throw new Error('neuro tenant config: taxonomy.contextId is required')
  return config
}




export function resolveTaxonomy(config: TenantConfig, mechanicName?: string): Taxonomy2 {
  const t = config.taxonomy
  const subcontextId = (mechanicName ? t.subcontextByMechanic?.[mechanicName] : undefined) ?? t.subcontextId
  const out: Taxonomy2 = { contextId: t.contextId }
  if (subcontextId) out.subcontextId = subcontextId
  if (t.hciId) out.hciId = t.hciId
  if (t.situationId) out.situationId = t.situationId
  return out
}
