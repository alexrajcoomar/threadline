import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { contactFields, registerFields, settingNames } from '../src/columns'
import { gap, lateness, nextStep, verdicts, writtenBy } from '../src/plain'
import { Results } from '../src/Results'
import type { Review } from '../src/review'
import { savedReview } from '../src/saved'
import type { Finding, Issue } from '../src/types'
import { person, sampleGroups } from './helpers'

const groups = await sampleGroups()
const reason = (name: string) => lateness(person(groups, name))
const next = (name: string) => nextStep(person(groups, name))

test('each reason is what the register says: how late, and how many reminders were sent', () => {
  assert.equal(reason('Avery Stone'), '4 items, oldest 22 days late, 2 reminders sent')
  assert.equal(reason('Sofia Marchetti'), '11 days late, 1 reminder sent')
  assert.equal(reason('Daniel Cho'), '10 days late, no reminder yet')
  // Nobody can know from the register whether a reminder was read.
  for (const g of groups) assert.doesNotMatch(lateness(g), /ignored|unanswered|undefined|null/)
})
test('the next step names a person to copy only when the register has one', () => {
  assert.equal(next('Avery Stone'), 'Escalate, copy Renee Okafor')
  assert.equal(next('Omar Haddad'), 'Escalate')
  assert.equal(next('Sofia Marchetti'), 'Second reminder')
  assert.equal(next('Daniel Cho'), 'First reminder')
  assert.equal(next('Felix Arsenault'), 'Call')
})
test('a red mark always has words, also for a flag that has no short form', () => {
  const issue = (kind: string, title: string) => ({ kind, title }) as Issue
  assert.equal(gap([issue('due', 'Missing due date'), issue('cc', 'x')]), 'Nobody to copy')
  assert.equal(
    gap([issue('history', 'Reminder history does not add up')]),
    'Reminder history does not add up',
  )
  assert.equal(gap([]), '')
})
test('a tick stands only for a check that ran and passed', () => {
  const saved = savedReview(person(groups, 'Sofia Marchetti'))!
  const said = (over: Partial<Review>) =>
    verdicts({ ...saved, ...over }).map((v) => `${v.state} ${v.text}`)
  assert.deepEqual(said({}), ['done Checked against the register', 'done Checked by a second AI'])
  const found = (source: Finding['source'], kept?: boolean) => [
    { index: 0, words: 'x', reason: 'y', source, kept } as Finding,
  ]
  assert.equal(said({ findings: found('rule') })[0], 'found 1 problem against the register')
  assert.equal(said({ findings: found('ai') })[1], 'found The second AI found 1 problem')
  assert.equal(said({ findings: found('ai', true) })[1], 'kept The second AI overruled by you')
  assert.equal(said({ audit: 'failed' })[1], 'found The second AI did not finish')
  for (const audit of ['none', 'skipped'] as const)
    assert.equal(said({ audit })[1], 'none Not read by the AI audit')
  // One model that reads its own letter is not called a second AI.
  const calls = saved.calls!.map((c) => ({ ...c, model: 'one-model' }))
  assert.equal(said({ calls })[1], 'done Read again by the AI audit')
})
test('a letter says who wrote it, and a saved one is never called live', () => {
  const saved = savedReview(person(groups, 'Sofia Marchetti'))!
  assert.equal(writtenBy(saved), '')
  assert.equal(writtenBy({ ...saved, mode: 'AI' }), 'Written live by Grok')
  assert.equal(
    writtenBy({ ...saved, mode: 'AI', edited: true }),
    'Written live by Grok, then edited',
  )
  assert.equal(writtenBy({ ...saved, mode: 'Manual' }), 'Written by hand')
})
test('the evaluation leads with both results, the good one and the bad one, counted from the emails', () => {
  const html = renderToStaticMarkup(createElement(Results))
  assert.match(html, /Caught 15 of 15<\/b> planted mistakes/)
  assert.match(html, /Wrongly stopped 4 of 15<\/b> good emails/)
  assert.match(
    html,
    /1 of 15 after fixes\. Those are the same emails, so that is not a fresh test\./,
  )
  assert.match(
    html,
    /All 14 letters that AI wrote passed both checks, 1 of them after a correction<\/h2>/,
  )
  assert.match(html, /One with its checks took 20 to 72 seconds/)
  assert.match(html, /What doesn’t work yet/)
  // Everything else is one press away, and still there.
  assert.equal(html.match(/<details class="each"/g)!.length, 2)
  assert.equal(html.match(/data-mark="(true|false)" aria-pressed/g)!.length, 150)
})
test('the start screen lists exactly the headers of the sample workbook', async () => {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await readFile('data/sample-data.xlsx')) as never)
  const heads = (name: string) => (wb.getWorksheet(name)!.getRow(1).values as string[]).slice(1)
  assert.deepEqual(Object.keys(registerFields).sort(), heads('Register').sort())
  assert.deepEqual(Object.keys(contactFields).sort(), heads('Contacts').sort())
  const names = wb.getWorksheet('Settings')!.getColumn(1).values as string[]
  for (const s of settingNames) assert.ok(names.includes(s), s)
})
