/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */











const MAX_BUFFER_BYTES = 16 * 1024 * 1024 

export async function consumeSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  
  
  
  let parts: string[] = []
  let held = 0
  let last = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const piece = decoder.decode(value, { stream: true }).replace(/\r/g, '')
      if (!(last + piece).includes('\n\n')) {
        if (piece) { parts.push(piece); held += piece.length; last = piece[piece.length - 1] }
      } else {
        let buf = parts.join('') + piece
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2)
          let ev = 'message'; const dataLines: string[] = []
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim()
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
          }
          if (!dataLines.length) continue
          let data: unknown = dataLines.join('\n')
          try { data = JSON.parse(data as string) } catch {   }
          onEvent(ev, data)
        }
        parts = buf ? [buf] : []
        held = buf.length
        last = buf ? buf[buf.length - 1] : ''
      }
      if (held > MAX_BUFFER_BYTES) throw new Error('SSE buffer exceeded max size without a frame boundary')
    }
  } finally {
    try { reader.releaseLock() } catch {   }
  }
}
