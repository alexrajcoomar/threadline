import { sourceFields } from './sourceFields.ts'
import type { Chase } from './types'

/** Long enough for any wish about a letter, short enough to stay one. */
export const REQUEST_LIMIT = 400
const HEADERS: Record<string, string> = {
  project: 'Project',
  name: 'Owed by',
  title: 'Item',
  due: 'Date due',
  reminders: 'Reminders sent',
  last: 'Last reminder',
  blocking: 'Blocking',
  requested: 'Date requested',
  notes: 'Notes',
}

/** "Notes, cell O8, is empty." The one place in the register that settles the question. */
export function whereInRegister(
  g: Chase,
  cell?: { id: string; field: string },
  columns?: Record<string, string>,
): string {
  const item = g.items.find((i) => i.id === cell?.id)
  if (!item || !cell) return ''
  const field = sourceFields(cell.field)[0]
  const header = HEADERS[field]
  if (!header) return ''
  const value = String(item[field as keyof typeof item] ?? '').trim()
  const at = columns?.[header] ? `Register cell ${columns[header]}${item.row}, ${header}` : header
  return value ? `${at}, says “${value}”.` : `${at}, is empty.`
}
