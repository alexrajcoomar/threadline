import type { Chase, Result } from './types'
import { formatDate } from './dates'
import { Badge } from './Badge'

const CELLS: { field: keyof Result; label: string; show: (i: Result) => string; wide?: boolean }[] =
  [
    { field: 'due', label: 'Due', show: (i) => formatDate(i.due) },
    { field: 'late', label: 'Late', show: (i) => `${i.late} day${i.late === 1 ? '' : 's'}` },
    { field: 'reminders', label: 'Reminders', show: (i) => String(i.reminders) },
    { field: 'last', label: 'Last reminder', show: (i) => (i.last ? formatDate(i.last) : 'None') },
    {
      field: 'blocking',
      label: 'Holding up',
      show: (i) => i.blocking || 'Not recorded',
      wide: true,
    },
    { field: 'requested', label: 'Requested', show: (i) => formatDate(i.requested) },
    {
      field: 'notes',
      label: 'Note',
      show: (i) => [i.notes, i.promise].filter(Boolean).join(' · '),
      wide: true,
    },
  ]
/** A cell to point at: `lit` supports the sentence, `wrong` contradicts it, `kept` was overruled. */
export type Cell = { cell: string; tone: 'lit' | 'wrong' | 'kept' }
export function Register({
  group,
  cells,
  columns,
  onCell,
  onInspect,
  onReceive,
}: {
  group: Chase
  cells: Cell[]
  columns?: Record<string, string>
  onCell?: (cell: string | null) => void
  onInspect: (id: string) => void
  onReceive: (id: string) => void
}) {
  const headers: Record<string, string> = {
    id: 'Item ID',
    project: 'Project',
    name: 'Owed by',
    org: 'Organisation',
    title: 'Item',
    due: 'Date due',
    reminders: 'Reminders sent',
    last: 'Last reminder',
    blocking: 'Blocking',
    requested: 'Date requested',
    notes: 'Notes',
  }
  const address = (field: string, row: number) =>
    columns?.[headers[field]] ? `${columns[headers[field]]}${row}` : ''
  const roomy = group.items.length < 3
  const mark = (key: string) => cells.find((c) => c.cell === key)?.tone
  return (
    <section
      className="rows"
      aria-label="Register rows behind this letter"
      data-roomy={roomy || undefined}
    >
      <h2>
        Register evidence
        <small>
          {group.items.length === 1 ? 'Row ' + group.items[0].row : group.items.length + ' rows'}
        </small>
      </h2>
      {group.items.map((i) => (
        <article key={i.id}>
          <div className="proofMeta">
            {(['id', 'project', 'name', 'org'] as const)
              .filter((field) => field !== 'org' || mark(i.id + ':' + field))
              .map((field) => {
                const key = i.id + ':' + field
                return (
                  <button
                    key={field}
                    title={i[field] + ' · ' + address(field, i.row)}
                    aria-label={field === 'id' ? `Inspect row ${i.id}` : undefined}
                    data-cell={key}
                    data-mark={mark(key)}
                    onMouseEnter={() => onCell?.(key)}
                    onMouseLeave={() => onCell?.(null)}
                    onFocus={() => onCell?.(key)}
                    onBlur={() => onCell?.(null)}
                    onClick={() => onInspect(i.id)}
                  >
                    {i[field]} <small>{address(field, i.row)}</small>
                  </button>
                )
              })}
          </div>
          <button
            className="rowtitle"
            data-cell={i.id + ':title'}
            data-mark={mark(i.id + ':title')}
            onMouseEnter={() => onCell?.(i.id + ':title')}
            onMouseLeave={() => onCell?.(null)}
            onFocus={() => onCell?.(i.id + ':title')}
            onBlur={() => onCell?.(null)}
            onClick={() => onInspect(i.id)}
          >
            <span>
              {i.title} <sup>{address('title', i.row)}</sup>
            </span>
          </button>
          <Badge stage={i.stage} />
          <button className="receive" onClick={() => onReceive(i.id)}>
            Mark received
          </button>
          <dl>
            {CELLS.filter((c) => c.field !== 'notes' || i.notes || i.promise).map((c) => (
              <div
                key={c.field}
                tabIndex={0}
                onMouseEnter={() => onCell?.(`${i.id}:${c.field}`)}
                onMouseLeave={() => onCell?.(null)}
                onFocus={() => onCell?.(`${i.id}:${c.field}`)}
                onBlur={() => onCell?.(null)}
                data-cell={`${i.id}:${c.field}`}
                data-mark={mark(`${i.id}:${c.field}`)}
                data-wide={c.wide || undefined}
              >
                <dt title={address(c.field, i.row)}>
                  {c.label} {address(c.field, i.row) && <small>{address(c.field, i.row)}</small>}
                </dt>
                <dd data-empty={c.field === 'blocking' && !i.blocking ? true : undefined}>
                  {c.show(i)}
                </dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </section>
  )
}
