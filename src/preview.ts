import { analyze } from './engine'
import type { Book, Report, Result } from './types'
import { dayNumber } from './dates'

/** Simulate the register as of another calendar date. The source book is never mutated. */
export function previewBook(book: Book, asOf: string): Book {
  return {
    ...book,
    settings: { ...book.settings, today: asOf },
    items: book.items.map((item) => ({ ...item })),
    contacts: book.contacts.map((contact) => ({ ...contact })),
  }
}

export function previewReport(book: Book, asOf: string): Report {
  return analyze(previewBook(book, asOf))
}

export function previewRow(book: Book, id: string, asOf: string): Result | undefined {
  return previewReport(book, asOf).rows.find((row) => row.id === id)
}

export function replayWindow(book: Book, row: Result): { start: string; end: string } | null {
  const today = dayNumber(book.settings.today)
  if (today === null) return null
  const last = dayNumber(row.last)
  const due = dayNumber(row.due)
  const startDay = last ?? due ?? today - 14
  const start = Math.min(startDay, today)
  return { start: new Date(start * 86400000).toISOString().slice(0, 10), end: book.settings.today }
}

export function nextEligibleDate(row: Result): string | null {
  if (!row.last || row.reminders < 1) return null
  const last = dayNumber(row.last)
  if (last === null) return null
  return new Date((last + row.settings.gap) * 86400000).toISOString().slice(0, 10)
}
