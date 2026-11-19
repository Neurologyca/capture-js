/* SPDX-License-Identifier: LicenseRef-Neurologyca-SDK-1.0 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'







export function toNodeListener(
  handler: (req: Request) => Promise<Response>,
): (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void {
  if (typeof handler !== 'function') {
    throw new TypeError('toNodeListener(handler): handler must be a function (req: Request) => Promise<Response>')
  }
  
  
  return (req, res, next) => {
    serve(handler, req, res, next).catch(() => { if (!res.destroyed) res.destroy() })
  }
}

const HOST = /^[A-Za-z0-9.\-:[\]]+$/

async function serve(
  handler: (req: Request) => Promise<Response>,
  req: IncomingMessage,
  res: ServerResponse,
  next?: (err?: unknown) => void,
): Promise<void> {
  
  
  if (req.readableEnded || (req as IncomingMessage & { body?: unknown }).body !== undefined) {
    sendError(res, 500, 'E_BODY_CONSUMED',
      'The request body was already consumed by a body parser (express.json(), NestJS bodyParser, …) before this ' +
      'handler ran. Mount this listener BEFORE the body parser, or create the NestJS app with bodyParser: false.')
    return
  }
  const ctrl = new AbortController()
  
  
  res.on('close', () => { if (!res.writableFinished) ctrl.abort() })
  
  
  
  
  res.on('finish', () => {
    if (!req.readableEnded) {
      req.removeAllListeners('data')
      req.resume()
    }
  })

  
  const encrypted = (req.socket as { encrypted?: boolean }).encrypted === true
  const rawHost = req.headers.host
  
  const target = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/'
  if (rawHost !== undefined && !HOST.test(rawHost)) {
    sendError(res, 400, 'E_BAD_REQUEST', 'invalid Host header')
    return
  }
  
  if (!target.startsWith('/')) {
    sendError(res, 400, 'E_BAD_REQUEST', 'the request-target must be a path')
    return
  }
  
  const url = `${encrypted ? 'https' : 'http'}://${rawHost ?? 'localhost'}${target}`

  const fail = (e: unknown): void => {
    
    
    if (ctrl.signal.aborted) return
    if (next) { next(e); return }
    if (!res.headersSent) sendError(res, 500, 'E_INTERNAL', 'internal error')
    else res.destroy()
  }

  let response: Response
  try {
    response = await handler(toRequest(req, url, ctrl.signal))
  } catch (e) {
    fail(e)
    return
  }
  
  
  if (ctrl.signal.aborted || res.destroyed) {
    void response.body?.cancel().catch(() => undefined)
    return
  }

  const headers: Record<string, string | string[]> = {}
  response.headers.forEach((value, name) => { if (name !== 'set-cookie') headers[name] = value })
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) headers['set-cookie'] = cookies
  
  
  
  try {
    res.writeHead(response.status, headers)
    if (response.body === null || req.method === 'HEAD') {
      
      void response.body?.cancel().catch(() => undefined)
      res.end()
      return
    }
    res.flushHeaders()
  } catch (e) {
    void response.body?.cancel().catch(() => undefined)
    if (next) { next(e); return }
    if (!res.headersSent) {
      
      
      
      for (const h of res.getHeaderNames()) res.removeHeader(h)
      sendError(res, 500, 'E_INTERNAL', 'internal error')
    } else res.destroy()
    return
  }
  const body = Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>)
  body.on('error', (e) => res.destroy(e))
  res.on('close', () => { if (!res.writableFinished) body.destroy() })
  body.pipe(res)
}

function toRequest(req: IncomingMessage, url: string, signal: AbortSignal): Request {
  const headers = new Headers()
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i]
    if (name.startsWith(':')) continue                 
    headers.append(name, req.rawHeaders[i + 1])
  }
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  const init: RequestInit & { duplex?: 'half' } = { method, headers, signal }
  if (hasBody) {
    init.body = Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>
    init.duplex = 'half'
  }
  return new Request(url, init)
}

function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: { code, message } }))
}
