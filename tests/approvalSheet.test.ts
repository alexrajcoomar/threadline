import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import ExcelJS from 'exceljs'
import { addApprovalSheet, approvalRows } from '../src/approvalSheet'
import { EXCEPTION, type Approval } from '../src/review'
import { sampleBook, sampleGroups, person } from './helpers'
import { savedReview } from '../src/saved'

test('approval record preserves existing sheets and does not invent cell addresses or audit', async () => {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Approval log')
  const book = await sampleBook()
  delete book.columns!.Blocking
  const group = person(await sampleGroups(), 'Avery Stone')
  const review = savedReview(group)!
  const a: Approval = {
    group,
    draft: review.draft,
    mode: review.mode,
    by: group.sender,
    date: book.settings.today,
    time: '',
    acknowledged: false,
    kept: [],
  }
  addApprovalSheet(wb, book, [a])
  const ws = wb.getWorksheet('Approval log 2')!
  const values = ws.getColumn(3).values.join('\n')
  assert.match(values, /Register!K2/)
  assert.match(values, /Blocking \(cell unavailable\)/)
  assert.match(values, /Not recorded or not run/)
  assert.ok(wb.getWorksheet('Approval log'))
})

test('the log keeps an accepted register flag apart from the audit and from a check by hand', async () => {
  const book = await sampleBook()
  const group = person(await sampleGroups(), 'Sofia Marchetti')
  const review = savedReview(group)!
  const rows = approvalRows(book, {
    group,
    draft: review.draft,
    mode: 'Saved AI letter',
    by: group.sender,
    date: book.settings.today,
    time: '',
    acknowledged: false,
    decisions: [`${EXCEPTION}: Missing from Contacts · Register · row 8 · E · No matching name`],
    findings: [],
    audit: 'done',
    kept: [],
  })
  const get = (field: string) => rows.find((r) => r.field === field)?.value
  assert.equal(
    get('Register gap'),
    'Accepted by Dana Kessler: Missing from Contacts · Register · row 8 · E · No matching name',
  )
  assert.equal(get('AI audit'), 'Passed')
  assert.equal(get('Checked against the register by hand'), 'No')
  assert.ok(!rows.some((r) => /acknowledg/i.test(r.field)))
})
import { sourceFields } from '../src/sourceFields'
test('derived claims trace the source fields shared by the register and approval export', () => {
  assert.deepEqual(sourceFields('late'), ['due'])
  assert.deepEqual(sourceFields('stage'), ['due', 'reminders', 'last'])
  assert.deepEqual(sourceFields('since'), ['last'])
  assert.deepEqual(sourceFields('promise'), ['notes'])
  assert.deepEqual(sourceFields('project'), ['project'])
})
