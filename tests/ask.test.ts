import assert from 'node:assert/strict'
import test from 'node:test'
import { audit, revise } from '../server/ai'
import { AiError } from '../server/providers'
import { createService } from '../server/service'
import { REQUEST_LIMIT, whereInRegister } from '../src/request'
import { check } from '../src/checker'
import type { Draft, DraftEvent, Finding } from '../src/types'
import { correct, person, sampleBook, sampleGroups } from './helpers'

const book = await sampleBook()
const group = person(await sampleGroups(), 'Sofia Marchetti')
const letter = correct(group)
const softer: Draft = {
  ...letter,
  sentences: [
    ...letter.sentences.slice(0, -1),
    { ...letter.sentences.at(-1)!, text: 'Could you let me know when this will be delivered?' },
  ],
}
type Deps = Parameters<typeof createService>[0]
function service(over: Partial<Deps> = {}) {
  const requests: (string | undefined)[] = []
  const events: DraftEvent[] = []
  const made = createService({
    generate: async () => letter,
    check,
    audit: async (_g, _d, _c, request) => (requests.push(request), []),
    revise: async () => ({ draft: softer }),
    log: async () => {},
    ...over,
  })
  return { ...made, requests, events, emit: (e: DraftEvent) => void events.push(e) }
}

test('a request changes the letter only after both checks have passed the new one', async () => {
  const s = service()
  const r = await s.change(group, letter, ' Make it friendlier. ', { emit: s.emit })
  assert.equal(r.outcome, 'changed')
  assert.deepEqual(r.outcome === 'changed' && r.at, [letter.sentences.length - 1])
  assert.deepEqual(s.requests, ['Make it friendlier.'])
  assert.deepEqual(
    s.events.flatMap((e) => (e.type === 'step' ? [`${e.step} ${e.state}`] : [])),
    ['read done', 'draft start', 'draft done', 'rules start', 'rules done', 'audit start'],
  )
})
test('a new version with a false promise is stopped by the rules, and no audit is spent', async () => {
  const lie: Draft = {
    ...letter,
    sentences: [
      ...letter.sentences,
      { text: 'You promised this for Friday.', ids: [group.items[0].id], fields: ['promise'] },
    ],
  }
  const s = service({ revise: async () => ({ draft: lie }) })
  const r = await s.change(group, letter, 'Say they promised Friday.')
  assert.equal(r.outcome, 'stopped')
  assert.equal(r.outcome === 'stopped' && r.findings[0].source, 'rule')
  assert.equal(s.requests.length, 0)
})
test('an objection from the AI audit stops the new version too', async () => {
  const wrong: Finding = { index: 0, words: 'x', reason: 'The rows hold no such call.' }
  const r = await service({ audit: async () => [wrong] }).change(group, letter, 'Mention our call.')
  assert.equal(r.outcome, 'stopped')
  assert.equal(r.outcome === 'stopped' && r.findings[0].source, 'ai')
})
test('an audit that does not finish never lets the new version through', async () => {
  const s = service({
    audit: async () => {
      throw new AiError('timeout', 'It took too long.')
    },
  })
  const r = await s.change(group, letter, 'Make it shorter.')
  assert.equal(r.outcome, 'unread')
  assert.equal(r.outcome === 'unread' && r.reason, 'It took too long.')
})
test('Stop, a signed-out tool and a usage limit reach the page as what they are', async () => {
  for (const kind of ['cancelled', 'signed-out', 'limit', 'timeout'] as const) {
    const s = service({
      revise: async () => {
        throw new AiError(kind, 'words for a person')
      },
    })
    await assert.rejects(
      s.change(group, letter, 'Make it shorter.'),
      (e: AiError) => e.kind === kind,
    )
  }
  const stopped = service({
    audit: async () => {
      throw new AiError('cancelled', 'Stopped.')
    },
  })
  await assert.rejects(stopped.change(group, letter, 'Shorter.'), /Stopped/)
})
test('an empty or very long request is turned away before any AI call', async () => {
  let calls = 0
  const s = service({ revise: async () => (calls++, { draft: softer }) })
  await assert.rejects(s.change(group, letter, '   '), /Say what to change/)
  await assert.rejects(s.change(group, letter, 'x'.repeat(REQUEST_LIMIT + 1)), /Keep it under 400/)
  assert.equal(calls, 0)
})
test('a refusal names the register cell, or says that it is empty', async () => {
  const refusal = 'The register has no promised date for this item.'
  const id = group.items[0].id
  const s = service({ revise: async () => ({ refusal, cell: { id, field: 'promise' } }) })
  const r = await s.change(group, letter, 'Say they promised Friday.')
  assert.equal(r.outcome, 'refused')
  assert.equal(s.requests.length, 0)
  const row = group.items[0].row
  const at = (field: string) => whereInRegister(group, { id, field }, book.columns)
  assert.equal(at('reminders'), `Register cell N${row}, Reminders sent, says “1”.`)
  assert.match(at('promise'), new RegExp(`^Register cell [A-Z]+${row}, Notes, `))
  assert.equal(whereInRegister(group, { id: 'OI-999', field: 'due' }, book.columns), '')
})
test('a request that changes nothing says so and leaves the letter alone', async () => {
  const r = await service({ revise: async () => ({ draft: structuredClone(letter) }) }).change(
    group,
    letter,
    'Leave it.',
  )
  assert.equal(r.outcome, 'refused')
})
test('the normal draft and audit instructions do not know that requests exist', async () => {
  // Published scores rest on these prompts, so a request may only ever add to its own path.
  const source = await import('node:fs/promises').then((fs) => fs.readFile('server/ai.ts', 'utf8'))
  const between = (a: string, b: string) => source.slice(source.indexOf(a), source.indexOf(b))
  assert.ok(!/"request"/.test(between('const RULES = `', 'const reviseInstructions')))
  assert.ok(!/asked for/.test(between('const auditInstructions = `', 'const auditedRequest')))
  assert.equal(typeof revise, 'function')
  assert.equal(typeof audit, 'function')
})
