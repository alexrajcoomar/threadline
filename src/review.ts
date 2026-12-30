import type { AiCall, Chase, Draft, Finding, Verified } from './types'
import { flagId, flagsFor } from './validation'
import { evidence } from './aiInput'

export type Attempt = { draft: Draft; findings: Finding[] }
export type Review = {
  source: Chase
  /** Who wrote the words: the AI just now, a person, or an AI draft saved from an earlier run. */
  mode: 'Manual' | 'AI' | 'Saved'
  attempts: Attempt[]
  draft: Draft
  findings: Finding[]
  /** 'none' means no AI audit has run. Only 'done' lets a sentence be called verified. */
  audit: Verified['audit'] | 'none'
  auditError?: string
  calls?: AiCall[]
  /** Set while a planted mistake is in the letter, with the draft to go back to. */
  planted?: { index: number; before: Review; claimedReminders?: number }
  /** The AI corrected a mistake that the test button had planted, not one of its own. */
  repaired?: boolean
  edited?: boolean
  /** Changes the manager asked the AI for, in their own words. */
  asked?: string[]
  savedAt?: string
  skipped?: boolean
  approved?: boolean
  acknowledged?: boolean
}
/** How an accepted register flag opens in the approval log, apart from any note about the audit. */
export const EXCEPTION = 'Register gap accepted'
export type Approval = {
  decisions?: string[]
  approvedAt?: string
  audit?: Review['audit']
  findings?: Finding[]
  group: Chase
  draft: Draft
  mode: string
  by: string
  date: string
  time: string
  acknowledged: boolean
  /** Findings the manager overruled, kept with the approval. */
  kept: Finding[]
  withdrawn?: boolean
}
export type Choices = {
  acceptedFlags?: string[]
  sender?: string
  cc?: string
  omit?: string[]
  confirmed?: string[]
  withoutCc?: boolean
}
export const blank = (): Draft => ({ subject: '', sentences: [] })
export function choose(group: Chase, opts: Choices): Chase | undefined {
  const items = group.items.filter((i) => !opts.omit?.includes(i.id))
  if (!items.length) return
  const stage = items.some((i) => i.stage === 'Escalate')
    ? 'Escalate'
    : items.some((i) => i.stage === 'Reminder 2')
      ? 'Reminder 2'
      : 'Reminder 1'
  const senders = [...new Set(items.map((i) => i.sender))]
  const sender = senders.includes(opts.sender ?? '')
    ? opts.sender!
    : items.find((i) => i.stage === stage)!.sender
  const copy = stage === 'Escalate' && group.ccName.toLowerCase() !== sender.toLowerCase()
  const cc = stage === 'Escalate' ? opts.cc?.trim() || (copy ? group.cc : '') : ''
  return {
    ...group,
    excluded: [
      ...(group.excluded || []),
      ...group.items.filter((i) => !items.includes(i)).map(({ id, title }) => ({ id, title })),
    ],
    items,
    stage,
    senders,
    sender,
    cc,
    ccName: cc && cc === group.cc ? group.ccName : '',
  }
}
/** Items whose due date is before the day they were requested, until someone settles which is right. */
export const unsettled = (g: Chase, c: Choices) =>
  g.items.filter((i) => i.requested && i.due < i.requested && !c.confirmed?.includes(i.id))
export function blockers(g: Chase, c: Choices): string[] {
  const reasons: string[] = []
  for (const flag of flagsFor(g))
    if (!c.acceptedFlags?.includes(flagId(flag)))
      reasons.push('Review ' + flag.id + ' · ' + flag.title)
  if (!g.sender) reasons.push('A requester is missing.')
  if (g.stage === 'Escalate' && g.email && !g.cc && !c.withoutCc)
    reasons.push('Add someone to copy, or choose to approve without a copy.')
  if (
    g.cc &&
    (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.cc) || g.cc.toLowerCase() === g.email.toLowerCase())
  )
    reasons.push('Enter a valid address to copy, different from the recipient.')
  for (const item of unsettled(g, c))
    reasons.push('Confirm the due date for ' + item.id + ', or leave it out.')
  return reasons
}
/**
 * What the words rest on: the reader and the rows the writer was given. A change to anything else,
 * such as who is copied or the gap between reminders, leaves a finished draft alone.
 */
function basis(g: Chase) {
  // A letter in the other tone still rests on the same rows.
  const { items, ...rest } = evidence({ ...g, tone: undefined })
  return JSON.stringify([
    g.email,
    flagsFor(g).map(flagId),
    rest,
    [...items].sort((a, b) => a.id.localeCompare(b.id)),
  ])
}
export const sameRows = (a: Chase, b?: Chase) => !!b && basis(a) === basis(b)
export const stale = (r: Review, g?: Chase) => !sameRows(r.source, g)
/** Findings nobody has answered yet. */
export const open = (r: Review) => r.findings.filter((f) => !f.kept)
/** The manager checked one finding and disagrees with it. Never offered for a planted mistake. */
export const keep = (r: Review, finding: Finding): Review =>
  r.planted
    ? r
    : { ...r, findings: r.findings.map((f) => (f === finding ? { ...f, kept: true } : f)) }
/** After an edit, an answer the manager gave still counts if the sentence has not changed. */
export function carryKept(before: Review | undefined, draft: Draft, findings: Finding[]) {
  const text = (d: Draft, i: number) => (i < 0 ? d.subject : d.sentences[i]?.text)
  const answered = (before?.findings ?? []).filter((f) => f.kept)
  return findings.map((f) =>
    answered.some(
      (k) => k.reason === f.reason && text(before!.draft, k.index) === text(draft, f.index),
    )
      ? { ...f, kept: true }
      : f,
  )
}
/** Text without a finished AI audit, or typed by hand, needs the person to say they checked it. */
export const needsAcknowledgement = (r: Review) => r.mode === 'Manual' || r.audit !== 'done'
export function approvable(r: Review, g: Chase | undefined, c: Choices) {
  return (
    !!g &&
    !stale(r, g) &&
    !blockers(g, c).length &&
    !r.planted &&
    !open(r).length &&
    !r.skipped &&
    !r.approved &&
    !!r.draft.subject.trim() &&
    !!r.draft.sentences.length &&
    r.draft.sentences.every((s) => s.text.trim() && s.ids.length && s.fields.length) &&
    (!needsAcknowledgement(r) || !!r.acknowledged)
  )
}

export const approvalStale = (a: Approval, g?: Chase) =>
  !g || basis(g) !== basis(a.group) || g.cc !== a.group.cc

/** The words of the finished message, in paragraphs, with the sender's name. */
export function asText(g: Chase, draft: Draft): string {
  const [greeting, ...rest] = draft.sentences
  // A new paragraph starts where the letter turns to other items, or to all of them at once.
  const about = (i: number) => [...rest[i].ids].sort().join()
  const paragraphs: string[] = []
  rest.forEach((s, i) => {
    const same = i > 0 && !/^thank(?:s| you)\W*$/i.test(s.text) && about(i) === about(i - 1)
    if (same) paragraphs[paragraphs.length - 1] += ' ' + s.text
    else paragraphs.push(s.text)
  })
  return [greeting?.text ?? '', ...paragraphs, g.sender].join('\n\n')
}

/** Encoded for a mail link. Some mail programs do not read an encoded @. */
const plain = (value: string) => encodeURIComponent(value).replace(/%40/g, '@')
/** Opens a finished email in the manager's own mail program. Pressing Send stays with them. */
export const mailto = (g: Chase, draft: Draft) =>
  `mailto:${plain(g.email)}?` +
  Object.entries({
    cc: g.cc,
    subject: draft.subject,
    body: asText(g, draft).replace(/\n/g, '\r\n'),
  })
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${plain(value)}`)
    .join('&')
