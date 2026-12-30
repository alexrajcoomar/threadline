import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readBook } from '../src/workbook'
import { analyze } from '../src/engine'
import { receive } from '../src/changes'
import { previewReport, previewRow, nextEligibleDate } from '../src/preview'
import { stale, type Review } from '../src/review'

const load = async () => readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)

test('preview date never changes the register today or item status', async () => {
  const book = await load()
  const before = structuredClone(book)
  const preview = previewReport(book, '2026-12-24')
  assert.equal(book.settings.today, '2026-12-29')
  assert.deepEqual(book, before)
  const live = analyze(book).rows.find((row) => row.id === 'OI-001')!
  const simulated = preview.rows.find((row) => row.id === 'OI-001')!
  assert.equal(live.stage, 'Escalate')
  assert.equal(simulated.stage, 'Wait')
  assert.equal(simulated.settings.today, '2026-12-24')
  assert.equal(book.items.find((item) => item.id === 'OI-001')?.status, 'Open')
})

test('OI-001 becomes eligible on the seventh day after the last reminder', async () => {
  const book = await load()
  const row = analyze(book).rows.find((item) => item.id === 'OI-001')!
  assert.equal(row.last, '2026-12-18')
  assert.equal(nextEligibleDate(row), '2026-12-25')
  assert.equal(previewRow(book, 'OI-001', '2026-12-24')?.stage, 'Wait')
  assert.equal(previewRow(book, 'OI-001', '2026-12-25')?.stage, 'Escalate')
  assert.equal(analyze(book).rows.find((item) => item.id === 'OI-001')?.stage, 'Escalate')
})

test('receipt is shared through the register and makes the earlier draft stale', async () => {
  const book = await load()
  const before = analyze(book)
  assert.equal(before.rows.filter((row) => row.overdue).length, 24)
  assert.equal(before.groups.length, 14)
  const group = before.groups.find((entry) => entry.items.some((item) => item.id === 'OI-001'))!
  const review: Review = {
    source: group,
    mode: 'Manual',
    attempts: [],
    draft: {
      subject: 'Check',
      sentences: [{ text: group.items[0].title, ids: ['OI-001'], fields: ['title'] }],
    },
    findings: [],
    audit: 'none',
  }
  const afterBook = receive(book, 'OI-001')
  const after = analyze(afterBook)
  assert.equal(after.rows.filter((row) => row.overdue).length, 23)
  assert.equal(after.rows.find((row) => row.id === 'OI-001')?.stage, 'Received')
  const next = after.groups.find((entry) => entry.key === group.key)
  assert.ok(stale(review, next))
  assert.equal(afterBook.settings.today, book.settings.today)
})

test('ten day interval leaves ten people due a chase', async () => {
  const book = await load()
  const report = analyze({ ...book, settings: { ...book.settings, gap: 10 } })
  assert.equal(report.rows.filter((row) => row.overdue).length, 24)
  assert.equal(report.groups.length, 10)
})
