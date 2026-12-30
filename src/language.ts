/**
 * Reads the dates, durations and counts that people write in ordinary emails. Nothing here knows
 * about the register: it only turns words into values that the checker can compare.
 */
import { dayNumber } from './dates.ts'

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const DAYS = 'sun mon tue wed thu fri sat'.split(' ')
export const DAY_NAMES = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
const month =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?'
const weekday =
  '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\b\\.?'
const dayOfMonth = '(\\d{1,2})(?:st|nd|rd|th)?(?![\\d-])'
const year = '(?:,?\\s+(\\d{4}))?'
const lead = `(?:(${weekday}),?\\s+)?(?:the\\s+)?`

const DATE = new RegExp(
  [
    `\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b`,
    `\\b${lead}${dayOfMonth}\\s+(?:of\\s+)?(${month})${year}`,
    `\\b${lead}(${month})\\s+${dayOfMonth}${year}`,
    // "The 2nd submission" is a version, not a day.
    `\\b(?:(${weekday}),?\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s+(?:\\w+\\s+){0,2}?(?:(?:re)?submissions?|rounds?|revisions?|drafts?|versions?|issues?|floors?|levels?|phases?|stages?|times?|reminders?|notes?|requests?|items?)\\b)`,
  ].join('|'),
  'gi',
)

export interface DateMention {
  text: string
  start: number
  end: number
  weekday?: number
  day: number
  /** Missing for "the 14th", which takes its month from the register. */
  month?: number
  year?: number
}

export function findDates(text: string): DateMention[] {
  const out: DateMention[] = []
  for (const m of text.matchAll(DATE)) {
    const g = m.slice(1)
    const wd = g[3] ?? g[7] ?? g[11]
    const name = g[5] ?? g[8]
    const day = Number(g[2] ?? g[4] ?? g[9] ?? g[12])
    const y = g[0] ?? g[6] ?? g[10]
    if (day < 1 || day > 31) continue
    // A full stop belongs to the sentence, not to the date.
    const shown = m[0].replace(/[.,\s]+$/, '')
    out.push({
      text: shown,
      start: m.index,
      end: m.index + shown.length,
      weekday: wd ? DAYS.indexOf(wd.slice(0, 3).toLowerCase()) : undefined,
      day,
      month: g[1]
        ? Number(g[1])
        : name
          ? MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1
          : undefined,
      year: y ? Number(y) : undefined,
    })
  }
  return out
}

/** Dates inside a register note, such as "Promised for Dec 11, then Dec 18". */
export const sameDate = (m: DateMention, iso: string) => {
  const [y, mo, d] = (iso || '').split('-').map(Number)
  return (
    !!d &&
    m.day === d &&
    (m.month === undefined || m.month === mo) &&
    (m.year === undefined || m.year === y)
  )
}
export const weekdayOf = (iso: string) => (((dayNumber(iso) ?? 0) % 7) + 11) % 7

/**
 * Whether a text gives a date the wrong weekday, such as "2026-12-18, a Thursday". An objection
 * from the AI audit that rests on a calendar mistake like this one is not passed on.
 */
export function wrongWeekday(text: string, today: string): boolean {
  // An objection to the weekday in the email itself is about the email, so it stands.
  if (
    /\b(?:the )?(?:email|draft|message|sentence|letter|text) (?:says|said|gives|calls|states|has)\b/i.test(
      text,
    )
  )
    return false
  const named = new RegExp(
    `^[\\s,(]*(?:which |it )?(?:is |was )?an? (${DAY_NAMES.join('|')})\\b`,
    'i',
  )
  return findDates(text).some((m) => {
    const after = named.exec(text.slice(m.end))?.[1]
    const said = after
      ? DAY_NAMES.findIndex((d) => d.toLowerCase() === after.toLowerCase())
      : m.weekday
    if (said === undefined || !m.month) return false
    const year = m.year ?? Number(today.slice(0, 4))
    const two = (n: number) => String(n).padStart(2, '0')
    return weekdayOf(`${year}-${two(m.month)}-${two(m.day)}`) !== said
  })
}

const WORDS: Record<string, number> = {}
'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'
  .split(' ')
  .forEach((w, i) => (WORDS[w] = i))
'first second third fourth fifth sixth seventh eighth ninth tenth'
  .split(' ')
  .forEach((w, i) => (WORDS[w] = i + 1))
Object.assign(WORDS, { no: 0, a: 1, an: 1, once: 1, twice: 2, both: 2, neither: 2, another: 1 })

export const NUMBER =
  '(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)'
export function toNumber(word: string): number {
  const w = word.toLowerCase().replace(/(\d)(?:st|nd|rd|th)$/, '$1')
  if (/^\d+$/.test(w)) return Number(w)
  const [tens, ones] = w.split(/[ -]/)
  return (WORDS[tens] ?? NaN) + (ones ? (WORDS[ones] ?? 0) : 0)
}

export interface Duration {
  text: string
  start: number
  end: number
  /** The day counts this wording can honestly describe. */
  min: number
  max: number
}

const DURATION = new RegExp(
  `(?:\\b(about|around|roughly|some|nearly|almost|just under|under|less than|just over|a little over|slightly over|over|more than|at least|well over|exactly)\\s+)?\\b(a couple of|a few|several|a|an|one full|a full|${NUMBER})\\s+(?:(?:whole|full|calendar)\\s+)?(day|week|month)s?\\b(?:\\s+and\\s+(a|an|one|two|three|four|five|six|\\d)\\s+days?\\b)?`,
  'gi',
)

export function findDurations(text: string): Duration[] {
  return [...text.matchAll(DURATION)].map((m) => {
    const [, hedge = '', amount, unit, extra] = m
    const size = { day: 1, week: 7, month: 30 }[unit.toLowerCase() as 'day' | 'week' | 'month']
    const h = hedge.toLowerCase()
    let min: number
    let max: number
    if (/couple/i.test(amount)) [min, max] = size === 1 ? [2, 3] : [11, 17]
    else if (/few|several/i.test(amount)) [min, max] = size === 1 ? [2, 7] : [16, 32]
    else {
      const n = toNumber(amount.replace(/\s*full$/i, '') || 'one')
      const days = n * size + (extra ? toNumber(extra) : 0)
      const slack = size === 1 || extra || h === 'exactly' ? 0 : size === 7 ? 1 : 3
      ;[min, max] = [days - slack, days + slack]
      const room = size === 1 ? Math.max(1, Math.round(days * 0.1)) : size === 7 ? 3 : 5
      if (/^(?:about|around|roughly|some)$/.test(h)) [min, max] = [days - room, days + room]
      else if (/under|less|nearly|almost/.test(h)) [min, max] = [days - room, days - 1]
      else if (/over|more/.test(h)) [min, max] = [days + 1, days + (size === 1 ? 3 : size - 1)]
      else if (h === 'at least') [min, max] = [days, days + size]
    }
    return { text: m[0], start: m.index, end: m.index + m[0].length, min, max }
  })
}
export const fits = (d: Duration, days: number | null | undefined) =>
  typeof days === 'number' && days >= d.min && days <= d.max

// Words that say little about which document is meant.
const FILLER = new Set(
  'the a an of to for per in on and or with from by at final draft revised updated update consolidated coordinated detailed'.split(
    ' ',
  ),
)
const stem = (w: string) =>
  w
    .toLowerCase()
    .replace(/['’]s$/, '')
    .replace(/(?:ations?|ions?|ings?|ments?|ed|es|s)$/, '')
    .slice(0, 7)
const wordsOf = (s: string) => (s.match(/[A-Za-z][A-Za-z'’]+/g) ?? []).filter((w) => w.length > 1)
export const keywords = (s: string) =>
  wordsOf(s)
    .filter((w) => !FILLER.has(w.toLowerCase()))
    .map(stem)

// "calcs" is still "calculations".
const alike = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))

const GLUE = /^(?:the|a|an|of|to|for|per|in|on|and|or|with|from|by|at)$/i
/** Two neighbouring words that both come from the name, one of them more than an adjective. */
function pairAt(text: string, name: string): number {
  const own = wordsOf(name).filter((w) => !GLUE.test(w))
  const from = (w: string) => own.some((o) => stem(o) === stem(w))
  const words = [...text.matchAll(/[A-Za-z][A-Za-z'’]+/g)]
  const hit = words.findIndex((m, i) => {
    const next = words[i + 1]
    return (
      !!next &&
      next.index === m.index + m[0].length + 1 &&
      stem(m[0]) !== stem(next[0]) &&
      !FILLER.has(next[0].toLowerCase()) &&
      from(m[0]) &&
      from(next[0])
    )
  })
  return hit < 0 ? -1 : words[hit].index
}

/** Where `text` talks about a named thing, in full or shortened the way people shorten it. */
export function mentionAt(text: string, name: string, share = 0.5): number {
  if (!name) return -1
  const exact = text.toLowerCase().indexOf(name.toLowerCase())
  if (exact >= 0) return exact
  // "Revised grading plan, sheet C-201" is mostly called "the grading plan".
  const short = name.split(/[,(]|\s(?:for|per|in)\s/)[0]
  const core = [...new Set(keywords(short).length ? keywords(short) : keywords(name))]
  const all = [...new Set(keywords(name))]
  const hits = new Map<string, number>()
  for (const m of text.matchAll(/[A-Za-z][A-Za-z'’]+/g)) {
    const s = stem(m[0])
    const word = all.find((w) => alike(w, s))
    if (word && !hits.has(word)) hits.set(word, m.index)
  }
  // "The consolidated comments" is enough for "Consolidated 2nd submission comments".
  const pair = pairAt(text, name)
  if (pair >= 0) return pair
  const needed = Math.max(Math.min(2, core.length), Math.ceil(core.length * share))
  if (hits.size < needed || ![...hits.keys()].some((s) => core.includes(s))) return -1
  return Math.min(...hits.values())
}
