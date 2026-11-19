/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import { protocolError } from './errors'
import type { ProtocolError, ProtocolWarningEvent } from './types'








export function inspectMetadata(metadata: unknown): { errors: ProtocolError[]; warnings: ProtocolWarningEvent[] } {
  const errors: ProtocolError[] = []
  const warnings: ProtocolWarningEvent[] = []
  const m = (metadata && typeof metadata === 'object' ? metadata : null) as Record<string, unknown> | null
  if (!m) return { errors, warnings }

  const kpi = m.kpi_source
  if (kpi === 'frames_discarded') {
    
    
    errors.push(protocolError('E_FRAMES_DISCARDED', 'the interpretation service discarded every frame we sent (kpi_source=frames_discarded)'))
  } else if (kpi === 'aggregate_only') {
    warnings.push({ code: 'kpi.aggregate_only', message: 'the analysis used aggregates only — no frames reached the interpretation service' })
  }

  const target = m.target_source
  if (target === 'auto_matched' || target === 'auto_generated') {
    warnings.push({
      code: 'target.inferred',
      message: `the target was resolved as ${String(target)}, not from the declared taxonomy (expected "explicit"). ` +
        'Check that POST /context ran before the first frame.',
    })
  }

  
  
  if ('contract_version' in m && m.contract_version !== 2) {
    warnings.push({ code: 'contract.version', message: `contract_version=${String(m.contract_version)} (expected 2)` })
  }

  
  const coverage = m.hci_coverage as { missing?: unknown } | undefined
  if (coverage && Array.isArray(coverage.missing) && coverage.missing.length > 0) {
    warnings.push({
      code: 'hci.coverage',
      message: `the interpretation service was missing ${coverage.missing.length} HCI(s): ${coverage.missing.join(', ')}`,
    })
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  if (m.status === 'failed') {
    errors.push(protocolError(
      'E_ANALYSIS_FAILED',
      'the analysis came back with status="failed": the synthesis node did not run, so the ' +
      'interpretation is a placeholder and must not be shown as a result. The payload\'s own root ' +
      '`warnings` field carries the reason.',
    ))
  } else if (m.status === 'degraded') {
    warnings.push({
      code: 'analysis.degraded',
      message: 'the analysis is degraded: an enrichment node failed and the narrative was built on ' +
        'partial inputs. The payload\'s own root `warnings` field carries which one.',
    })
  }

  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  if (m.audience_requested != null && m.audience_applied == null) {
    warnings.push({
      code: 'audience.not-applied',
      message: `audience "${String(m.audience_requested)}" was requested (per the Engine's own echo, ` +
        'audience_requested) and audience_applied came back null: there is no reliable evidence of ' +
        'which audience was actually used (this field has so far always come back null, so this is ' +
        'reported as missing evidence, not as a confirmed fallback). The ' +
        'audience labels are per-tenant, and the Engine exposes no route to discover them.',
    })
  }

  return { errors, warnings }
}
