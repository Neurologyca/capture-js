/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */






import type { Engine2Transport } from '../engine2/transport'
import type { SendOutcome } from '../engine2/stepBatcher'






export function tapTransport(t: Engine2Transport): {
  transport: Engine2Transport; lastFailure(): SendOutcome | null; sentByStep(): Map<number, number>
} {
  let last: SendOutcome | null = null
  const sent = new Map<number, number>()
  const send: Engine2Transport['sendKpnEmo'] = async (up, pm, frames, opts) => {
    const out = await t.sendKpnEmo(up, pm, frames, opts)
    if (out.ok) sent.set(opts.step, (sent.get(opts.step) ?? 0) + frames.length)
    else if (out.kind !== 'cancelled') last = out
    return out
  }
  const transport = new Proxy(t, {
    get(target, prop) {
      if (prop === 'sendKpnEmo') return send
      const v = Reflect.get(target, prop, target)
      return typeof v === 'function' ? v.bind(target) : v
    },
  })
  return { transport, lastFailure: () => { const l = last; last = null; return l }, sentByStep: () => new Map(sent) }
}
