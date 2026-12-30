import type { Chase } from './types'

export const EVIDENCE_FIELDS = [
  'project',
  'title',
  'requested',
  'due',
  'late',
  'reminders',
  'last',
  'since',
  'stage',
  'blocking',
  'notes',
  'promise',
  'name',
] as const

/**
 * What the model is allowed to see for one person: the rows behind this follow-up and nothing
 * else. Email addresses and other people's items stay on this computer.
 */
export function evidence(group: Chase) {
  return {
    name: group.name,
    organisation: group.org,
    reader: group.items.every((i) => i.party.toLowerCase() === 'internal')
      ? 'colleague'
      : 'outside firm',
    signedBy: group.sender,
    today: group.items[0]?.settings.today ?? '',
    stage: group.stage,
    ...(group.tone ? { tone: group.tone } : {}),
    copiedTo: group.stage === 'Escalate' && group.ccName ? group.ccName : null,
    items: group.items.map((i) => ({
      id: i.id,
      project: i.project,
      title: i.title,
      requested: i.requested || null,
      due: i.due,
      late: i.late,
      reminders: i.reminders,
      last: i.last || null,
      since: i.since,
      stage: i.stage,
      blocking: i.blocking || null,
      notes: i.notes || null,
      promise: i.promise || null,
    })),
  }
}
