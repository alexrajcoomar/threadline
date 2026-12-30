import type { Chase } from './types'
import { dayNumber, formatDate } from './dates'

export type Scale = { start: number; end: number }
const lead = (g: Chase) => g.items.find((i) => i.stage === g.stage) ?? g.items[0]

/** Both people on the same calendar, so the lengths can be compared by eye. */
export function sharedScale(groups: Chase[], today: string): Scale {
  const end = dayNumber(today) ?? 0
  const starts = groups.map((g) => dayNumber(lead(g).due)).filter((d): d is number => d !== null)
  return { start: Math.min(end - 21, ...starts) - 4, end }
}

/** One line: when it was due, when a reminder went out, and how long that has been. */
export function MiniTimeline({ group, scale }: { group: Chase; scale: Scale }) {
  const item = lead(group)
  const due = dayNumber(item.due)
  const last = dayNumber(item.last)
  const x = (d: number) => 6 + ((d - scale.start) / (scale.end - scale.start)) * 508
  const dueX = due === null ? 6 : x(due)
  const lastX = last === null ? null : x(last)
  const days = Array.from({ length: scale.end - scale.start + 1 }, (_, i) => scale.start + i)
  return (
    <svg
      className="history"
      viewBox="0 0 520 62"
      role="img"
      aria-label={`Due ${formatDate(item.due)}, ${item.last ? `reminded ${formatDate(item.last)}` : 'no reminder yet'}, ${item.late} days late today`}
    >
      <path className="base" d="M6 30H514" />
      {days.map((d) => (
        <path key={d} className="day" d={`M${x(d).toFixed(1)} 28v4`} />
      ))}
      <path className="late" d={`M${dueX} 30H514`} />
      <circle className="due" cx={dueX} cy="30" r="4.5" />
      <text x={Math.max(dueX, 34)} y="16" textAnchor="middle">
        Due {formatDate(item.due)}
      </text>
      {lastX !== null && (
        <>
          <path className="last" d={`M${lastX} 24l6 6-6 6-6-6Z`} />
          <text x={lastX} y="55" textAnchor="middle">
            Reminded {formatDate(item.last)}
          </text>
        </>
      )}
      {lastX === null && (
        <text x={dueX} y="55" textAnchor="middle">
          No reminder yet
        </text>
      )}
      <text className="strong" x="514" y="16" textAnchor="end">
        {item.late} days late
      </text>
    </svg>
  )
}
