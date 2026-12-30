import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { beforeEach } from 'node:test'
import { childEnv } from '../server/env'
import {
  AiError,
  detectProvider,
  resetProviders,
  runStructured,
  type CallMeta,
} from '../server/providers'

// Every reply here comes from a local server that stands in for xAI. Nothing leaves this computer.
const KEY = 'xai-test-key-never-show'
const schema = { type: 'object', properties: { subject: { type: 'string' } } }
type Hit = { url: string; headers: IncomingHttpHeaders; body: any }
type Reply = { status?: number; headers?: Record<string, string>; body?: unknown; hang?: boolean }

const xai = async (
  reply: (hit: number) => Reply,
  work: (env: NodeJS.ProcessEnv, hits: Hit[]) => Promise<void>,
) => {
  const hits: Hit[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    hits.push({ url: req.url!, headers: req.headers, body: JSON.parse(raw) })
    const { status = 200, headers = {}, body, hang } = reply(hits.length)
    if (hang) return
    res.writeHead(status, headers)
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    await work(
      {
        PATH: '/nowhere',
        THREADLINE_AI_PROVIDER: 'xai',
        XAI_API_KEY: KEY,
        THREADLINE_XAI_URL: url,
      },
      hits,
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
const says = (text: string) => ({
  model: 'grok-4.5',
  status: 'completed',
  output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
  ],
  usage: { output_tokens: 40, output_tokens_details: { reasoning_tokens: 25 } },
})
const ok = { body: says('{"subject":"ok"}') }
const failure = (env: NodeJS.ProcessEnv, ctx = {}) =>
  runStructured('x', {}, schema, env, ctx).then(
    () => assert.fail('should have failed'),
    (e: AiError) => e,
  )
beforeEach(resetProviders)

test('an xAI key returns structured output, labelled as a stand-in', async () => {
  await xai(
    () => ok,
    async (env, hits) => {
      const metas: CallMeta[] = []
      const ctx = { onCall: (m: CallMeta) => metas.push(m) }
      const answer = await runStructured('Write.', { a: 1 }, schema, env, ctx)
      assert.deepEqual(answer, { subject: 'ok' })
      const [{ url, headers, body }] = hits
      assert.equal(url, '/v1/responses')
      assert.equal(headers.authorization, `Bearer ${KEY}`)
      assert.ok(!(url + JSON.stringify(body)).includes(KEY), 'the key was sent outside its header')
      assert.deepEqual(body.text.format, { type: 'json_schema', name: 'answer', schema })
      assert.equal(body.model, 'grok-4.5')
      assert.equal(body.store, false)
      assert.equal(body.input[0].content, 'Write.')
      assert.equal(metas[0].provider, 'xai')
      assert.equal(metas[0].label, 'Test stand-in for xAI')
      assert.equal(metas[0].model, 'no model')
      assert.deepEqual(metas[0].tokens, { out: 40, thinking: 25 })
    },
  )
})
test('the audit uses its own xAI model, and .env can choose another', async () => {
  await xai(
    () => ok,
    async (env, hits) => {
      await runStructured('x', {}, schema, env, { job: 'audit' })
      await runStructured('x', {}, schema, { ...env, THREADLINE_XAI_MODEL: 'grok-4.7' })
      assert.deepEqual(
        hits.map((h) => h.body.model),
        ['grok-4.6', 'grok-4.7'],
      )
    },
  )
})
test('each xAI failure says what happened, and never repeats the key', async () => {
  const error = (message: string) => ({ error: { message: `${message} ${KEY}` } })
  for (const [reply, kind, words] of [
    [{ status: 401, body: error('Unauthorized') }, 'signed-out', /did not accept the key/],
    [{ status: 403, body: error('No permission') }, 'signed-out', /did not accept the key/],
    [{ status: 400, body: error('Incorrect API key') }, 'signed-out', /did not accept the key/],
    [{ status: 402, body: '' }, 'limit', /no credit left/],
    [{ status: 403, body: error('Used all available credits') }, 'limit', /no credit left/],
    [{ status: 429, body: error('Monthly spending limit') }, 'limit', /no credit left/],
    [{ status: 429, body: error('Too many requests') }, 'limit', /usage limit is reached/],
    [
      { status: 429, headers: { 'retry-after': '90' }, body: error('Add credits for more') },
      'limit',
      /usage limit is reached/,
    ],
    [{ status: 404, body: error('No such model') }, 'not-installed', /does not offer grok-4.5/],
    [{ status: 422, body: error('Bad field') }, 'failed', /HTTP 422/],
    [{ status: 503, body: 'down' }, 'failed', /busy right now/],
    [{ body: 'not json' }, 'bad-output', /not a usable letter/],
    [{ body: says('Sure! Here it is') }, 'bad-output', /not a usable letter/],
    [{ body: { output: [] } }, 'bad-output', /not a usable letter/],
    [{ hang: true }, 'timeout', /did not answer within/],
  ] as const) {
    resetProviders()
    await xai(
      () => reply,
      async (env, hits) => {
        const e = await failure({ ...env, THREADLINE_AI_TIMEOUT_MS: '400' })
        assert.equal(e.kind, kind, words.source)
        assert.match(e.message, words)
        assert.equal(hits.length, 1)
        const shown = e.message + e.detail + JSON.stringify(await detectProvider(env))
        assert.ok(!shown.includes(KEY), 'the key was repeated')
      },
    )
  }
})
test('with xAI chosen, a missing key or a network that is down is named', async () => {
  const chosen = { PATH: '/nowhere', THREADLINE_AI_PROVIDER: 'xai' }
  const missing = await failure(chosen)
  assert.equal(missing.kind, 'offline')
  assert.match(missing.message, /no XAI_API_KEY in \.env/)
  // Nothing listens on this port once its server has closed.
  let gone: NodeJS.ProcessEnv = {}
  await xai(
    () => ok,
    async (env) => void (gone = env),
  )
  const down = await failure(gone)
  assert.equal(down.kind, 'offline')
  assert.match(down.message, /Could not reach xAI/)
})
test('a refused key or an empty account rests instead of being asked again', async () => {
  for (const [reply, words] of [
    [{ status: 401, body: '' }, /key was not accepted.*console\.x\.ai/],
    [{ status: 402, body: '' }, /no credit left.*Try again/],
  ] as const) {
    resetProviders()
    await xai(
      () => reply,
      async (env, hits) => {
        await failure(env)
        assert.match((await failure(env)).message, words)
        assert.equal(hits.length, 1)
      },
    )
  }
})
test('a short wait that xAI asks for is kept, once', async () => {
  await xai(
    (hit) => (hit === 1 ? { status: 429, headers: { 'retry-after': '1' }, body: '' } : ok),
    async (env, hits) => {
      const waits: number[] = []
      const ctx = { onWait: (s: number) => waits.push(s) }
      assert.deepEqual(await runStructured('x', {}, schema, env, ctx), { subject: 'ok' })
      assert.deepEqual(waits, [1])
      assert.equal(hits.length, 2)
    },
  )
})
test('Stop ends a waiting xAI call', async () => {
  await xai(
    () => ({ hang: true }),
    async (env) => {
      const stop = new AbortController()
      setTimeout(() => stop.abort(), 100)
      assert.equal((await failure(env, { signal: stop.signal })).kind, 'cancelled')
    },
  )
})
test('an xAI key is billed for every call, so it is used only when it is asked for by name', async () => {
  await xai(
    () => ok,
    async (env, hits) => {
      // A stand-in name that does not exist keeps a real Grok on this computer out of the test.
      const auto = { ...env, THREADLINE_AI_PROVIDER: '', THREADLINE_GROK_BIN: '/nowhere/grok' }
      const status = await detectProvider({ ...auto, GEMINI_API_KEY: 'test-key' })
      assert.equal(status.provider, 'gemini')
      assert.ok(!status.others.some((o) => /xAI/.test(o.label)))
      assert.equal(
        (await detectProvider({ ...auto, THREADLINE_AI_PROVIDER: 'xai' })).provider,
        'xai',
      )
      assert.equal(hits.length, 0)
    },
  )
})
test('the xAI key never reaches a child process', () => {
  assert.deepEqual(childEnv({ PATH: 'x', XAI_API_KEY: KEY }), { PATH: 'x' })
})
