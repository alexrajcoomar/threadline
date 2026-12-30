import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { analyze } from '../src/engine'
import { readBook } from '../src/workbook'
import { compare, identity, receive, updateItem } from '../src/changes'
const load = async () => {
  const data = await readFile('data/sample-data.xlsx')
  return readBook(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
}

test('receive uses settings date, preserves original, and clears open conflict', async () => {
  const book = await load()
  const before = analyze(book)
  const id = 'OI-032'
  assert.ok(before.issues.some((i) => i.id === id && i.kind === 'conflict'))
  const next = receive(book, id)
  const after = analyze(next)
  assert.equal(book.items.find((i) => i.id === id)?.status, 'Open')
  assert.equal(next.items.find((i) => i.id === id)?.received, book.settings.today)
  assert.equal(after.rows.find((i) => i.id === id)?.stage, 'Received')
  assert.ok(!after.issues.some((i) => i.id === id && i.kind === 'conflict'))
  assert.deepEqual(
    compare(before, after).moved.find((i) => i.id === id),
    { id, from: 'Reminder 1', to: 'Received' },
  )
  assert.throws(() => updateItem(book, 'missing', { status: 'Received' }), /found 0/)
  assert.throws(
    () => updateItem({ ...book, items: [book.items[0], book.items[0]] }, book.items[0].id, {}),
    /found 2/,
  )
})
test('compares changes in chase membership and composition', async () => {
  const book = await load()
  const before = analyze(book)
  const next = analyze({ ...book, settings: { ...book.settings, gap: 10 } })
  const diff = compare(before, next)
  assert.equal(diff.moved.length, 4)
  assert.equal(diff.added.length, 0)
  assert.equal(diff.removed.length, 4)
  assert.equal(diff.changed.length, 0)
  const group = before.groups.find((g) => g.items.length > 1)!
  const changed = analyze(receive(book, group.items[0].id))
  assert.ok(compare(before, changed).changed.some((g) => g.key === group.key))
})
test('identity matches the key of the group each item lands in', async () => {
  const book = await load()
  const report = analyze(book)
  for (const group of report.groups)
    for (const row of group.items) assert.equal(identity(row, book), group.key)
})
