/** Calendar helpers. Dates are YYYY-MM-DD with no time zone. */
export function dayNumber(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  if (!match) return null
  const time = Date.UTC(+match[1], +match[2] - 1, +match[3])
  const date = new Date(time)
  return date.getUTCFullYear() === +match[1] &&
    date.getUTCMonth() === +match[2] - 1 &&
    date.getUTCDate() === +match[3]
    ? time / 86400000
    : null
}

export function isoFromDay(day: number): string {
  return new Date(day * 86400000).toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const start = dayNumber(iso)
  if (start === null) return ''
  return isoFromDay(start + days)
}

export function formatDate(iso: string, year = false) {
  return iso
    ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: year ? 'numeric' : undefined,
        timeZone: 'UTC',
      })
    : 'No date'
}

export function monthLabel(iso: string) {
  return iso
    ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : ''
}

/** "December 7", the way a person writes it. */
export function formatLong(iso: string): string {
  return iso
    ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })
    : 'no date'
}
