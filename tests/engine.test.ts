import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import { analyze } from '../src/engine'
import { readBook } from '../src/workbook'
import type { Book, Item } from '../src/types'
const load = async () => {
  const b = await readFile('data/sample-data.xlsx')
  return readBook(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}

test('all sample rows match independent expectations at both intervals', async () => {
  const book = await load()
  const csv = (await readFile('tests/expected_stages.csv', 'utf8'))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(','))
  for (const gap of [7, 10]) {
    const report = analyze({ ...book, settings: { ...book.settings, gap } })
    for (const [id, late, at7, at10] of csv) {
      const row = report.rows.find((r) => r.id === id)!
      assert.ok(row, id)
      assert.equal(row.stage, gap === 7 ? at7 : at10, id)
      assert.equal(row.late, late ? Number(late) : null, id)
    }
    assert.equal(report.rows.filter((r) => r.overdue).length, 24)
    assert.equal(report.groups.length, gap === 7 ? 14 : 10)
    if (gap === 7) assert.equal(report.groups.filter((g) => g.email).length, 13)
  }
})
test('boundary dates, history and statuses', async () => {
  const book = await load()
  const base = book.items[0]
  const make = (changes: Partial<Item>): Item => ({
    ...base,
    row: 99,
    id: 'edge',
    requested: '2026-12-01',
    due: '2026-12-28',
    reminders: 0,
    last: '',
    status: 'Open',
    ...changes,
  })
  const run = (item: Item) => analyze({ ...book, items: [item] }).rows[0]
  assert.equal(run(make({ due: book.settings.today })).stage, 'Not overdue')
  assert.equal(run(make({ reminders: 1, last: '2026-12-22' })).stage, 'Reminder 2')
  assert.equal(run(make({ due: '' })).stage, 'No due date')
  assert.equal(run(make({ status: 'Received' })).stage, 'Received')
  assert.equal(run(make({ status: 'Cancelled' })).stage, 'Cancelled')
  assert.equal(run(make({ reminders: 1, last: '' })).stage, 'Review')
  assert.equal(run(make({ last: '2026-12-20' })).stage, 'Review')
})
test('groups separate people with the same name and sender contact is flagged', async () => {
  const b = await load()
  const a = b.items[0]
  const book: Book = {
    ...b,
    items: [
      {
        ...a,
        id: 'a',
        row: 2,
        name: 'Robin Example',
        org: 'One',
        email: 'a@example.test',
        sender: 'Manager',
      },
      {
        ...a,
        id: 'b',
        row: 3,
        name: 'Robin Example',
        org: 'Two',
        email: 'b@example.test',
        sender: 'Manager',
      },
    ],
    contacts: [
      {
        row: 2,
        name: 'Robin Example',
        org: 'One',
        party: '',
        email: 'a@example.test',
        ccName: 'Manager',
        cc: 'manager@example.test',
      },
      {
        row: 3,
        name: 'Robin Example',
        org: 'Two',
        party: '',
        email: 'b@example.test',
        ccName: 'Boss',
        cc: 'boss@example.test',
      },
    ],
  }
  const report = analyze(book)
  assert.equal(report.groups.length, 2)
  assert.equal(report.groups[0].cc, '')
  assert.ok(report.issues.some((i) => i.kind === 'cc' && i.key === report.groups[0].key))
})
test('names invalid dates and missing columns with their location', async () => {
  const raw = await readFile('data/sample-data.xlsx')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(raw as never)
  const reg = wb.getWorksheet('Register')!
  reg.getCell('K2').value = 'tomorrow'
  let data = await wb.xlsx.writeBuffer()
  const flaggedBook = await readBook(data as ArrayBuffer)
  const flaggedReport = analyze(flaggedBook)
  assert.equal(flaggedReport.rows[0].stage, 'Review')
  assert.ok(
    flaggedReport.issues.some(
      (i) => i.id === 'OI-001' && /Register row 2, Date due: unreadable date/.test(i.reason),
    ),
  )
  reg.getCell('K2').value = new Date('2026-12-07T00:00:00Z')
  reg.getCell('A1').value = 'wrong'
  data = await wb.xlsx.writeBuffer()
  await assert.rejects(readBook(data as ArrayBuffer), /Register: missing column “Item ID”/)
})

test('rejects duplicate known columns instead of silently overwriting them', async () => {
  const raw = await readFile('data/sample-data.xlsx')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(raw as never)
  const reg = wb.getWorksheet('Register')!
  reg.getCell('S1').value = 'Status'
  reg.getCell('S2').value = 'Received'
  const data = await wb.xlsx.writeBuffer()
  await assert.rejects(
    readBook(data as ArrayBuffer),
    /Register: duplicate column “Status” \(columns L and S\)/,
  )
})

test('flags unreadable text dates and uncached reminder formulas without hiding overdue items', async () => {
  const raw = await readFile('data/sample-data.xlsx')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(raw as never)
  const reg = wb.getWorksheet('Register')!
  reg.getCell('K4').value = '22/12/2026'
  reg.getCell('N2').value = { formula: '1+1' }
  const data = await wb.xlsx.writeBuffer()
  const book = await readBook(data as ArrayBuffer)
  const report = analyze(book)
  const row4 = report.rows.find((r) => r.row === 4)!
  assert.equal(row4.stage, 'Review')
  assert.ok(
    report.issues.some(
      (i) => i.id === row4.id && /Register row 4, Date due: unreadable date/.test(i.reason),
    ),
  )
  const row2 = report.rows.find((r) => r.row === 2)!
  assert.equal(row2.stage, 'Review')
  assert.ok(
    report.issues.some(
      (i) =>
        i.id === row2.id &&
        /Register row 2, Reminders sent: formula has no cached result/.test(i.reason),
    ),
  )
})
