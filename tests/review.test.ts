import assert from 'node:assert/strict'
import test from 'node:test'
import { receive } from '../src/changes'
import { check } from '../src/checker'
import { analyze } from '../src/engine'
import type { Finding } from '../src/types'
import { plant } from '../src/plant'
import { evidence } from '../src/aiInput'
import { pillFor } from '../src/Letter'
import {
  approvable,
  approvalStale,
  asText,
  blockers,
  carryKept,
  choose,
  keep,
  mailto,
  stale,
  type Review,
} from '../src/review'
import { correct, person, sampleBook } from './helpers'

const book = await sampleBook()
const { groups } = analyze(book)
const daniel = person(groups, 'Daniel Cho')
const reviewed = (over: Partial<Review> = {}): Review => ({
  source: daniel,
  mode: 'AI',
  attempts: [],
  draft: correct(daniel),
  findings: [],
  audit: 'done',
  ...over,
})

test('a verified draft can be approved, and nothing else can slip through', () => {
  assert.ok(approvable(reviewed(), daniel, {}))
  assert.ok(
    !approvable(reviewed({ findings: check(daniel, { subject: '', sentences: [] }) }), daniel, {}),
  )
  // No finished AI audit, or typed by hand: a person has to say they checked it.
  for (const over of [
    { audit: 'failed' },
    { audit: 'none' },
    { mode: 'Manual' },
  ] as Partial<Review>[]) {
    assert.ok(!approvable(reviewed(over), daniel, {}))
    assert.ok(approvable(reviewed({ ...over, acknowledged: true }), daniel, {}))
  }
})
test('a planted mistake can never be approved, even if every check missed it', () => {
  const before = reviewed()
  const { draft, index } = plant(daniel, before.draft, 0)
  assert.ok(
    !approvable(reviewed({ draft, planted: { index, before }, acknowledged: true }), daniel, {}),
  )
})
test('gaps in the register block approval until someone decides', () => {
  const omar = person(groups, 'Omar Haddad')
  assert.equal(blockers(omar, {}).length, 1)
  assert.equal(blockers(omar, { withoutCc: true }).length, 0)
  const bianca = person(groups, 'Bianca Rossi')
  assert.equal(blockers(bianca, {}).length, 1)
  assert.equal(blockers(bianca, { confirmed: ['OI-032'] }).length, 0)
  assert.equal(choose(bianca, { omit: ['OI-032'] })?.items.length, 1)
})
test('nobody is copied on their own message', () => {
  const avery = person(groups, 'Avery Stone')
  const sender = avery.senders[1]
  assert.equal(choose({ ...avery, ccName: sender }, { sender })?.cc, '')
})
test('receiving an item makes its draft and its approval out of date', () => {
  const avery = person(groups, 'Avery Stone')
  const later = analyze(receive(book, 'OI-002')).groups.find((g) => g.key === avery.key)
  const review = reviewed({ source: avery, draft: correct(avery) })
  assert.ok(!stale(review, avery) && stale(review, later))
  assert.ok(!approvable(review, later, {}))
  const entry = {
    group: avery,
    draft: review.draft,
    mode: 'AI draft',
    by: avery.sender,
    date: '2026-12-29',
    time: '12:00',
    acknowledged: false,
    kept: [],
  }
  assert.ok(!approvalStale(entry, avery) && approvalStale(entry, later))
})
test('only the rows, the reader and the signature can make a draft out of date', () => {
  const omar = person(groups, 'Omar Haddad')
  const review = reviewed({ source: omar, draft: correct(omar) })
  // Someone to copy changes who gets it, not what it says.
  assert.ok(!stale(review, choose(omar, { cc: 'someone@example.com' })))
  // A longer gap between reminders that leaves this person's stage alone changes nothing either.
  const longer = analyze({ ...book, settings: { ...book.settings, gap: 8 } }).groups
  assert.ok(!stale(reviewed(), person(longer, 'Daniel Cho')))
  const avery = person(groups, 'Avery Stone')
  const signed = choose(avery, { sender: avery.senders.find((s) => s !== avery.sender) })
  assert.ok(stale(reviewed({ source: avery }), signed))
})
test('a manager can overrule a finding, but never on a planted mistake', () => {
  const finding: Finding = { index: 1, words: '', reason: 'Looks wrong.', source: 'ai' }
  const review = reviewed({ findings: [finding] })
  assert.ok(!approvable(review, daniel, {}))
  const answered = keep(review, finding)
  assert.ok(approvable(answered, daniel, {}))
  assert.equal(pillFor(1, answered, false), 'kept')
  const planted = { ...review, planted: { index: 1, before: reviewed() } }
  assert.equal(keep(planted, finding), planted)
  // The answer holds for the same sentence and is asked again for a new one.
  const edited = structuredClone(answered.draft)
  assert.ok(carryKept(answered, edited, [finding])[0].kept)
  edited.sentences[1].text = 'Something else.'
  assert.ok(!carryKept(answered, edited, [finding])[0].kept)
})
test('a greeting is never called verified, and a claim always is something else', () => {
  const words = (text: string) =>
    reviewed({ draft: { subject: 'x', sentences: [{ text, ids: [], fields: [] }] } })
  for (const text of ['Hi Daniel,', 'Thank you,', 'Thanks again.'])
    assert.equal(pillFor(0, words(text), false), 'plain')
  for (const text of ['Thanks for getting back to me.', 'Hi Daniel, it is 10 days late.'])
    assert.equal(pillFor(0, words(text), false), 'verified')
})
test('the finished text has paragraphs and a name, and the mail app gets the rest', () => {
  const avery = choose(person(groups, 'Avery Stone'), {})!
  const all = avery.items.map((i) => i.id)
  const draft = {
    subject: 'Four items & a question',
    sentences: [
      { text: 'Hi Avery,', ids: ['OI-001'], fields: ['name'] },
      { text: 'The first.', ids: ['OI-001'], fields: ['due'] },
      { text: 'More on the first.', ids: ['OI-001'], fields: ['late'] },
      { text: 'The second.', ids: ['OI-002'], fields: ['due'] },
      { text: 'When will they arrive?', ids: all, fields: ['stage'] },
    ],
  }
  const parts = asText(avery, draft).split('\n\n')
  assert.deepEqual(parts, [
    'Hi Avery,',
    'The first. More on the first.',
    'The second.',
    'When will they arrive?',
    avery.sender,
  ])
  const link = new URL(mailto(avery, draft))
  assert.equal(decodeURIComponent(link.pathname), avery.email)
  assert.equal(link.searchParams.get('cc'), avery.cc)
  assert.equal(link.searchParams.get('subject'), draft.subject)
  assert.equal(link.searchParams.get('body')!.replace(/\r/g, ''), asText(avery, draft))
  // The model never sees an address, so none can come from anywhere but the register.
  assert.ok(!JSON.stringify(evidence(avery)).includes('@'))
})
