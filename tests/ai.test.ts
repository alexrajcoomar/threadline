import assert from 'node:assert/strict'
import test from 'node:test'
import { applyChanges, tidy } from '../server/ai'
import { evidence } from '../src/aiInput'
import { person, sampleGroups } from './helpers'

const line = (text: string) => ({ text, ids: ['OI-001'], fields: ['due'] })
const draft = { subject: 'Old', sentences: [line('a'), line('b'), line('c')] }
const change = (action: 'replace' | 'insert_after' | 'remove', index: number, text = '') => ({
  action,
  index,
  ...line(text),
})
const texts = (changes: ReturnType<typeof change>[]) =>
  applyChanges(draft, 'New', changes).sentences.map((s) => s.text)

test('a correction touches only the sentences it names', () => {
  assert.deepEqual(texts([]), ['a', 'b', 'c'])
  assert.equal(applyChanges(draft, 'New', []).subject, 'New')
  assert.deepEqual(texts([change('replace', 1, 'B')]), ['a', 'B', 'c'])
  assert.deepEqual(texts([change('remove', 0), change('insert_after', 1, 'b2')]), ['b', 'b2', 'c'])
  assert.deepEqual(texts([change('insert_after', 9, 'last')]), ['a', 'b', 'c', 'last'])
})
test('a sentence about who is copied never needs a second draft for its citation', () => {
  const s = (text: string, fields: string[]) => ({ text, ids: ['OI-005'], fields })
  const { sentences } = tidy({
    subject: 'x',
    sentences: [s("I've copied Hannah Weiss.", ['copiedTo']), s('It is late.', ['made-up'])],
  })
  assert.deepEqual(
    sentences.map((x) => x.fields),
    [['stage'], []],
  )
})
test('the AI never receives an email address or another person’s items', async () => {
  const groups = await sampleGroups()
  for (const group of groups) {
    const sent = JSON.stringify(evidence(group))
    assert.ok(!sent.includes('@'), group.name)
    for (const other of groups.filter((g) => g !== group))
      assert.ok(!sent.includes(other.name), `${other.name} in ${group.name}`)
  }
  assert.equal(evidence(person(groups, 'Avery Stone')).items.length, 4)
})
