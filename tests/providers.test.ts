import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmod, copyFile, mkdtemp, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { beforeEach } from 'node:test'
import { evidence } from '../src/aiInput'
import {
  AiError,
  detectProvider,
  resetProviders,
  runStructured,
  type CallMeta,
} from '../server/providers'
import { person, sampleGroups } from './helpers'

// Every "AI" here is the labelled stand-in in tests/fixtures, or a local server. No model runs.
const folder = await mkdtemp(join(tmpdir(), 'threadline-test-'))
// A copied repository can lose the file's executable bit, so the tests run a copy that has it.
const STAND_IN = join(folder, 'stand-in-cli.mjs')
await copyFile('tests/fixtures/stand-in-cli.mjs', STAND_IN)
await chmod(STAND_IN, 0o755)
const group = person(await sampleGroups(), 'Daniel Cho')
const schema = { type: 'object', properties: { subject: { type: 'string' } } }
let n = 0
const setup = (mode: string, extra: NodeJS.ProcessEnv = {}) => {
  const log = join(folder, `calls-${++n}.jsonl`)
  const env = {
    PATH: process.env.PATH,
    HOME: folder,
    ANTHROPIC_API_KEY: 'never-pass-1',
    OPENAI_API_KEY: 'never-pass-2',
    XAI_API_KEY: 'never-pass-3',
    THREADLINE_AI_PROVIDER: 'grok',
    THREADLINE_GROK_BIN: STAND_IN,
    STAND_IN_MODE: mode,
    STAND_IN_LOG: log,
    STAND_IN_PIDS: log + '.pids',
    ...extra,
  }
  const calls = async () =>
    (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
  const ask = (ctx = {}) => runStructured<any>('Write.', evidence(group), schema, env, ctx)
  return { env, log, calls, ask }
}
const kind = (k: string) => (e: unknown) => e instanceof AiError && e.kind === k
// A killed process can linger as a zombie entry until it is collected. That does not count.
const running = (pid: number) => {
  const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout
  return !!state.trim() && !state.includes('Z')
}
beforeEach(resetProviders)

test('a command-line tool gets no API key, no address and an empty folder', async () => {
  for (const extra of [
    {},
    { THREADLINE_AI_PROVIDER: 'claude', THREADLINE_GROK_BIN: '', THREADLINE_CLAUDE_BIN: STAND_IN },
  ]) {
    const { ask, calls } = setup('ok', extra)
    const metas: CallMeta[] = []
    const draft = await ask({ onCall: (m: CallMeta) => metas.push(m) })
    assert.equal(draft.subject, 'Stand-in draft')
    const [call] = await calls()
    assert.deepEqual(call.keys, [])
    assert.equal(call.cwdEmpty, true)
    assert.ok(!JSON.stringify(call.input).includes('@'), 'an email address was sent')
    // Anything a stand-in returns is labelled as one, everywhere it is shown.
    assert.match(metas[0].label, /^Test stand-in/)
    assert.equal(metas[0].model, 'no model')
  }
})
test('Grok is started with every tool switched off', async () => {
  const { ask, calls } = setup('ok')
  await ask()
  const { args } = (await calls())[0]
  const value = (flag: string) => args[args.indexOf(flag) + 1]
  assert.equal(value('--tools'), 'todo_write')
  assert.match(value('--disallowed-tools'), /todo_write/)
  assert.equal(value('--sandbox'), 'read-only')
  assert.ok(!args.includes('--always-approve'))
})
test('a call that hangs is stopped at the limit, together with its helpers', async () => {
  const { ask, log } = setup('hang', { THREADLINE_AI_TIMEOUT_MS: '900' })
  const started = Date.now()
  await assert.rejects(ask(), kind('timeout'))
  assert.ok(Date.now() - started < 4000)
  const pids = (await readFile(log + '.pids', 'utf8')).trim().split(/\s+/).map(Number)
  assert.equal(pids.length, 2)
  await new Promise((r) => setTimeout(r, 200))
  assert.deepEqual(pids.filter(running), [])
})
test('Stop ends a running call at once', async () => {
  const { ask } = setup('hang')
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 700)
  await assert.rejects(ask({ signal: stop.signal }), kind('cancelled'))
})
test('calls never overlap', async () => {
  const { ask, calls } = setup('slow')
  await Promise.all([ask(), ask(), ask()])
  const at = (await calls()).map((c) => c.at)
  assert.ok(at[1] - at[0] >= 400 && at[2] - at[1] >= 400, at.join())
})
test('signed out, limited and unreadable replies each say what to do, without account details', async () => {
  for (const [mode, expected, words] of [
    ['late-signed-out', 'signed-out', /grok login/],
    ['limit', 'limit', /usage limit/],
    ['not-json', 'bad-output', /not a usable letter/],
  ] as const) {
    resetProviders()
    const error = await setup(mode)
      .ask()
      .then(
        () => assert.fail('should have failed'),
        (e: AiError) => e,
      )
    assert.equal(error.kind, expected)
    assert.match(error.message, words)
    assert.ok(!(error.message + error.detail).includes('someone@'))
  }
})
test('a plan without the chosen model falls back to its default, once', async () => {
  const { ask, calls } = setup('no-model')
  await ask()
  await ask()
  const models = (await calls()).map((c) => c.args.includes('--model'))
  assert.deepEqual(models, [true, false, false])
})
test('JSON that arrives as text is still read', async () => {
  assert.equal((await setup('text-only').ask()).subject, 'Stand-in draft')
})
test('with no tool and no key the app is offline and says what to do', async () => {
  const env = { PATH: folder, HOME: folder }
  const status = await detectProvider(env)
  assert.equal(status.configured, false)
  assert.equal(status.label, 'AI offline')
  assert.match(status.detail, /Gemini key/)
  await assert.rejects(runStructured('x', {}, schema, env), kind('offline'))
})

const gemini = async (
  reply: (hit: number, model: string, body: any) => { status?: number; body: unknown },
  work: (env: NodeJS.ProcessEnv, hits: string[]) => Promise<void>,
) => {
  const hits: string[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const model = /models\/([^:]+):/.exec(req.url!)![1]
    hits.push(model)
    const { status = 200, body } = reply(hits.length, model, JSON.parse(raw))
    res.statusCode = status
    res.end(JSON.stringify(body))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    await work(
      { PATH: folder, HOME: folder, GEMINI_API_KEY: 'test-key', THREADLINE_GEMINI_URL: url },
      hits,
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
const answer = { candidates: [{ content: { parts: [{ text: '{"subject":"ok"}' }] } }] }
test('a Gemini key alone is enough, and a used-up model falls back to the next', async () => {
  await gemini(
    (hit) =>
      hit === 1
        ? { status: 429, body: { error: { message: 'Quota exceeded: requests per day' } } }
        : { body: answer },
    async (env, hits) => {
      assert.equal((await detectProvider(env)).provider, 'gemini')
      assert.deepEqual(await runStructured('x', {}, schema, env), { subject: 'ok' })
      assert.deepEqual(hits, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
    },
  )
})
test('a refused Gemini key is named without being repeated', async () => {
  await gemini(
    () => ({ status: 400, body: { error: { message: 'API key not valid: test-key' } } }),
    async (env) => {
      await assert.rejects(
        runStructured('x', {}, schema, env),
        (e: AiError) => e.kind === 'signed-out' && !e.message.includes('test-key'),
      )
    },
  )
})
