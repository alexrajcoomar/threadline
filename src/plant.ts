import type { Chase, Draft, Sentence } from './types'
import { check } from './checker'
import { addDays, dayNumber, formatLong } from './dates'

/**
 * Mistakes for the "Plant a sample mistake" button. Each one is a sentence that sounds fine and is
 * wrong for this person's rows. It exists to test the checker on demand, never to fill in for AI.
 */
export function plantedSentences(group: Chase): Sentence[] {
  const item = group.items.find((i) => i.stage === group.stage && i.reminders > 0) ?? group.items[0]
  const count = item.reminders + 1
  const words = ['', 'one reminder', 'two reminders', 'three reminders', 'four reminders']
  const wrongDue = (() => {
    let day = addDays(item.due, -3)
    while (group.items.some((i) => [i.due, i.requested, i.last].includes(day)))
      day = addDays(day, -1)
    return day
  })()
  const span = (dayNumber(item.settings.today) ?? 0) - (dayNumber(item.due) ?? 0)
  return [
    {
      text: `I have already sent you ${words[count] ?? count + ' reminders'} about it.`,
      ids: [item.id],
      fields: ['reminders'],
    },
    { text: 'I need it on my desk by Friday.', ids: [item.id], fields: ['due'] },
    {
      text: `It was due on ${formatLong(wrongDue)}, ${span + 3} days ago.`,
      ids: [item.id],
      fields: ['due', 'late'],
    },
  ]
}

/** The same sentence with one fact changed, if it states the fact plainly enough to change. */
function spoil(
  group: Chase,
  draft: Draft,
  mistake: Sentence,
): { draft: Draft; index: number } | null {
  const item = group.items.find((i) => i.id === mistake.ids[0])!
  const more = ['', 'two', 'three', 'four', 'five'][item.reminders] ?? String(item.reminders + 1)
  const said = ['', '(?:one|a) reminder', 'two reminders', 'three reminders', 'four reminders']
  const swap = (text: string) => {
    if (mistake.fields.includes('reminders'))
      return item.reminders
        ? text
            .replace(new RegExp(`\\b${said[item.reminders]}\\b`), `${more} reminders`)
            .replace(
              item.reminders === 1 ? /\bonce\b/ : /\btwice\b/,
              item.reminders === 1 ? 'twice' : 'three times',
            )
        : text
    const wrongDue = /[A-Z][a-z]+ \d{1,2}/.exec(mistake.text)?.[0]
    return wrongDue ? text.replace(formatLong(item.due), wrongDue) : text
  }
  for (const [index, s] of draft.sentences.entries()) {
    if (!index || !s.ids.includes(item.id)) continue
    const text = swap(s.text)
    if (text === s.text) continue
    const sentences = draft.sentences.map((old, i) => (i === index ? { ...s, text } : old))
    const spoiled = { ...draft, sentences }
    if (check(group, spoiled).some((f) => f.index === index)) return { draft: spoiled, index }
  }
  return null
}

/**
 * Put one mistake into a draft. Changing a sentence that is already there reads best. Otherwise the
 * mistake goes right after the first sentence about the same item.
 */
export function plant(
  group: Chase,
  draft: Draft,
  turn: number,
): { draft: Draft; index: number; claimedReminders?: number } {
  const options = plantedSentences(group)
  const sentence = options[turn % options.length]
  const spoiled = spoil(group, draft, sentence)
  const claim = sentence.fields.includes('reminders')
    ? { claimedReminders: group.items.find((i) => i.id === sentence.ids[0])!.reminders + 1 }
    : {}
  if (spoiled) return { ...spoiled, ...claim }
  const about = draft.sentences.findIndex(
    (s, i) => i > 0 && s.ids.length === 1 && s.ids[0] === sentence.ids[0],
  )
  const index = about < 0 ? Math.min(2, draft.sentences.length) : about + 1
  const sentences = [...draft.sentences]
  sentences.splice(index, 0, sentence)
  return { draft: { ...draft, sentences }, index, ...claim }
}
