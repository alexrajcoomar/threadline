import type { Chase, Draft, DraftEvent, DraftResult, Finding, Revision } from './types'

export class ServiceError extends Error {
  kind: string
  constructor(message: string, kind = 'failed') {
    super(message)
    this.kind = kind
  }
}
const OFFLINE = 'The local AI service is not running. Restart it with npm start.'
const headers = { 'Content-Type': 'application/json' }

export async function api<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(
    '/api/' + path,
    data === undefined ? {} : { method: 'POST', headers, body: JSON.stringify(data), signal },
  ).catch((e) => {
    throw signal?.aborted ? e : new ServiceError(OFFLINE, 'offline')
  })
  if (!response.headers.get('Content-Type')?.includes('application/json'))
    throw new ServiceError(OFFLINE, 'offline')
  const json = await response.json()
  if (!response.ok) throw new ServiceError(json.error || 'That did not work. Try again.', json.kind)
  return json
}

/** Start a job on the server, hear about each step, and get what it ends with. */
async function stream<T>(
  path: string,
  data: unknown,
  onEvent: (event: DraftEvent) => void,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    signal,
  }).catch((e) => {
    throw signal.aborted ? e : new ServiceError(OFFLINE, 'offline')
  })
  if (!response.body || !response.headers.get('Content-Type')?.includes('ndjson'))
    throw new ServiceError(OFFLINE, 'offline')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  for (;;) {
    const { value, done } = await reader.read()
    pending += value ?? ''
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line) as DraftEvent
      if (event.type === 'result' || event.type === 'revised') return event.result as T
      if (event.type === 'error') throw new ServiceError(event.message, event.kind)
      onEvent(event)
    }
    if (done) throw new ServiceError('It stopped before it was finished. Try again.')
  }
}
export const prepareDraft = (
  group: Chase,
  onEvent: (event: DraftEvent) => void,
  signal: AbortSignal,
  from?: { draft: Draft; findings: Finding[] },
  /** Earlier changes the manager asked for, so that a correction does not undo them. */
  request?: string,
) => stream<DraftResult>('prepare', { group, from, request }, onEvent, signal)
/** Ask for a change to a letter in the manager's own words. */
export const changeDraft = (
  group: Chase,
  draft: Draft,
  request: string,
  onEvent: (event: DraftEvent) => void,
  signal: AbortSignal,
) => stream<Revision>('change', { group, draft, request }, onEvent, signal)
