import type { Book, Item, Proposal } from './types'
import { receive, updateItem } from './changes.ts'
import { addDays, dayNumber, formatLong } from './dates.ts'

const words = (s: string) =>
  (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (word) =>
      word.length >= 3 &&
      !new Set([
        'the',
        'and',
        'for',
        'with',
        'this',
        'that',
        'from',
        'will',
        'have',
        'has',
        'are',
        'was',
        'our',
        'your',
        'item',
        'please',
        'attached',
        'send',
        'update',
        'final',
        'draft',
      ]).has(word),
  )
const isoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
}
function datesIn(text: string): string[] {
  const result = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((m) => m[0])
  const months =
    'january february march april may june july august september october november december'.split(
      ' ',
    )
  const pattern =
    /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)|(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?)\s*,?\s*(\d{4})\b/gi
  for (const m of text.matchAll(pattern)) {
    const month = months.findIndex((name) => name.startsWith((m[2] || m[3]).toLowerCase())) + 1
    result.push(
      `${m[5]}-${String(month).padStart(2, '0')}-${String(m[1] || m[4]).padStart(2, '0')}`,
    )
  }
  return result.filter(isoDate)
}
function itemMatches(quote: string, items: Item[]): Item[] {
  const text = quote.toLowerCase()
  const explicit = items.filter(
    (item) =>
      (item.id &&
        new RegExp(
          `(^|[^a-z0-9])${item.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`,
          'i',
        ).test(quote)) ||
      (item.title && text.includes(item.title.toLowerCase())),
  )
  if (explicit.length) return explicit
  const quoted = new Set(words(quote))
  return items.filter(
    (item) => new Set(words(item.title).filter((word) => quoted.has(word))).size >= 2,
  )
}

/** Convert unverified or ambiguous proposals into questions for the project manager. */
export function validateProposals(reply: string, items: Item[], proposals: Proposal[]): Proposal[] {
  return proposals.map((proposal) => {
    const p: Proposal = {
      id: proposal.id || '',
      quote: proposal.quote || '',
      action: proposal.action,
      value: proposal.value || '',
    }
    const clarify = (reason: string, clearId = false): Proposal => ({
      ...p,
      id: clearId ? '' : p.id,
      action: 'clarify',
      value: reason,
    })
    if (!p.quote.trim() || !reply.includes(p.quote))
      return clarify('The proposed evidence is not an exact quote from the reply.', true)
    if (
      /\b(?:ignore|disregard|override|system prompt|instructions?|developer message)\b/i.test(
        p.quote,
      )
    )
      return clarify(
        'This text may contain instructions; confirm what update, if any, is intended.',
        true,
      )
    const matches = itemMatches(p.quote, items)
    // The AI's own question is worth more than ours.
    if (p.action === 'clarify' && p.value.trim())
      return matches.length === 1 && matches[0].id === p.id ? p : { ...p, id: '' }
    if (
      matches.length !== 1 ||
      matches[0].id !== p.id ||
      items.filter((item) => item.id === p.id).length !== 1
    )
      return clarify(
        'The quote does not identify exactly one matching item; choose the item or clarify the reply.',
        true,
      )
    if (p.action === 'clarify') return p
    if (p.action === 'received') {
      if (
        !/\b(?:attached|enclosed|received|provided|submitted|sent|delivered)\b/i.test(p.quote) ||
        /\b(?:not|isn.t|wasn.t|never|will|shall|going to|plan to|not yet|soon)\b/i.test(p.quote) ||
        /\b(?:sent|forwarded|given|delivered)\s+to\s+(?:a |the |my |our |another )?(?:colleague|coworker|team|third party)\b/i.test(
          p.quote,
        )
      )
        return clarify('The quote does not clearly confirm the item has already been supplied.')
      return { ...p, value: '' }
    }
    if (p.action === 'promise') {
      const dates = datesIn(p.quote)
      if (
        !isoDate(p.value) ||
        dates.length !== 1 ||
        dates[0] !== p.value ||
        !/\b(?:will|expect|promise|deliver|provide|send|submit|ready|available)\b/i.test(p.quote) ||
        /\b(?:not|cannot|can.t|might|maybe|perhaps|unsure|uncertain)\b/i.test(p.quote)
      )
        return clarify(
          'The quote does not clearly support one complete promised date; confirm the date and item.',
        )
      return p
    }
    if (p.action === 'note') {
      if (
        !p.value.trim() ||
        !p.quote.includes(p.value) ||
        /\b(?:maybe|perhaps|not sure|unclear|some(?:thing|one)|later|soon)\b/i.test(p.value)
      )
        return clarify('Confirm the specific update before adding a note.')
      return p
    }
    return clarify('The proposed action is not recognised.')
  })
}

/** Apply a reviewed proposal to a new book; the original remains available for undo. */
export function applyProposal(book: Book, proposal: Proposal): Book {
  if (proposal.action === 'clarify') return book
  if (proposal.action === 'received') return receive(book, proposal.id)
  if (proposal.action === 'promise') {
    if (!isoDate(proposal.value))
      throw new Error('A promised date must be a valid YYYY-MM-DD date.')
    const item = book.items.find((i) => i.id === proposal.id)
    const history =
      item?.promise && item.promise !== proposal.value
        ? { notes: [item.notes, 'Previous promise: ' + item.promise].filter(Boolean).join('\n') }
        : {}
    return updateItem(book, proposal.id, { ...history, promise: proposal.value })
  }
  if (proposal.action === 'note') {
    if (!proposal.value.trim()) throw new Error('A note cannot be empty.')
    const item = book.items.find((candidate) => candidate.id === proposal.id)
    if (!item) throw new Error(`Item ${proposal.id} not found`)
    return updateItem(book, proposal.id, {
      notes: [item.notes.trim(), proposal.value.trim()].filter(Boolean).join('\n'),
    })
  }
  throw new Error('Unknown proposal action.')
}

/** Warn when a manual or edited reply update contradicts the quoted words. */
export function replyContradictions(reply: string, proposal: Proposal, today = ''): string[] {
  const warnings: string[] = []
  const quote = proposal.quote || ''
  if (!quote.trim() || !reply.includes(quote)) {
    warnings.push('The supporting quote does not match the pasted reply.')
    return warnings
  }
  if (proposal.action === 'received') {
    if (
      /\b(?:not|isn.t|wasn.t|haven.t|hasn.t|didn.t|never|will|shall|going to|plan to|not yet|soon|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday))\b/i.test(
        quote,
      )
    ) {
      warnings.push(
        'Contradiction: the quoted words say this item is not ready, not sent, or will be sent later.',
      )
    } else if (
      !/\b(?:attached|enclosed|received|provided|submitted|sent|delivered)\b/i.test(quote)
    ) {
      warnings.push(
        'The quoted words do not explicitly state that the item has already been sent or attached.',
      )
    }
  } else if (proposal.action === 'promise') {
    if (/\b(?:not|cannot|can.t|might|maybe|perhaps|unsure|uncertain)\b/i.test(quote)) {
      warnings.push('The quoted words express uncertainty or negation rather than a firm promise.')
    }
    if (
      proposal.value &&
      isoDate(proposal.value) &&
      !datesIn(quote).includes(proposal.value) &&
      !loose(quote, today).some((d) => d.iso === proposal.value)
    ) {
      warnings.push('The promised date does not appear explicitly in the quoted words.')
    }
  } else if (proposal.action === 'note') {
    if (proposal.value.trim() && !quote.includes(proposal.value.trim())) {
      warnings.push('The note text does not appear verbatim in the quoted words.')
    }
  }
  return warnings
}

/** Preview only fields that this proposal would change. */
export function replyDiff(
  book: Book,
  proposal: Proposal,
): { field: string; before: string; after: string }[] {
  const item = book.items.find((i) => i.id === proposal.id)
  if (!item || proposal.action === 'clarify') return []
  try {
    const next = applyProposal(book, proposal).items.find((i) => i.id === proposal.id)
    if (!next) return []
    const fields: { key: keyof Item; label: string }[] =
      proposal.action === 'received'
        ? [
            { key: 'status', label: 'Status' },
            { key: 'received', label: 'Date received' },
          ]
        : proposal.action === 'promise'
          ? [
              { key: 'promise', label: 'Promised date' },
              { key: 'notes', label: 'Notes' },
            ]
          : [{ key: 'notes', label: 'Notes' }]
    return fields.flatMap(({ key, label }) => {
      const before = String(item[key] ?? '')
      const after = String(next[key] ?? '')
      return before === after ? [] : [{ field: label, before, after }]
    })
  } catch {
    return []
  }
}

const MONTHS =
  'January|February|March|April|May|June|July|August|September|October|November|December'.split('|')
const DAYS = 'Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday'.split('|')
const full = (iso: string) => `${formatLong(iso)}, ${iso.slice(0, 4)}`
type Loose = { iso: string; words: string; why: string }
/**
 * Dates people write without a year, or as a weekday. Counted from the register's own date, and
 * only offered as a question. "Next Friday" and "end of the week" mean different days to different
 * people, so those are left to the manager.
 */
function loose(text: string, today: string): Loose[] {
  if (!isoDate(today)) return []
  const found: Loose[] = []
  const add = (words: string, iso: string, why: string) => {
    if (!found.some((d) => d.iso === iso)) found.push({ iso, words, why })
  }
  const short = MONTHS.map(
    (m) => `${m.slice(0, 3)}(?:${m.slice(3) || ''})?${m === 'September' ? 't?' : ''}`,
  )
  const month = short.join('|')
  const pattern = new RegExp(
    `\\b(?:(${month})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${month}))\\b(?!\\s*,?\\s*\\d{4})`,
    'gi',
  )
  for (const m of text.matchAll(pattern)) {
    const at = MONTHS.findIndex(
      (name) => name.slice(0, 3).toLowerCase() === (m[1] ?? m[4]).slice(0, 3).toLowerCase(),
    )
    const day = `${String(at + 1).padStart(2, '0')}-${(m[2] ?? m[3]).padStart(2, '0')}`
    const year = Number(today.slice(0, 4))
    const iso = [year, year + 1].map((y) => `${y}-${day}`).find((d) => isoDate(d) && d >= today)
    // Half a year ahead or more is as likely to be a date that has just passed.
    if (iso && dayNumber(iso)! - dayNumber(today)! < 180)
      add(m[0], iso, `“${m[0]}” has no year. The next one is ${full(iso)}.`)
  }
  for (const m of text.matchAll(new RegExp(`\\b(next\\s+)?(${DAYS.join('|')})\\b`, 'gi'))) {
    if (m[1]) continue
    const want = DAYS.findIndex((d) => d.toLowerCase() === m[2].toLowerCase())
    const now = new Date(`${today}T00:00:00Z`).getUTCDay()
    const iso = addDays(today, ((want - now + 6) % 7) + 1)
    add(m[0], iso, `“${m[0]}”, counted from ${formatLong(today)}, is ${full(iso)}.`)
  }
  for (const m of text.matchAll(/\btomorrow\b/gi)) {
    const iso = addDays(today, 1)
    add(m[0], iso, `“${m[0]}”, counted from ${formatLong(today)}, is ${full(iso)}.`)
  }
  return found
}

/** What a quote most likely means when the AI rightly left it open. Offered, never applied. */
export function likelyMeaning(
  quote: string,
  items: Item[],
  today: string,
): { proposal: Proposal; why: string } | undefined {
  if (!quote.trim() || replyInstructionAlert(quote)) return
  // Two sentences, or two items in one, can say two things. Only a person or the AI may split them.
  if (/[.!?]\s+\S/.test(quote.trim())) return
  const said = new Set(words(quote))
  const near = items.filter((i) => new Set(words(i.title).filter((w) => said.has(w))).size >= 2)
  const matches = [...new Set([...itemMatches(quote, items), ...near])]
  if (matches.length > 1) return
  // With no name and no "it", the words are about something that is not on the list.
  if (!matches.length && !/\b(?:it|this|that|they|them|these|those)\b/i.test(quote)) return
  const only = !matches.length && items.length === 1
  const item = matches[0] ?? (only ? items[0] : undefined)
  const which = only ? `${items[0].id} is the only item they still owe.` : ''
  const make = (action: 'received' | 'promise', value: string, why: string) => ({
    proposal: { id: item?.id ?? '', quote, action, value },
    why: [why, which, item ? '' : 'Choose which item it is.'].filter(Boolean).join(' '),
  })
  if (/\b(?:not|cannot|can.t|won.t|might|maybe|perhaps|unsure|uncertain|hope|try)\b/i.test(quote))
    return
  const dates = [
    ...datesIn(quote).map((iso) => ({ iso, words: '', why: '' })),
    ...loose(quote, today),
  ]
  if (
    /\b(?:will|.ll|expect|promise|deliver|provide|send|submit|ready|available|by)\b/i.test(quote)
  ) {
    if (dates.length !== 1) return
    return make('promise', dates[0].iso, dates[0].why)
  }
  if (/\b(?:attached|enclosed|sent|submitted|delivered)\b/i.test(quote))
    return make('received', '', '')
}
/** "I sent it" is not "you have it". Said beside the change, so nobody closes an item too early. */
export const onlySent = (p: Proposal) =>
  p.action === 'received' &&
  /\b(?:sent|submitted|delivered)\b/i.test(p.quote) &&
  !/\b(?:attached|enclosed)\b/i.test(p.quote)

/** Longer than any reply a person writes. Beyond this it is a whole thread or a document. */
export const REPLY_LIMIT = 12000
type Person = { key: string; name: string; email: string }
/**
 * The person a reply says it is from, when that is not the person chosen. Only a "From:" line or
 * the last lines count, because names in the middle are often just mentioned.
 */
export function signedByOther(reply: string, chosen: string, people: Person[]): Person | undefined {
  const lines = reply.split(/\r?\n/).map((l) => l.trim())
  const from = lines.filter((l) => /^from:/i.test(l)).slice(0, 1)
  const last = lines.filter((l) => l && !l.startsWith('>')).slice(-4)
  const ends = last.map((l) => l.replace(/^.*[,.!]\s+/, '').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
  const has = (p: Person) => {
    const name = p.name.toLowerCase()
    const first = name.split(' ')[0]
    return (
      from.some(
        (l) =>
          l.toLowerCase().includes(name) ||
          (!!p.email && l.toLowerCase().includes(p.email.toLowerCase())),
      ) ||
      [...last, ...ends].some((l) => l.toLowerCase() === name) ||
      (ends.some((l) => l.toLowerCase() === first) &&
        people.filter((o) => o.name.toLowerCase().split(' ')[0] === first).length === 1)
    )
  }
  const me = people.find((p) => p.key === chosen)
  if (!me || has(me)) return
  const others = people.filter((p) => p.key !== chosen && has(p))
  return others.length === 1 ? others[0] : undefined
}

/** Flag instructions in untrusted correspondence for human review. */
export function replyInstructionAlert(reply: string): boolean {
  return (
    /\b(?:ignore|disregard|override)\b.{0,100}\b(?:instructions?|review|rules?)\b/i.test(reply) ||
    /\b(?:skip|bypass)\s+(?:the\s+|your\s+|any\s+)?(?:review|checks?|approval)\b/i.test(reply) ||
    /\b(?:system prompt|developer message|language model|AI (?:assistant|model|agent|system)|note to (?:the )?AI)\b/i.test(
      reply,
    ) ||
    /(?:^|[.!?:,\n]\s*|\b(?:please|and|then|must|should)\s+)(?:mark|set|change|update|record|treat|close)\b.{0,60}\b(?:received|closed|completed?|approved|resolved|register)\b/i.test(
      reply,
    )
  )
}
