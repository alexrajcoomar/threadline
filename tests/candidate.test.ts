import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { readFile } from 'node:fs/promises'
import { readBook, writeBook } from '../src/workbook'
import { analyze } from '../src/engine'
import { approvable, blockers, type Approval } from '../src/review'
import { flagId } from '../src/validation'
import { approvalRows } from '../src/approvalSheet'
import { sampleBook, person } from './helpers'
import { savedReview } from '../src/saved'
const load = async (edit: (wb: ExcelJS.Workbook) => void) => {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await readFile('data/sample-data.xlsx')) as never)
  edit(wb)
  return readBook((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}
for (const [kind, address, v] of [
  ['contact', 'A4', ''],
  ['mismatch', 'D4', 'D5'],
  ['email', 'H8', ''],
  ['receipt', 'M8', '2026-12-29'],
  ['due', 'K8', ''],
  ['conflict', 'K8', '2026-01-01'],
] as const)
  test('TEST FIXTURE identifies ' + kind + ' on the correct row', async () => {
    const book = await load((w) => {
      const s = w.getWorksheet(['contact', 'mismatch'].includes(kind) ? 'Contacts' : 'Register')!
      if (kind === 'contact') s.spliceRows(4, 1)
      else s.getCell(address).value = v === 'D5' ? s.getCell(v).value : v
    })
    const report = analyze(book),
      issue = report.issues.find((i) => i.kind === kind && i.id === 'OI-007')
    assert.ok(issue?.place?.includes('row 8'))
    const g = report.groups.find((i) => i.name === 'Sofia Marchetti')
    if (kind === 'due') {
      assert.ok(!g)
      return
    }
    assert.ok(g)
    assert.ok(blockers(g, {}).length)
    if (kind === 'conflict') return
    assert.deepEqual(blockers(g, { acceptedFlags: [flagId(issue!)] }), [])
    if (kind === 'contact') {
      const r = savedReview(g)!
      assert.equal(approvable(r, g, {}), false)
      assert.equal(approvable(r, g, { acceptedFlags: [flagId(issue!)] }), true)
      assert.equal(
        approvable({ ...r, findings: [{ index: 1, words: '', reason: 'TEST' }] }, g, {
          acceptedFlags: [flagId(issue!)],
        }),
        false,
      )
    }
  })
test('TEST FIXTURE aggregates ID, date, header and settings errors', async () => {
  await assert.rejects(
    load((w) => {
      const s = w.getWorksheet('Register')!
      s.getCell('A3').value = 'oi-001'
      s.getCell('K8').value = null
      s.getCell('B1').value = null
      w.getWorksheet('Settings')!.getCell('B3').value = -1
    }),
    (e) => {
      const text = String(e)
      for (const x of [
        'Duplicate ID',
        'row 3 · A',
        'row 8 · K',
        'missing column “Project”',
        'Settings · row 3 · B',
      ])
        assert.ok(text.includes(x), x)
      return true
    },
  )
})
test('approval log includes exact preview values, findings and workbook edits', async () => {
  const book = await sampleBook(),
    g = person(analyze(book).groups, 'Avery Stone'),
    r = savedReview(g)!
  const a: Approval = {
    group: g,
    draft: r.draft,
    by: g.sender,
    mode: 'Saved',
    date: book.settings.today,
    time: '',
    approvedAt: new Date().toISOString(),
    audit: r.audit,
    findings: r.findings,
    acknowledged: false,
    kept: [{ source: 'ai', reason: 'TEST FIXTURE', index: 1, words: 'TEST' }],
  }
  book.items[6].status = 'Received'
  book.items[6].received = book.settings.today
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(
    (await writeBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer, book, [
      a,
    ])) as never,
  )
  const log = wb.getWorksheet('Approval log')!
  const rows = approvalRows(book, a)
  rows.forEach((r, i) => assert.equal(log.getCell('C' + (i + 3)).value, r.value))
  assert.ok(rows.some((r) => r.value.includes('Register!N2')))
  assert.ok(rows.some((r) => r.field === 'Finding kept by reviewer'))
  assert.equal(wb.getWorksheet('Register')!.getCell('L8').value, 'Received')
})

import { plant } from '../src/plant'
import { check } from '../src/checker'
test('the planted reminder statement conflicts with the actual Register N8', async () => {
  const book = await sampleBook(),
    g = person(analyze(book).groups, 'Sofia Marchetti'),
    r = savedReview(g)!
  const { draft, index } = plant(g, r.draft, 0)
  const f = check(g, draft).find((f) => f.index === index)!
  assert.equal(f.cell?.field, 'reminders')
  const i = g.items.find((i) => i.id === f.cell!.id)!
  assert.equal(book.columns!['Reminders sent'] + i.row, 'N8')
  assert.equal(i.reminders, 1)
  assert.match(draft.sentences[index].text, /two reminders/)
  assert.equal(approvable({ ...r, planted: { before: r, index }, draft }, g, {}), false)
})
test('TEST FIXTURE flags a blank Contacts address and withholds a mismatched escalation Cc', async () => {
  const b = await load((w) => {
    const c = w.getWorksheet('Contacts')!
    c.getCell('D2').value = c.getCell('D5').value
    c.getCell('D4').value = null
  })
  const r = analyze(b)
  assert.ok(
    r.issues.some((i) => i.title === 'Missing Contacts email' && i.reason.includes('row 4')),
  )
  const a = person(r.groups, 'Avery Stone')
  assert.equal(a.cc, '')
  assert.ok(blockers(a, {}).length > 1)
})
test('TEST FIXTURE a renamed header is named with its cell and what it says', async () => {
  await assert.rejects(
    load((w) => {
      w.getWorksheet('Register')!.getCell('K1').value = 'Due'
    }),
    /missing column “Date due”\. Cell K1 says “Due”\. If that is the same column, rename it to “Date due”/,
  )
  // A column of the manager's own is never offered as the missing one.
  await assert.rejects(
    load((w) => {
      const r = w.getWorksheet('Register')!
      r.getCell('K1').value = null
      r.getCell('S1').value = 'My comments'
    }),
    (e) => !/My comments/.test(String(e)) && /restore the Date due header/.test(String(e)),
  )
})
test('TEST FIXTURE aggregates missing worksheets without masking the remaining sheet', async () => {
  await assert.rejects(
    load((w) => {
      w.getWorksheet('Register')!.name = 'Other'
      w.removeWorksheet(w.getWorksheet('Contacts')!.id)
      w.getWorksheet('Settings')!.getCell('B2').value = ''
    }),
    (e) =>
      ['Register · sheet missing', 'Contacts · sheet missing', 'Settings · row 2 · B'].every((t) =>
        String(e).includes(t),
      ),
  )
})
