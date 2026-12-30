import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { auditedTone, inTone } from '../server/ai'
import { evidence } from '../src/aiInput'
import { check } from '../src/checker'
import { checked, Compare, ownTone, sides, slot, twoPeople } from '../src/Compare'
import { stale, type Review } from '../src/review'
import { savedReview, savedTone, savedTones } from '../src/saved'
import type { Chase, Draft, Tone } from '../src/types'
import { correct, person, sampleGroups } from './helpers'

const groups = await sampleGroups()
const sofia = person(groups, 'Sofia Marchetti')
const daniel = person(groups, 'Daniel Cho')
/** A letter as the app holds it once the AI has written it and both checks have answered. */
const letter = (g: Chase, over: Partial<Review> = {}, draft: Draft = correct(g)): Review => ({
  source: g,
  mode: 'AI',
  draft,
  attempts: [],
  findings: [],
  audit: 'done',
  ...over,
})
const inOther = (g: Chase, over: Partial<Review> = {}) => {
  const tone: Tone = ownTone(g) === 'firm' ? 'friendly' : 'firm'
  return { [slot(g.key, tone)]: letter({ ...g, tone }, over) }
}
const none = () => {}
/** As the app is before "npm run save-tones" has kept any letter in the other tone. */
const withoutSavedTones = (work: () => void) => {
  const kept = savedTones.drafts.splice(0)
  try {
    work()
  } finally {
    savedTones.drafts.push(...kept)
  }
}
const page = (props: Partial<Parameters<typeof Compare>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(Compare, {
      groups,
      letters: {},
      runs: {},
      errors: {},
      queued: [],
      onChoose: none,
      write: none,
      stop: none,
      use: none,
      ...props,
    }),
  )

test('with AI off, the comparison shows Sofia in both tones, from two real saved letters', () => {
  const html = page()
  assert.match(html, /<h1>Friendly beside firm<\/h1>/)
  assert.match(html, /Same person, same facts, two tones/)
  assert.equal(html.match(/To Sofia Marchetti/g)!.length, 2)
  // Each keeps its own date, and neither can be taken for a letter from this session.
  assert.match(html, /Saved example, 30 Dec 2026.*Saved example, 29 Dec 2026/)
  assert.doesNotMatch(html, /with AI|Written in this session/)
  for (const [g, tone] of [
    [sofia, 'friendly'],
    [daniel, 'firm'],
  ] as const) {
    const saved = savedTone(g, tone)!
    assert.ok(checked(saved, g), g.name)
    assert.deepEqual(check({ ...g, tone }, saved.draft), [])
  }
  // Nobody else has both, so nobody else is offered.
  assert.deepEqual(
    [...html.matchAll(/<option value="[^"]*"[^>]*>([^<]*)/g)].map((m) => m[1]),
    ['Sofia Marchetti', 'Daniel Cho'],
  )
})
test('two people stand side by side when no one has two saved letters', () =>
  withoutSavedTones(() => {
    const pair = twoPeople(groups, {})!
    assert.deepEqual(
      pair.map((s) => [s.tone, s.g.name, s.g.stage]),
      [
        ['friendly', 'Daniel Cho', 'Reminder 1'],
        ['firm', 'Sofia Marchetti', 'Reminder 2'],
      ],
    )
    for (const s of pair) {
      assert.equal(s.review!.mode, 'Saved')
      assert.deepEqual(s.review!.draft, savedReview(s.g)!.draft)
      assert.ok(checked(s.review, s.g))
    }
    const html = page()
    assert.match(html, /<h1>Friendly beside firm<\/h1>/)
    assert.match(html, /To Daniel Cho/)
    assert.match(html, /To Sofia Marchetti/)
    // Nobody can take the two for one person in two tones.
    assert.match(
      html,
      /Two people, two histories: Daniel has had no reminder yet, Sofia has had one reminder already/,
    )
    assert.match(html, /Friendly, to Daniel Cho.*Firm, to Sofia Marchetti/)
    assert.equal(html.match(/Saved example, 29 Dec 2026/g)!.length, 2)
    assert.doesNotMatch(html, /with AI|Same person/)
  }))
test('one person in two tones needs two letters that both passed both checks', () =>
  withoutSavedTones(() => {
    const two = (over: Partial<Review>) => page({ letters: inOther(sofia, over) })
    assert.match(two({}), /Same person, same facts, two tones/)
    assert.doesNotMatch(two({}), /, to Sofia Marchetti<\/h2>/)
    const finding = { index: 0, words: 'x', reason: 'Too harsh.', source: 'ai' as const }
    for (const over of [
      { audit: 'failed' as const },
      { audit: 'skipped' as const },
      { audit: 'none' as const },
      { findings: [finding] },
      // Overruled by the manager is not the same as passed.
      { findings: [{ ...finding, kept: true }] },
      { edited: true },
      { mode: 'Manual' as const },
    ])
      assert.doesNotMatch(two(over), /Same person/, JSON.stringify(over))
  }))
test('live AI writes the missing tone, and never fills the gap with anything else', () =>
  withoutSavedTones(() => {
    const status = { configured: true, label: 'AI', seconds: 120, detail: '', others: [] } as never
    const html = page({ status })
    assert.match(html, /Write both with AI/)
    const written = page({ status, letters: { [sofia.key]: letter(sofia) } })
    assert.match(written, /Write the friendly one with AI/)
    assert.match(html, /Not written yet\./)
    const friendly = sides(sofia, {}).find((s) => s.tone === 'friendly')!
    assert.equal(friendly.review, undefined)
    assert.equal(friendly.slot, sofia.key + '|friendly')
  }))
test('live AI can write both afresh over two saved examples', () => {
  const status = { configured: true, label: 'AI', seconds: 120, detail: '', others: [] } as never
  const html = page({ status })
  assert.equal(html.match(/Saved example/g)!.length, 2)
  assert.match(html, /Write both with AI/)
})
test('a failed letter from this session is shown, not covered by a saved one', () => {
  const [friendly] = sides(sofia, inOther(sofia, { audit: 'failed' }))
  assert.equal(friendly.review!.mode, 'AI')
  assert.ok(!checked(friendly.review, sofia))
})
test('a chosen tone keeps its own letter when the two change places', () => {
  const [soft] = Object.values(inOther(sofia))
  const letters = { [sofia.key]: soft, [slot(sofia.key, 'firm')]: letter(sofia) }
  const [friendly, firm] = sides(sofia, letters)
  assert.equal(friendly.review, soft)
  assert.equal(firm.review, letters[slot(sofia.key, 'firm')])
  assert.equal(sides(daniel, {}).find((s) => s.tone === 'friendly')!.slot, daniel.key)
})
test('the tone reaches the writer and the audit only when the manager asks for it', () => {
  assert.equal(inTone(sofia), '')
  assert.equal(auditedTone(sofia), '')
  assert.ok(!('tone' in evidence(sofia)))
  const soft = { ...sofia, tone: 'friendly' as const }
  assert.equal((evidence(soft) as { tone?: string }).tone, 'friendly')
  assert.match(inTone(soft), /asked for a friendly version/)
  assert.match(auditedTone(soft), /friendly version, whatever the stage/)
  // The rows are the same, so a change of tone alone never makes a letter out of date.
  assert.equal(stale(letter(soft), sofia), false)
})
test('the rules hold a letter in either tone to the same facts', () => {
  const soft = { ...sofia, tone: 'friendly' as const }
  const draft = correct(sofia)
  const ask = draft.sentences.at(-1)!
  ask.text = 'Do you have a rough idea of when it might be ready?'
  assert.deepEqual(check(soft, draft), [])
  draft.sentences[0].text = draft.sentences[0].text.replace(sofia.items[0].due, '2026-12-12')
  assert.equal(check(soft, draft)[0].index, 0)
})
test('a saved letter in the other tone is a real one that passed, or it is not there', () => {
  for (const g of groups) {
    const other: Tone = ownTone(g) === 'firm' ? 'friendly' : 'firm'
    const saved = savedTone(g, other)
    if (!saved || !checked(saved, g)) continue
    assert.deepEqual(check({ ...g, tone: other }, saved.draft), [], g.name)
    assert.ok(saved.calls!.length >= 2 && saved.calls!.every((c) => /^grok-/.test(c.model)))
    assert.ok(!/[—–]/.test(JSON.stringify(saved.draft)), g.name)
  }
  assert.ok(savedTones.ranAt || !savedTones.drafts.length)
})
