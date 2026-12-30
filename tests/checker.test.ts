import assert from 'node:assert/strict'
import test from 'node:test'
import { check } from '../src/checker'
import { wrongWeekday } from '../src/language'
import { plantedSentences, plant } from '../src/plant'
import type { Draft } from '../src/types'
import { correct, person, sampleGroups, withSentence } from './helpers'

const groups = await sampleGroups()
const flagged = (name: string, text: string) => {
  const group = person(groups, name)
  const draft = withSentence(group, text)
  return check(group, draft).filter((f) => f.index === draft.sentences.length - 1)
}

test('a plain correct draft passes for everyone who is due a follow-up', () => {
  for (const group of groups) assert.deepEqual(check(group, correct(group)), [], group.name)
})

// Ordinary, true sentences. Flagging one of these is a false alarm.
const fine: Record<string, string[]> = {
  'Daniel Cho': [
    'Could you let me know when you expect to send it?',
    'I hope you had a good holiday.',
    'If you have already sent it, thank you, and please ignore this.',
    'If anything is holding you up, tell me and I will try to help.',
    'I wanted to check on the unit area schedule in spreadsheet format we asked for on December 11.',
    'It is now 10 days past its due date.',
    'It was due on Saturday, December 19.',
    'It is a week and a half late now.',
    'We need it for the lender package.',
    'The lender package is waiting on it.',
    'Could you confirm whether it has been sent?',
    'If you are waiting on something from us, please tell me.',
    'We asked for this in December.',
  ],
  'Sofia Marchetti': [
    'I wrote to you on December 21 about this.',
    'This is my second note about the coordinated floor plans.',
    'I sent a reminder on December 21, eight days ago, and have not had the plans yet.',
    'The plans are now 11 days overdue.',
    'We cannot submit the building permit application without them.',
    'I reminded you once already, on December 21.',
    'Can you confirm the date you will deliver them?',
  ],
  'Avery Stone': [
    'We still need the response to the Town engineering comments for the 2nd stormwater submission on Project Alder, due December 7.',
    'I am writing about four overdue items across three projects.',
    'You had expected to send the stormwater response by the 11th and then the 18th.',
    'I last asked about the grading plan on December 17.',
    'I have copied Renee Okafor.',
    'I have copied Renee Okafor and Project Alder is the priority.',
    'Renee Okafor is copied on this email.',
    'You promised it for December 11 and then December 18, and both dates have passed.',
    'I have reminded you twice, most recently on December 18.',
    'The servicing brief update was due on December 22 and the fee proposal on December 24.',
    'Both the response and the grading plan are holding up the site plan resubmission.',
    'I have copied Renee Okafor because the first of these has now had two reminders.',
  ],
  'Colette Baird': [
    'Do you have a confirmed date for the public meeting on Birch yet?',
    'I sent a note about the consolidated comments on the 18th; the public meeting date is something I am raising for the first time.',
  ],
  'Omar Haddad': ['The transportation response was due just before Christmas, on the 23rd.'],
  'Liam Gauthier': [
    'My reminder of December 19 may have got buried before the holidays, so I am trying again.',
  ],
  'Felix Arsenault': [
    'Good morning Felix, this is Dana Kessler calling.',
    'Leave a message if there is no answer.',
  ],
}
for (const [name, sentences] of Object.entries(fine))
  test(`true sentences to ${name} are left alone`, () => {
    for (const text of sentences) assert.deepEqual(flagged(name, text), [], text)
  })

// One wrong fact each. The pattern is the correction the reader should see.
const wrong: [string, string, RegExp][] = [
  ['Daniel Cho', 'It was due back on December 9.', /December 19 as the due date/],
  ['Daniel Cho', 'It was due on December 11.', /December 11 is the request date/],
  ['Daniel Cho', 'It was due on Friday, December 19.', /December 19 is a Saturday/],
  ['Daniel Cho', 'It is now three weeks late.', /10 days late/],
  ['Daniel Cho', 'We asked for it back in November.', /no November date/],
  ['Daniel Cho', 'I am following up on my earlier note.', /No reminder has been sent/],
  ['Daniel Cho', 'I have written to you about this before.', /No reminder has been sent/],
  ['Daniel Cho', 'The building permit is waiting on it.', /“Lender package”/],
  ['Daniel Cho', 'Please get it to me by Friday.', /sets no new deadline/],
  ['Daniel Cho', 'You told me last week it was nearly done.', /no reply or message/],
  ['Daniel Cho', 'Thank you for agreeing to send this.', /no call, meeting or agreement/],
  ['Daniel Cho', 'I need it on Project Cedar.', /The register says Project Elm/],
  ['Daniel Cho', 'Hi Sofia,', /for Daniel Cho, not Sofia/],
  ['Daniel Cho', 'I am escalating this today.', /not escalation/],
  ['Daniel Cho', 'There are two items outstanding with you.', /has 1 item due/],
  ['Daniel Cho', 'Your delay is unacceptable.', /blames or threatens/],
  ['Sofia Marchetti', 'I have now sent you three reminders.', /shows 1 reminder .* says 3/],
  ['Sofia Marchetti', 'This is our first request for this item.', /already sent/],
  ['Sofia Marchetti', 'My last note went out on December 11.', /December 21 as the last reminder/],
  ['Sofia Marchetti', 'It has been two weeks since my last reminder.', /8 days ago/],
  ['Sofia Marchetti', 'You promised these for last week.', /no promise or agreement/],
  ['Sofia Marchetti', 'Send them within 48 hours.', /sets no new deadline/],
  ['Avery Stone', 'I have copied Dana Kessler.', /copied is Renee Okafor/],
  ['Avery Stone', 'I have copied Sam Reyes.', /copied is Renee Okafor/],
  ['Avery Stone', 'I have copied Renee Okafor and Sam Reyes.', /not Sam Reyes/],
  ['Avery Stone', 'You told me on the phone that it was finished.', /no call, meeting/],
  ['Avery Stone', 'The servicing brief update is 22 days late.', /7 days late/],
  ['Avery Stone', 'The fee proposal was due on December 22.', /For “Fee proposal/],
  ['Avery Stone', 'Please also send OI-099.', /not part of this follow-up/],
  [
    'Avery Stone',
    'The fee proposal for detailed design is holding up the site plan resubmission.',
    /OI-004 holds up “Consultant award”/,
  ],
  ['Avery Stone', 'The stormwater response is nearly a month late.', /22 days late/],
  ['Daniel Cho', 'I know I have asked about the unit areas once already.', /shows 0 reminders/],
  ['Liam Gauthier', 'I sent you a reminder last Monday.', /December 19 .* a Saturday/],
  ['Omar Haddad', 'Thanks for getting back to me about the traffic study.', /No reply/],
  ['Felix Arsenault', 'I left you a voicemail about it.', /no call, meeting or agreement/],
  ['Felix Arsenault', 'As I said in my email, the land transfer needs it.', /No reminder has been/],
  ['Omar Haddad', 'I have chased the transportation comments response twice now.', /0 reminders/],
  ['Sofia Marchetti', 'I am asking about the floor plans for levels 2 to 8.', /“levels 2 to 6”/],
  [
    'Sofia Marchetti',
    "If we don't receive them soon, we'll have to look at another architect.",
    /blames or threatens/,
  ],
]
test('each planted wrong fact is caught with the correction', () => {
  for (const [name, text, reason] of wrong)
    assert.match(
      flagged(name, text)
        .map((f) => f.reason)
        .join(' '),
      reason,
      text,
    )
})
test('a finding points at the words and the register cell', () => {
  const [f] = flagged('Sofia Marchetti', 'I have now sent you three reminders.')
  assert.equal(f.words, 'three reminders')
  assert.deepEqual(f.cell, { id: 'OI-007', field: 'reminders' })
})

test('coverage: every item due must be named, and nothing else', () => {
  const avery = person(groups, 'Avery Stone')
  const short: Draft = { ...correct(avery), sentences: correct(avery).sentences.slice(1) }
  assert.match(check(avery, short)[0].reason, /never mentions “Response to Town/)
  const tomas = person(groups, 'Tomas Lindqvist')
  const waiting = tomas.excluded!.find((i) => i.id === 'OI-006')!
  assert.match(
    check(tomas, withSentence(tomas, `Please also send the ${waiting.title}.`))[0].reason,
    /not due a follow-up with this person today/,
  )
})
test('a sheet number names its drawing', () => {
  const avery = person(groups, 'Avery Stone')
  const draft = correct(avery)
  draft.sentences[1].text = 'On Alder, sheet C-201 was due on December 15.'
  assert.deepEqual(
    check(avery, draft).filter((f) => f.index < 0),
    [],
  )
})
test('a firm message must ask for a date, and an escalation must say what is held up', () => {
  const sofia = person(groups, 'Sofia Marchetti')
  const silent = { ...correct(sofia), sentences: correct(sofia).sentences.slice(0, 1) }
  assert.match(check(sofia, silent)[0].reason, /has to ask when/)
  const wesley = person(groups, 'Wesley Tan')
  const draft = correct(wesley)
  draft.sentences[0].text = draft.sentences[0].text.replace(/ and is holding up.*/, '.')
  assert.match(check(wesley, draft)[0].reason, /has to say what is held up/)
})
test('shortened titles in a subject line are not read as claims', () => {
  const omar = person(groups, 'Omar Haddad')
  const draft = correct(omar)
  draft.subject = 'Traffic impact study and transportation comments'
  assert.deepEqual(check(omar, draft), [])
})
test('a subject may count the items it does not name', () => {
  const avery = person(groups, 'Avery Stone')
  const subject = (text: string) => check(avery, { ...correct(avery), subject: text })
  assert.deepEqual(subject('Alder stormwater response plus three items'), [])
  assert.match(subject('Your three outstanding items')[0].reason, /4 items due/)
})
test('internal stage names do not belong in a message', () => {
  assert.match(
    flagged('Avery Stone', 'The grading plan is at stage Reminder two.')[0].reason,
    /internal stage name/,
  )
})
test('every mistake behind the plant button is caught, for everyone', () => {
  for (const group of groups)
    for (const [turn] of plantedSentences(group).entries()) {
      const planted = plant(group, correct(group), turn)
      const hits = check(group, planted.draft).filter((f) => f.index === planted.index)
      assert.ok(hits.length, `${group.name}: ${planted.draft.sentences[planted.index].text}`)
      assert.ok(check(group, planted.draft).every((f) => f.index === planted.index))
    }
})
test('an objection that gets the weekday wrong is recognised', () => {
  const today = '2026-12-29'
  assert.ok(wrongWeekday('The due date is 2026-12-18, a Thursday, not the Friday before.', today))
  assert.ok(wrongWeekday('The register shows Thursday, December 18.', today))
  assert.ok(!wrongWeekday('The due date is 2026-12-18, a Friday.', today))
  assert.ok(!wrongWeekday('The email says Thursday, December 18, but it is a Friday.', today))
  assert.ok(!wrongWeekday('The register shows December 18 as the due date.', today))
})
