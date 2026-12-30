import type { Contact, Item } from './types'

/** The headers that a workbook needs in row 1 of each sheet. The start screen lists the same ones. */
export const registerFields: Record<string, keyof Item> = {
  'Item ID': 'id',
  Project: 'project',
  Item: 'title',
  Type: 'type',
  'Owed by': 'name',
  Organisation: 'org',
  'Party type': 'party',
  Email: 'email',
  'Requested by': 'sender',
  'Date requested': 'requested',
  'Date due': 'due',
  Status: 'status',
  'Date received': 'received',
  'Reminders sent': 'reminders',
  'Last reminder': 'last',
  Priority: 'priority',
  Blocking: 'blocking',
  Notes: 'notes',
}
export const contactFields: Record<string, keyof Contact> = {
  Name: 'name',
  Organisation: 'org',
  'Party type': 'party',
  Email: 'email',
  'Escalation contact': 'ccName',
  'Escalation email': 'cc',
}
/** The settings that a workbook has to give, with the values of the sample. */
export const settingNames = [
  'Today',
  'Days between reminders',
  'Reminders before escalation',
  'Heads-up window (days)',
]
