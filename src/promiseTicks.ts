import { dayNumber } from './dates'
import type { Item } from './types'

export type PromiseTick = { date: string; source: 'Notes' | 'Accepted reply' }
/** Only complete, explicitly recorded dates in promise-related note clauses are usable. */
export function promiseTicks(item: Pick<Item, 'notes' | 'promise'>): PromiseTick[] {
  const ticks: PromiseTick[] = []
  const add = (date: string, source: PromiseTick['source']) => {
    if (dayNumber(date) !== null && !ticks.some((t) => t.date === date && t.source === source))
      ticks.push({ date, source })
  }
  for (const clause of item.notes.split(/[;\n]/)) {
    if (!/\bpromis(?:e|ed|es)\b/i.test(clause)) continue
    for (const match of clause.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) add(match[1], 'Notes')
    const months: Record<string, string> = {
      jan: '01',
      feb: '02',
      mar: '03',
      apr: '04',
      may: '05',
      jun: '06',
      jul: '07',
      aug: '08',
      sep: '09',
      oct: '10',
      nov: '11',
      dec: '12',
    }
    for (const match of clause.matchAll(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})\b/gi,
    )) {
      add(
        `${match[3]}-${months[match[1].slice(0, 3).toLowerCase()]}-${match[2].padStart(2, '0')}`,
        'Notes',
      )
    }
  }
  if (item.promise) add(item.promise, 'Accepted reply')
  return ticks.sort((a, b) => a.date.localeCompare(b.date))
}

/** The register sometimes gives only month and day. Keep the order without placing a year on it. */
export function undatedPromises(notes: string): string[] {
  return notes.split(/[;\n]/).flatMap((line) => {
    const clause = line.match(
      /\bpromised? (?:for )?([A-Za-z]{3,9} \d{1,2}(?:,? then [A-Za-z]{3,9} \d{1,2})*)\s*\.?$/i,
    )?.[1]
    return (
      clause?.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}\b/gi) ?? []
    )
  })
}
