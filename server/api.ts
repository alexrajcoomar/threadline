import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DraftEvent } from '../src/types'
import { detectProvider } from './ai.ts'
import { AiError, wakeProviders } from './providers.ts'
import { createQueue } from './queue.ts'
import { propose } from './replies.ts'
import { change, prepare, verify } from './service.ts'

const LIMIT = 512000
const enqueue = createQueue()

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > LIMIT) throw new Error('This selection is too large. Shorten it and try again.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** Only errors written for people reach the screen. Anything else is replaced. */
const readable = (e: unknown) =>
  e instanceof AiError
    ? { kind: e.kind, message: e.message }
    : { kind: 'failed', message: 'The local AI service could not finish this. Try again.' }

/** The local API behind the app. Drafts wait in one line and report each step as it happens. */
export async function handle(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  const send = (data: unknown, status = 200) => {
    res.setHeader('Content-Type', 'application/json')
    res.statusCode = status
    res.end(JSON.stringify(data))
  }
  if (req.url === '/status' && req.method === 'GET') return send(await detectProvider())
  const site = req.headers['sec-fetch-site']
  let sameOrigin = site === 'same-origin' || site === 'none'
  if (!sameOrigin && !site) {
    try {
      sameOrigin = !!req.headers.origin && new URL(req.headers.origin).host === req.headers.host
    } catch {
      // A malformed Origin is not ours.
    }
  }
  if (
    req.method !== 'POST' ||
    !sameOrigin ||
    !req.headers['content-type']?.startsWith('application/json')
  )
    return send({ error: 'Use the local application.' }, 403)

  // Closing the page or pressing Stop ends the running call instead of leaving it behind.
  const stop = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) stop.abort()
  })
  try {
    const input = await body(req)
    if (req.url === '/retry') {
      wakeProviders()
      return send(await detectProvider())
    }
    if (req.url === '/reply')
      return send(
        await enqueue(() =>
          propose(input.reply, input.items, input.today, { signal: stop.signal }),
        ),
      )
    if (req.url === '/verify')
      return send(
        await enqueue(() =>
          verify(input.group, input.draft, { signal: stop.signal, request: input.request }),
        ),
      )
    if (req.url === '/prepare' || req.url === '/change') {
      res.setHeader('Content-Type', 'application/x-ndjson')
      const emit = (event: DraftEvent) => void res.write(JSON.stringify(event) + '\n')
      const ahead = (n: number) => emit({ type: 'queued', ahead: n })
      const opts = { signal: stop.signal, emit }
      try {
        if (req.url === '/change')
          emit({
            type: 'revised',
            result: await enqueue(
              () => change(input.group, input.draft, input.request, opts),
              ahead,
            ),
          })
        else
          emit({
            type: 'result',
            result: await enqueue(
              () => prepare(input.group, { ...opts, from: input.from, request: input.request }),
              ahead,
            ),
          })
      } catch (e) {
        emit({ type: 'error', ...readable(e) })
      }
      return res.end()
    }
    send({ error: 'Unknown operation.' }, 404)
  } catch (e) {
    const { kind, message } = readable(e)
    send({ error: message, kind }, 502)
  }
}
