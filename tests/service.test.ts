import assert from 'node:assert/strict'
import test from 'node:test'
import { AiError } from '../server/providers'
import { createService } from '../server/service'
import type { Draft, DraftEvent, Finding } from '../src/types'
import { correct, person, sampleGroups } from './helpers'

const group = person(await sampleGroups(), 'Daniel Cho')
const first: Draft = { ...correct(group), subject: 'First' }
const second: Draft = { ...correct(group), subject: 'Second' }
const wrong: Finding = { index: 0, words: 'private words', reason: 'The due date is wrong.' }

function service(over: Partial<Parameters<typeof createService>[0]> = {}) {
  const seen = {
    asked: [] as unknown[][],
    audits: 0,
    log: [] as unknown[],
    events: [] as DraftEvent[],
  }
  const made = createService({
    generate: async (_g, previous, findings) => {
      seen.asked.push([previous?.subject, findings?.length])
      return previous ? second : first
    },
    check: () => [],
    audit: async () => (seen.audits++, []),
    log: async (e) => void seen.log.push(e),
    ...over,
  })
  return { ...made, seen, emit: (e: DraftEvent) => void seen.events.push(e) }
}
const trail = (events: DraftEvent[]) =>
  events.flatMap((e) =>
    e.type === 'step' && e.state !== 'start' ? [`${e.pass} ${e.step} ${e.state}`] : [],
  )

test('a clean draft takes one draft call and one audit', async () => {
  const s = service()
  const result = await s.prepare(group, { emit: s.emit })
  assert.equal(result.attempts.length, 1)
  assert.equal(result.audit, 'done')
  assert.equal(s.seen.audits, 1)
  assert.deepEqual(trail(s.seen.events), [
    '1 read done',
    '1 draft done',
    '1 rules done',
    '1 audit done',
  ])
})
test('a rule finding sends the draft back once, before any audit is spent', async () => {
  const s = service({ check: (_g, d) => (d.subject === 'First' ? [wrong] : []) })
  const result = await s.prepare(group, { emit: s.emit })
  assert.deepEqual(s.seen.asked, [
    [undefined, undefined],
    ['First', 1],
  ])
  assert.equal(s.seen.audits, 1)
  assert.equal(result.attempts[0].findings[0].source, 'rule')
  assert.deepEqual(result.attempts[1].findings, [])
  assert.ok(trail(s.seen.events).includes('1 audit skipped'))
})
test('an audit finding also sends the draft back once', async () => {
  let audits = 0
  const s = service({ audit: async () => (audits++ ? [] : [wrong]) })
  const result = await s.prepare(group)
  assert.equal(result.attempts.length, 2)
  assert.equal(result.attempts[0].findings[0].source, 'ai')
})
test('a draft that is still wrong after one correction is held, not hidden', async () => {
  const s = service({ check: () => [wrong] })
  const result = await s.prepare(group)
  assert.equal(result.attempts.length, 2)
  assert.equal(result.attempts[1].findings.length, 1)
  assert.equal(result.audit, 'skipped')
  assert.equal(s.seen.audits, 0)
})
test('a failed audit is reported and never counted as a pass', async () => {
  const audit = async () => {
    throw new AiError('timeout', 'Too slow.')
  }
  const prepared = await service({ audit }).prepare(group)
  assert.equal(prepared.audit, 'failed')
  assert.equal(prepared.auditError, 'Too slow.')
  const checked = await service({ audit }).verify(group, first)
  assert.equal(checked.audit, 'failed')
})
test('a failed correction keeps the first draft and everything found in it', async () => {
  const s = service({
    check: () => [wrong],
    generate: async (_g, previous) => {
      if (previous) throw new AiError('limit', 'Used up.')
      return first
    },
  })
  const result = await s.prepare(group)
  assert.equal(result.attempts.length, 1)
  assert.equal(result.attempts[0].findings.length, 1)
  assert.equal(result.correctionError, 'Used up.')
})
test('correcting an existing draft starts from its findings', async () => {
  const s = service()
  await s.prepare(group, { from: { draft: first, findings: [wrong] } })
  assert.deepEqual(s.seen.asked, [['First', 1]])
})
test('the local log holds categories, never words from the draft', async () => {
  const s = service({ check: () => [wrong] })
  await s.verify(group, first)
  assert.deepEqual(s.seen.log, [{ source: 'rule', category: 'date', sentence: 0 }])
  await s.verify(group, first, { logFailures: false })
  assert.equal(s.seen.log.length, 1)
})
