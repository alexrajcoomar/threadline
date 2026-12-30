import assert from 'node:assert/strict'
import test from 'node:test'
import { check } from '../src/checker'
import { analyze } from '../src/engine'
import { choose, unsettled, approvable } from '../src/review'
import { savedReview, savedRun } from '../src/saved'
import { person, sampleBook } from './helpers'

const { groups } = analyze(await sampleBook())

test('every saved letter is a real one, for the rows as they are, and still passes the rules', () => {
  assert.equal(savedRun.drafts.length, groups.length)
  for (const group of groups) {
    const saved = savedReview(group)
    assert.ok(saved, `${group.name} has no saved letter for the current rows`)
    assert.deepEqual(check(group, saved.draft), [], group.name)
    assert.ok(saved.calls!.length >= 2 && saved.calls!.every((c) => /^grok-/.test(c.model)))
    assert.ok(!/[—–]/.test(JSON.stringify(saved.draft)), group.name)
  }
})
test('a due date before its request date holds the letter until someone settles it', () => {
  const bianca = person(groups, 'Bianca Rossi')
  const saved = savedReview(bianca)!
  assert.deepEqual(
    unsettled(bianca, {}).map((i) => i.id),
    ['OI-032'],
  )
  assert.ok(!approvable(saved, bianca, {}))
  const settled = { confirmed: ['OI-032'] }
  assert.ok(approvable(saved, choose(bianca, settled), settled))
})
