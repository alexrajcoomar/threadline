import type { Book, Item, Issue, Chase } from './types'
const norm = (s: string) => s.trim().toLowerCase()
export function location(book: Book, item: Item, header: string) {
  return (
    'Register · row ' +
    item.row +
    ' · ' +
    [book.columns?.[header], header].filter(Boolean).join(' / ')
  )
}
export function flagId(i: Issue) {
  return JSON.stringify([i.kind, i.id, i.place, i.reason])
}
export function flagsFor(g: Chase) {
  return (g.flags ?? []).filter((f) => g.items.some((i) => i.id === f.id))
}
export function rowFlags(book: Book, item: Item, key: string): Issue[] {
  const problems: Issue[] = []
  function add(kind: string, field: string, title: string, reason: string) {
    problems.push({
      id: item.id,
      key,
      kind,
      title,
      reason,
      place: location(book, item, field),
      ack: true,
    })
  }
  const names = book.contacts.filter((c) => item.name && norm(c.name) === norm(item.name))
  const exact = names.filter((c) => item.email && norm(c.email) === norm(item.email))
  const places = (exact.length ? exact : names)
    .map(
      (c) =>
        'Contacts · row ' +
        c.row +
        ' · ' +
        (book.contactColumns?.Email ?? 'Email') +
        ' (' +
        (c.email || 'blank') +
        ')',
    )
    .join(', ')
  if (!names.length)
    add(
      'contact',
      'Owed by',
      item.name ? 'Missing from Contacts' : 'Missing person',
      item.name
        ? item.name +
            ' has no matching name in Contacts. Add the name and email or verify the recipient independently.'
        : 'Enter the person who owes the item and match their Contacts row.',
    )
  if (!item.email)
    add(
      'email',
      'Email',
      'Missing register email',
      'Enter the verified email in Register and Contacts. ' + (places || 'No matching contact.'),
    )
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email))
    add(
      'invalid-email',
      'Email',
      'Invalid email',
      'Correct ' + item.email + ' and verify it against Contacts.',
    )
  if (names.length && item.email && !exact.length)
    add(
      'mismatch',
      'Email',
      names.every((c) => !c.email) ? 'Missing Contacts email' : 'Email differs from Contacts',
      'Register has ' +
        item.email +
        '. ' +
        places +
        '. Verify the recipient and correct the addresses.',
    )
  if (exact.length > 1)
    add(
      'ambiguous',
      'Email',
      'Multiple matching contacts',
      places + '. Verify the intended contact and remove duplicate entries.',
    )
  if (norm(item.status) === 'open' && item.received)
    add(
      'receipt',
      'Date received',
      'Received date on an open item',
      'Status is Open but Date received is ' +
        item.received +
        '. Confirm receipt in Status or clear the incorrect date in Excel.',
    )
  return problems
}
export function describe(book: Book, item: Item, issue: Issue) {
  const h =
    issue.kind === 'cc'
      ? 'Escalation email'
      : issue.kind === 'history'
        ? issue.title === 'Unknown status'
          ? 'Status'
          : issue.title === 'Invalid reminder count'
            ? 'Reminders sent'
            : 'Last reminder'
        : (item.cellIssues?.find((ci) => 'cell-' + ci.field === issue.kind)?.header ?? 'Date due')
  if (issue.kind === 'cc') {
    const match = book.contacts.find(
      (c) =>
        norm(c.name) === norm(item.name) &&
        norm(c.org) === norm(item.org) &&
        (!item.email || norm(c.email) === norm(item.email)),
    )
    if (match)
      return 'Contacts · row ' + match.row + ' · ' + (book.contactColumns?.[h] ?? '') + ' / ' + h
    return location(book, item, 'Owed by')
  }
  return location(book, item, h)
}
