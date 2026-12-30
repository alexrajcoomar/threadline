import { useEffect, useRef, useState } from 'react'
import type { Book, Report, Result } from './types'
import { formatDate } from './dates'
import { STAGE } from './plain'
import { updateItem } from './changes'
import { useReturnFocus } from './focus'

export function Evidence({
  book,
  report,
  row,
  onClose,
  onReceive,
  onReview,
  onSaveDue,
  onCrossSection,
}: {
  book: Book
  report: Report
  row: Result
  onClose: () => void
  onReceive: (id: string) => void
  onReview?: (id: string) => void
  onSaveDue: (id: string, due: string) => void
  onCrossSection?: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useReturnFocus()
  const [thread, draw] = useState<number[]>()
  useEffect(() => {
    const target = dialog.current
    if (!target) return
    const pane = document.querySelector<SVGGElement>(
      '.ovSites [data-window="' + CSS.escape(row.id) + '"]',
    )
    target.showModal()
    const trace = () => {
      if (!pane || innerWidth < 1151) return draw(undefined)
      const start = pane.getBoundingClientRect()
      const end = target.getBoundingClientRect()
      if (start.right >= end.left - 16 || start.top < 0 || start.bottom > innerHeight)
        return draw(undefined)
      const shelf = (pane.closest('.plots')?.getBoundingClientRect().top ?? start.top) + 12
      draw([
        start.right,
        start.top + start.height / 2,
        end.left,
        Math.max(end.top + 24, Math.min(end.bottom - 24, shelf)),
      ])
    }
    trace()
    window.addEventListener('resize', trace)
    window.addEventListener('scroll', trace)
    return () => {
      window.removeEventListener('resize', trace)
      window.removeEventListener('scroll', trace)
    }
  }, [row.id])
  const col = (label: string) => `${book.columns?.[label] || ''}${row.row}`
  const issues = report.issues.filter((issue) => issue.id === row.id)
  const chase = ['Reminder 1', 'Reminder 2', 'Escalate'].includes(row.stage)
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-label={'Evidence for ' + row.id}
      className="evidence"
    >
      {thread && (
        <svg className="fromSite" aria-hidden="true">
          <path
            d={`M${thread[0]} ${thread[1]} H${thread[0] + 16} L${Math.min(thread[0] + 66, thread[2] - 12)} ${thread[3]} H${thread[2]}`}
            fill="none"
            stroke="var(--signal)"
            strokeWidth="2"
            pathLength="1"
          />
          <circle cx={thread[0]} cy={thread[1]} r="5" fill="var(--signal)" />
        </svg>
      )}
      <div className="split">
        <div className="micro">
          Register · Row {row.row} · {row.id}
        </div>
        <button aria-label="Close evidence" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="micro">{row.project}</p>
      <h2>{row.title}</h2>
      <p>
        {row.name}, {row.org}. {row.status}.
      </p>
      {issues.map((issue) => (
        <p className="warning" key={issue.kind}>
          {issue.place} · {issue.reason}
        </p>
      ))}
      {issues.some((issue) => ['conflict', 'due'].includes(issue.kind)) && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const due = String(new FormData(event.currentTarget).get('due'))
            onSaveDue(row.id, due)
          }}
        >
          <label>
            Due date <input type="date" name="due" required defaultValue={row.due} />
          </label>{' '}
          <button className="outline">Save date</button>
        </form>
      )}
      {row.late !== null && (
        <div className="calculation">
          <div className="micro">Today less date due</div>
          <h2>
            {formatDate(book.settings.today, true)} minus {formatDate(row.due, true)}{' '}
            <span>
              = {row.late} {row.late === 1 ? 'day' : 'days'} late
            </span>
          </h2>
        </div>
      )}
      <h3>{STAGE[row.stage] ?? row.stage}</h3>
      <p>{row.rule}</p>
      <dl className="facts">
        <div className="fact">
          <dt title={col('Date due')}>Date due</dt>
          <dd>{formatDate(row.due, true)}</dd>
        </div>
        <div className="fact">
          <dt title={col('Reminders sent')}>Reminders sent</dt>
          <dd>{row.reminders}</dd>
        </div>
        <div className="fact">
          <dt title={col('Last reminder')}>Last reminder</dt>
          <dd>
            {row.last
              ? `${formatDate(row.last, true)}, ${row.since} days ago`
              : 'No prior reminder'}
          </dd>
        </div>
        <div className="fact">
          <dt title={col('Blocking')}>Holding up</dt>
          <dd>{row.blocking || 'No entry'}</dd>
        </div>
        <div className="fact">
          <dt title={col('Requested by')}>Requested by</dt>
          <dd>{row.sender || 'Not recorded'}</dd>
        </div>
        <div className="fact">
          <dt title={col('Notes')}>Notes</dt>
          <dd>{row.notes || 'None'}</dd>
        </div>
      </dl>
      {row.promise && <p>Promised for {formatDate(row.promise, true)}</p>}
      <div className="actions">
        {row.status.toLowerCase() === 'open' && (
          <button
            className="outline"
            onClick={() => {
              onReceive(row.id)
              onClose()
            }}
          >
            Mark received
          </button>
        )}
        {chase && onReview && (
          <button className="primary" onClick={() => onReview(row.id)}>
            Open the letter
          </button>
        )}
        {onCrossSection && row.due && (
          <button className="outline" onClick={() => onCrossSection(row.id)}>
            Replay the rule
          </button>
        )}
      </div>
    </dialog>
  )
}

export function saveDue(book: Book, id: string, due: string) {
  return updateItem(book, id, { due })
}
