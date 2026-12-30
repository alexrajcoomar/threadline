import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readBook } from '../src/workbook'
import { analyze } from '../src/engine'
import {
  agendaText,
  blockers,
  daysHeld,
  rankedChases,
  recordedWeek,
  topBlockerDescription,
} from '../src/briefData'
const load = async () => {
  const b = await readFile('data/sample-data.xlsx')
  return readBook(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}

test('brief derives blockers, dates and meeting agenda from the snapshot', async () => {
  const report = analyze(await load())
  assert.equal(
    topBlockerDescription(report),
    '4 open items are holding up Site plan resubmission. Avery Stone owes 2 items.',
  )
  assert.deepEqual(recordedWeek(report), {
    start: '2026-12-23',
    end: '2026-12-29',
    requested: 0,
    received: 2,
    reminded: 5,
  })
  assert.equal(daysHeld(report.rows.find((r) => r.id === 'OI-001')!), 36)
  assert.equal(rankedChases(report).length, 14)
  assert.match(agendaText(report), /OI-001: Response to Town engineering comments/)
  assert.match(agendaText(report), /not a complete history/)
})
test('received item leaves current blocking map and chase; empty data is safe', async () => {
  const book = await load()
  const report = analyze({
    ...book,
    items: book.items.map((i) =>
      i.id === 'OI-001' ? { ...i, status: 'Received', received: book.settings.today } : i,
    ),
  })
  assert.equal(blockers(report).find((b) => b.label === 'Site plan resubmission')?.items.length, 3)
  assert.ok(
    !rankedChases(report)
      .flatMap((g) => g.items)
      .some((i) => i.id === 'OI-001'),
  )
  const empty = analyze({ ...book, items: [] })
  assert.equal(topBlockerDescription(empty), 'No open items have recorded blocking work.')
  assert.match(agendaText(empty), /Nobody to chase today/)
})
