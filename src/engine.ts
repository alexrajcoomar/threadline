import type { Book, Chase, Issue, Item, Report, Result, Stage } from './types'
import { rowFlags, describe } from './validation.ts'
import { formatDate } from './dates.ts'
const norm = (s: string) => (s || '').trim().toLocaleLowerCase()
function contactFor(row: Item, book: Book) {
  const matching = book.contacts.filter(
    (c) => norm(c.name) === norm(row.name) && norm(c.org) === norm(row.org),
  )
  return (
    matching.find((c) => row.email && norm(c.email) === norm(row.email)) ||
    (!row.email && matching.length === 1 ? matching[0] : undefined)
  )
}
export function identity(row: Item, book: Book): string {
  const contact = contactFor(row, book)
  return [norm(row.name), norm(row.org), norm(row.email || contact?.email || '')].join('|')
}
const day = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '')
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  const d = new Date(t)
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
    ? t / 86400000
    : null
}
const rank: Record<Stage, number> = {
  Escalate: 3,
  'Reminder 2': 2,
  'Reminder 1': 1,
  Wait: 0,
  'Not overdue': 0,
  'No due date': 0,
  Received: 0,
  Cancelled: 0,
  Review: 0,
}
export function analyze(book: Book): Report {
  const today = day(book.settings.today)
  if (today === null) throw new Error('Settings: Today must be a valid calendar date')
  const issues: Issue[] = []
  const issue = (kind: string, id: string, key: string, title: string, reason: string) =>
    issues.push({ kind, id, key, title, reason })
  const rows: Result[] = book.items.map((item) => {
    const key = `${item.id || 'row'}:${item.row}`
    const due = day(item.due),
      last = day(item.last),
      requested = day(item.requested)
    const status = norm(item.status)
    let stage: Stage
    let rule: string
    const late = due !== null && due < today && status === 'open' ? today - due : null
    const since = last === null ? null : today - last
    for (const ci of item.cellIssues ?? []) {
      issue(
        'cell-' + ci.field,
        item.id,
        key,
        `Unreadable ${ci.header}`,
        ci.field === 'due' ? `${ci.reason}. Open item may be overdue.` : ci.reason,
      )
    }
    if (status === 'received') {
      stage = 'Received'
      rule = 'Status is Received.'
    } else if (status === 'cancelled' || status === 'canceled') {
      stage = 'Cancelled'
      rule = 'Status is Cancelled.'
    } else if (status !== 'open') {
      stage = 'Review'
      rule = 'Status is not recognised as Open, Received or Cancelled.'
      issue(
        'history',
        item.id,
        key,
        'Unknown status',
        `Row ${item.row}: check the status “${item.status}”.`,
      )
    } else if (item.cellIssues?.some((ci) => ci.field === 'due')) {
      stage = 'Review'
      rule =
        'The due date could not be read. This open item may be overdue, so fix the date before relying on the counts.'
    } else if (due === null) {
      stage = 'No due date'
      rule = 'An open item needs a valid due date before it can be assessed.'
      issue(
        'due',
        item.id,
        key,
        'Missing due date',
        `Row ${item.row}: nobody can say whether this is late until it has a due date.`,
      )
    } else if (due >= today) {
      stage = 'Not overdue'
      rule = 'The due date is today or later.'
    } else if (!Number.isInteger(item.reminders) || item.reminders < 0) {
      stage = 'Review'
      rule = 'Reminder count is unreadable or invalid.'
      if (!item.cellIssues?.some((ci) => ci.field === 'reminders')) {
        issue(
          'history',
          item.id,
          key,
          'Invalid reminder count',
          `Row ${item.row}: check the reminders sent.`,
        )
      }
    } else if (item.reminders === 0 && last !== null) {
      stage = 'Review'
      rule = 'A last reminder date conflicts with zero reminders sent.'
      issue(
        'history',
        item.id,
        key,
        'Reminder history needs review',
        `Row ${item.row}: a last reminder date is recorded with zero reminders.`,
      )
    } else if (item.reminders === 0 && item.cellIssues?.some((ci) => ci.field === 'last')) {
      stage = 'Review'
      rule = 'Last reminder date could not be read; review before sending a reminder.'
    } else if (item.reminders === 0) {
      stage = 'Reminder 1'
      rule = 'Open and overdue with no reminders sent.'
    } else if (last === null || since! < 0) {
      stage = 'Review'
      rule = 'A valid past last reminder date is needed to calculate the interval.'
      issue(
        'history',
        item.id,
        key,
        'Reminder history needs review',
        `Row ${item.row}: ${last === null ? 'a last reminder date is missing' : 'the last reminder date is after Today'}.`,
      )
    } else if (since! < book.settings.gap) {
      stage = 'Wait'
      rule = `Last reminded ${since} days ago; wait until ${book.settings.gap} days have passed.`
    } else if (item.reminders >= book.settings.threshold) {
      stage = 'Escalate'
      rule = `${item.reminders} reminders sent (threshold ${book.settings.threshold}); ${since} days since the last reminder (minimum ${book.settings.gap}).`
    } else {
      stage = 'Reminder 2'
      rule = `${item.reminders} reminder${item.reminders === 1 ? '' : 's'} sent; ${since} days since the last reminder (minimum ${book.settings.gap}).`
    }
    if (status === 'open' && due !== null && requested !== null && due < requested)
      issue(
        'conflict',
        item.id,
        key,
        'Due before it was requested',
        `Row ${item.row}: due ${formatDate(item.due)}, but requested ${formatDate(item.requested)}. Confirm the date, or leave the item out.`,
      )
    return {
      ...item,
      key,
      settings: { ...book.settings },
      stage,
      late,
      since,
      rule,
      overdue: late !== null,
    }
  })
  const groups: Chase[] = []
  for (const row of rows.filter((r) => rank[r.stage] > 0)) {
    const contact = contactFor(row, book)
    const email = row.email || contact?.email || ''
    const key = identity(row, book)
    let group = groups.find((g) => g.key === key)
    if (!group) {
      group = {
        key,
        name: row.name,
        org: row.org,
        email,
        cc: '',
        ccName: '',
        sender: row.sender,
        senders: [],
        items: [],
        stage: row.stage,
      }
      groups.push(group)
    }
    group.items.push(row)
    if (row.sender && !group.senders.includes(row.sender)) group.senders.push(row.sender)
    if (rank[row.stage] > rank[group.stage]) {
      group.stage = row.stage
      group.sender = row.sender
    }
    if (row.stage === 'Escalate' && contact) {
      group.cc = contact.cc
      group.ccName = contact.ccName
    }
  }
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
  const known = {
    people: unique([
      ...rows.flatMap((r) => [r.name, r.sender]),
      ...book.contacts.flatMap((c) => [c.name, c.ccName]),
    ]),
    orgs: unique([...rows.map((r) => r.org), ...book.contacts.map((c) => c.org)]),
    projects: unique(rows.map((r) => r.project)),
  }
  for (const g of groups) {
    // Only the checker uses these lists. They are never sent to an AI provider.
    g.known = known
    g.excluded = rows
      .filter((r) => !g.items.some((i) => i.id === r.id || norm(i.title) === norm(r.title)))
      .map(({ id, title }) => ({ id, title }))
    if (g.ccName && norm(g.ccName) === norm(g.sender)) {
      g.cc = ''
      issue(
        'cc',
        g.items[0].id,
        g.key,
        'The person to copy is the sender',
        `${g.name}: the escalation contact is also the sender. Copy someone else, or approve without a copy.`,
      )
    }
    if (g.stage === 'Escalate' && !g.cc && !issues.some((i) => i.kind === 'cc' && i.key === g.key))
      issue(
        'cc',
        g.items[0].id,
        g.key,
        'Nobody to copy on the escalation',
        `${g.name} is due an escalation, but no one is on file to copy. Add an address, or approve without a copy.`,
      )
  }
  for (const row of rows) {
    const key = identity(row, book)
    // Due-date decisions belong to open work. Receiving a row retires its conflict.
    for (const problem of issues.filter((f) => f.id === row.id)) {
      problem.place = describe(book, row, problem)
      problem.key = key
      if (problem.kind === 'due') problem.reason += ' Enter the agreed date or request one.'
      if (problem.kind === 'history')
        problem.reason +=
          problem.title === 'Unknown status'
            ? ' Use Open, Received or Cancelled.'
            : ' Correct the reminder count and last reminder date.'
      if (problem.kind.startsWith('cell-')) problem.ack = true
    }
    issues.push(...rowFlags(book, row, key))
  }
  for (const g of groups) g.flags = issues.filter((f) => f.key === g.key && f.ack)
  return { rows, groups, issues }
}
