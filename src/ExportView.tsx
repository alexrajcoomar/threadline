import { useEffect, useRef, useState } from 'react'
import type { Book } from './types'
import type { Approval } from './review'
import { approvalRows } from './approvalSheet'
import { formatDate } from './dates'
import { useReturnFocus } from './focus'
const readable = (iso: string) =>
  iso && `${formatDate(iso.slice(0, 10), true)}, ${iso.slice(11, 16)} UTC`

export function ExportView({
  book,
  approvals,
  close,
  download,
  busy,
  error,
}: {
  book: Book
  approvals: Approval[]
  close: () => void
  download: () => void
  busy: boolean
  error: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useReturnFocus()
  const [index, select] = useState(0)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const a = approvals[index],
    rows = a ? approvalRows(book, a) : []
  const get = (field: string) => rows.find((r) => r.field === field)?.value
  const when = String(get('Approval time (UTC)') ?? '')
  /** Dates read here as they do on every other page. The Excel sheet keeps them as they are. */
  const plain = (v: unknown) =>
    /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? formatDate(String(v), true) : String(v ?? '')
  return (
    <dialog ref={ref} aria-label="Export preview" className="exportView" onCancel={close}>
      <div className="logHead">
        <div>
          <div className="micro">
            Excel export · {book.items.length} register rows · {approvals.length}{' '}
            {approvals.length === 1 ? 'decision' : 'decisions'}
          </div>
          <h1>Approval log</h1>
        </div>
        <button className="outline" onClick={close}>
          Close
        </button>
        <button className="primary" disabled={busy} onClick={download}>
          {busy ? 'Preparing workbook' : 'Download Excel'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>The updated register and this session’s log will be saved together. Nothing sends.</p>
      {approvals.length > 1 && (
        <select
          aria-label="Decision"
          value={index}
          onChange={(e) => select(Number(e.target.value))}
        >
          {approvals.map((v, i) => (
            <option key={i} value={i}>
              {v.group.name} · {readable(v.approvedAt ?? '')} ·{' '}
              {v.withdrawn ? 'Withdrawn' : 'Approved'}
            </option>
          ))}
        </select>
      )}
      {a ? (
        <div className="logSpread">
          <section>
            <div className="micro">
              {get('Decision')} · {readable(when)}
            </div>
            <h2>{get('Subject')}</h2>
            <p>To &nbsp; {get('To')}</p>
            <p>Cc &nbsp; {get('Cc')}</p>
            <pre>{get('Letter')}</pre>
            <small>{get('Draft source')}</small>
          </section>
          <section>
            <h2>Decision and evidence</h2>
            <dl>
              {rows
                .filter(
                  (r) =>
                    ![
                      'Decision',
                      'Approval time (UTC)',
                      'Subject',
                      'To',
                      'Cc',
                      'Letter',
                      'Draft source',
                      'Person',
                      'Sender',
                    ].includes(r.field),
                )
                .map(({ field, value }, i) => (
                  <div key={i}>
                    <dt>{field}</dt>
                    <dd>{plain(value)}</dd>
                  </div>
                ))}
            </dl>
          </section>
        </div>
      ) : (
        <p>No approvals yet. The log will contain its headers and an empty session notice.</p>
      )}
    </dialog>
  )
}
