import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import { readBook, writeBook } from '../src/workbook'

async function input() {
  const b = await readFile('data/sample-data.xlsx')
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}
test('exports and reimports updates, promise, sheets, columns and cell styles', async () => {
  const original = await input()
  const book = await readBook(original)
  const first = book.items[0],
    second = book.items[1]
  const changed = {
    ...book,
    settings: { ...book.settings, today: '2027-01-03', gap: 10, threshold: 3, window: 5 },
    items: book.items.map((item) =>
      item.id === first.id
        ? {
            ...item,
            status: 'Received',
            received: '2026-12-29',
            due: '2026-12-08',
            notes: 'Original notes retained\nA second line',
            promise: '2027-01-08',
          }
        : item.id === second.id
          ? { ...item, notes: '', promise: '2027-01-09' }
          : item,
    ),
  }
  const exported = await writeBook(original, changed)
  const restored = await readBook(exported)
  assert.deepEqual(restored.settings, changed.settings)
  assert.equal(restored.items[0].status, 'Received')
  assert.equal(restored.items[0].received, '2026-12-29')
  assert.equal(restored.items[0].due, '2026-12-08')
  assert.equal(restored.items[0].notes, 'Original notes retained\nA second line')
  assert.equal(restored.items[0].promise, '2027-01-08')
  assert.equal(restored.items[1].notes, '')
  assert.equal(restored.items[1].promise, '2027-01-09')
  const before = new ExcelJS.Workbook(),
    after = new ExcelJS.Workbook()
  await before.xlsx.load(original as never)
  await after.xlsx.load(exported as never)
  assert.ok(after.getWorksheet('Register')!.getCell('M2').value instanceof Date)
  assert.equal(after.getWorksheet('Register')!.getCell('M2').numFmt, 'yyyy-mm-dd')
  assert.deepEqual(
    after.worksheets.map((s) => s.name),
    before.worksheets.map((s) => s.name),
  )
  assert.deepEqual(
    after.getWorksheet('Register')!.getRow(1).values,
    before.getWorksheet('Register')!.getRow(1).values,
  )
  assert.deepEqual(
    after.getWorksheet('Register')!.getCell('K2').style,
    before.getWorksheet('Register')!.getCell('K2').style,
  )
  assert.deepEqual(
    after.getWorksheet('Read first')!.getCell('A2').value,
    before.getWorksheet('Read first')!.getCell('A2').value,
  )
  const removed = {
    ...restored,
    items: restored.items.map((item, i) => (i === 0 ? { ...item, promise: undefined } : item)),
  }
  const again = await readBook(await writeBook(exported, removed))
  assert.equal(again.items[0].promise, undefined)
  assert.equal(again.items[0].notes, 'Original notes retained\nA second line')
})
test('rejects invalid promise dates and stale row mappings', async () => {
  const original = await input()
  const book = await readBook(original)
  await assert.rejects(
    writeBook(original, { ...book, items: [{ ...book.items[0], promise: '2027-02-30' }] }),
    /promise.*unreadable date/,
  )
  await assert.rejects(
    writeBook(original, { ...book, items: [{ ...book.items[0], row: 3 }] }),
    /item ID no longer matches/,
  )
})
