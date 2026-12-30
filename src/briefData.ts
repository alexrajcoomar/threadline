import { dayNumber, isoFromDay } from './dates.ts'
import type { Chase, Report, Result } from './types'

export interface Blocker {
  label: string
  items: Result[]
  owners: { name: string; count: number; key: string; ids: string[] }[]
}
const normalize = (s: string) => s.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
const open = (r: Result) => normalize(r.status) === 'open'
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
export function blockers(report: Report): Blocker[] {
  const grouped = new Map<string, Blocker>()
  for (const item of report.rows.filter((r) => open(r) && r.blocking.trim())) {
    const key = normalize(item.blocking)
    const entry = grouped.get(key) || { label: item.blocking.trim(), items: [], owners: [] }
    entry.items.push(item)
    const personKey =
      report.groups.find((g) => g.items.some((r) => r.key === item.key))?.key ??
      [item.name, item.org, item.email].map(normalize).join('|')
    const owner = entry.owners.find((o) => o.key === personKey)
    if (owner) {
      owner.count++
      owner.ids.push(item.id)
    } else
      entry.owners.push({
        key: personKey,
        ids: [item.id],
        name: item.name || 'Unassigned',
        count: 1,
      })
    grouped.set(key, entry)
  }
  return [...grouped.values()]
    .map((b) => ({
      ...b,
      owners: b.owners.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label))
}
export function topBlockerDescription(report: Report): string {
  const top = blockers(report)[0]
  if (!top) return 'No open items have recorded blocking work.'
  const lead = top.owners[0]
  return `${plural(top.items.length, 'open item')} ${top.items.length === 1 ? 'is' : 'are'} holding up ${top.label}.${lead ? ` ${lead.name} owes ${lead.count} ${lead.count === 1 ? 'item' : 'items'}.` : ''}`
}
/** Rank people by actionable blocking items first, then high priority, stage and lateness. */
export function rankedChases(report: Report): Chase[] {
  const stage: Record<string, number> = { Escalate: 3, 'Reminder 2': 2, 'Reminder 1': 1 }
  const rank = (g: Chase) => [
    g.items.filter((i) => i.blocking.trim()).length,
    g.items.filter((i) => normalize(i.priority) === 'high').length,
    stage[g.stage] || 0,
    Math.max(0, ...g.items.map((i) => i.late || 0)),
  ]
  return [...report.groups].sort((a, b) => {
    const x = rank(a),
      y = rank(b)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]
    return a.name.localeCompare(b.name)
  })
}
export function daysHeld(item: Result): number | null {
  const today = dayNumber(item.settings.today),
    requested = dayNumber(item.requested)
  return today === null || requested === null || requested > today ? null : today - requested
}
export function recordedWeek(report: Report) {
  const today = report.rows[0]?.settings.today || ''
  const n = dayNumber(today)
  const start = n === null ? null : n - 6
  const inWindow = (s: string) => {
    const d = dayNumber(s)
    return d !== null && start !== null && n !== null && d >= start && d <= n
  }
  return {
    start: start === null ? '' : isoFromDay(start),
    end: today,
    requested: report.rows.filter((r) => inWindow(r.requested)).length,
    received: report.rows.filter((r) => inWindow(r.received)).length,
    reminded: report.rows.filter((r) => inWindow(r.last)).length,
  }
}
export function agendaText(report: Report): string {
  const groups = rankedChases(report),
    week = recordedWeek(report)
  const lines = [
    `MEETING AGENDA | ${week.end || 'Date unavailable'}`,
    '',
    topBlockerDescription(report),
    '',
    'CHASE TODAY',
  ]
  if (!groups.length) lines.push('Nobody to chase today.')
  groups.forEach((g, i) => {
    lines.push(
      `${i + 1}. ${g.name || 'Unassigned'} | ${g.stage} | ${plural(g.items.length, 'item')}`,
    )
    for (const item of g.items)
      lines.push(
        `   ${item.id}: ${item.title}${item.blocking.trim() ? ` | Holding up: ${item.blocking.trim()}` : ''} | ${item.late ?? '?'} days late`,
      )
  })
  lines.push(
    '',
    `RECORDED DATES | ${week.start} to ${week.end}`,
    `${week.requested} requested, ${week.received} received, ${week.reminded} last reminders recorded.`,
    'This snapshot is not a complete history.',
    '',
    'Draft agenda for review. Nothing has been sent.',
  )
  return lines.join('\n')
}
