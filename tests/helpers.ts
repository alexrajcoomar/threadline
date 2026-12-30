import { readFile } from 'node:fs/promises'
import { analyze } from '../src/engine'
import type { Chase, Draft } from '../src/types'
import { readBook } from '../src/workbook'

export const sampleBook = async () =>
  readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)
export const sampleGroups = async () => analyze(await sampleBook()).groups
export const person = (groups: Chase[], name: string): Chase => {
  const found = groups.find((g) => g.name === name)
  if (!found) throw new Error(`${name} has no follow-up in the sample workbook`)
  return found
}
/** A plain, correct draft for anyone in the sample, to add one sentence to. */
export const correct = (group: Chase): Draft => ({
  subject: group.items.length > 1 ? 'Outstanding items' : group.items[0].title,
  sentences: [
    ...group.items.map((i) => ({
      text: `${i.title} was due on ${i.due}${i.blocking ? ` and is holding up ${i.blocking}` : ''}.`,
      ids: [i.id],
      fields: ['title', 'due', ...(i.blocking ? ['blocking'] : [])],
    })),
    {
      text: 'When will this be delivered?',
      ids: group.items.map((i) => i.id),
      fields: ['stage'],
    },
  ],
})
export const withSentence = (group: Chase, text: string): Draft => {
  const draft = correct(group)
  draft.sentences.push({ text, ids: group.items.map((i) => i.id), fields: ['stage'] })
  return draft
}
