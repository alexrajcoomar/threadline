import { useMemo, useState } from 'react'
import type { Book, Report, Result } from './types'
import { dayNumber, formatDate, isoFromDay } from './dates'
import { STAGE } from './plain'
import { nextEligibleDate, previewRow, replayWindow } from './preview'

const LAYERS = [
  { id: 'held', n: '01', label: 'What’s held up' },
  { id: 'missing', n: '02', label: 'What’s missing' },
  { id: 'sent', n: '03', label: 'What was sent' },
] as const

function stormwaterArt(row: Result) {
  const text = `${row.title} ${row.type} ${row.blocking}`.toLowerCase()
  return /stormwater|drainage|sewer/.test(text)
}

export function CrossSection({
  book,
  report,
  row,
  onBack,
  onReceive,
}: {
  book: Book
  report: Report
  row: Result
  onBack: () => void
  onReceive: (id: string) => void
}) {
  const window = replayWindow(book, row)
  const historyBroken =
    row.stage === 'Review' ||
    (row.reminders > 0 && !row.last) ||
    (row.reminders === 0 && !!row.last)
  const [layer, setLayer] = useState<(typeof LAYERS)[number]['id']>('missing')
  const [asOf, setAsOf] = useState(book.settings.today)
  const preview = previewRow(book, row.id, asOf) || row
  const eligible = nextEligibleDate(row)
  const illustrated = stormwaterArt(row)
  const start = window?.start || book.settings.today
  const end = window?.end || book.settings.today
  const endDay = dayNumber(end) ?? 0
  const startDay = dayNumber(start) ?? endDay
  const span = Math.max(1, endDay - startDay)
  const currentDay = dayNumber(asOf) ?? endDay
  const pct = ((currentDay - startDay) * 100) / span
  const eligibleDay = eligible ? dayNumber(eligible) : null
  const eligiblePct = eligibleDay === null ? null : ((eligibleDay - startDay) * 100) / span
  const simulated = asOf !== book.settings.today
  const group = report.groups.find((entry) => entry.items.some((item) => item.id === row.id))
  const readout = useMemo(() => {
    if (layer === 'held')
      return {
        ref: `${book.columns?.Blocking || 'Q'}${row.row}`,
        title: row.blocking || 'No blocking entry',
        body: row.blocking
          ? `Register ${book.columns?.Blocking || ''}${row.row} names the work waiting on this item. No revised date is inferred.`
          : 'The Blocking cell is blank. This item is not described as holding anything up.',
      }
    if (layer === 'sent')
      return {
        ref: `${book.columns?.['Reminders sent'] || 'N'}${row.row} · ${book.columns?.['Last reminder'] || 'O'}${row.row}`,
        title:
          row.reminders === 0
            ? 'No reminders sent'
            : `${row.reminders} reminder${row.reminders === 1 ? '' : 's'}`,
        body: row.last
          ? `The last reminder was sent on ${formatDate(row.last, true)}. The register gives the count and the latest date only.`
          : 'No last reminder date is recorded.',
      }
    return {
      ref: `${book.columns?.Item || 'C'}${row.row} · ${book.columns?.['Owed by'] || 'E'}${row.row}`,
      title: row.title,
      body: `${row.name} owes this item on ${row.project}. Due ${formatDate(row.due, true)}.`,
    }
  }, [book.columns, layer, row])

  return (
    <div className="xray">
      <article>
        <button className="back" onClick={onBack}>
          Back to the overview
        </button>
        <div className="micro">
          {row.id}, {row.project}
        </div>
        <h1>
          {preview.reminders >= preview.settings.threshold && preview.stage !== 'Wait' ? (
            <>
              When can we
              <br />
              escalate<em>?</em>
            </>
          ) : (
            <>
              When can we
              <br />
              follow up<em>?</em>
            </>
          )}
        </h1>
        <div className="layers">
          {LAYERS.map((item) => (
            <button
              key={item.id}
              aria-pressed={layer === item.id}
              onClick={() => setLayer(item.id)}
            >
              <span>{item.n}</span>
              {item.label}
            </button>
          ))}
        </div>
        <div id="readout" aria-live="polite">
          <div className="micro">Register / {readout.ref}</div>
          <h2>{readout.title}</h2>
          <p>{readout.body}</p>
        </div>
        <div className="ruling split">
          <strong>{STAGE[preview.stage] ?? preview.stage}</strong>
          <span>
            {formatDate(asOf)},{' '}
            {preview.late !== null ? `${preview.late} days late` : preview.stage}
          </span>
        </div>
        <p className="preview-flag">
          A preview of the rule on another day. The register stays at{' '}
          {formatDate(book.settings.today, true)}.
        </p>
        {historyBroken ? (
          <p>Replay is unavailable because the reminder history is incomplete or inconsistent.</p>
        ) : (
          <>
            <label className="split" htmlFor="replay-date">
              <span>Replay date</span>
              <span>
                {preview.since === null
                  ? 'No reminder yet'
                  : `${preview.since} days since the last reminder, ${row.settings.gap} needed`}
              </span>
            </label>
            <input
              id="replay-date"
              type="range"
              min={startDay}
              max={endDay}
              value={currentDay}
              aria-valuetext={formatDate(asOf, true)}
              style={{ ['--pct' as string]: pct + '%' }}
              onChange={(event) => setAsOf(isoFromDay(Number(event.target.value)))}
            />
            <div className="ruler">
              <span>{formatDate(start)}</span>
              {eligible && eligiblePct !== null && eligiblePct >= 0 && eligiblePct <= 100 && (
                <button
                  type="button"
                  style={{ left: Math.min(eligiblePct, 78) + '%' }}
                  onClick={() => setAsOf(eligible)}
                >
                  {eligiblePct > 82 ? 'Eligible' : `${formatDate(eligible)} · Eligible`}
                </button>
              )}
              <span>{formatDate(end)}</span>
            </div>
          </>
        )}
        <p id="reason" aria-live="polite">
          {preview.rule}
          {group?.stage === 'Escalate' && preview.stage === 'Escalate'
            ? group.ccName
              ? ` Copy ${group.ccName}.`
              : ' No escalation contact is recorded.'
            : ''}
        </p>
        <div className="actions">
          <button className="outline" onClick={() => setAsOf(book.settings.today)}>
            Return to {formatDate(book.settings.today)}
          </button>
          {row.status.toLowerCase() === 'open' && !simulated && (
            <button className="outline" onClick={() => onReceive(row.id)}>
              Mark received
            </button>
          )}
        </div>
        {simulated && <p>Receipt and approval stay unavailable while a preview date is showing.</p>}
      </article>
      {illustrated ? (
        <figure className={`drawing ${preview.stage === 'Escalate' ? 'ready' : ''}`}>
          <img
            src="/art/section.png"
            alt="Illustrative section of a building and drainage layout. Register cells supply the evidence."
          />
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <path
              d={`M0 ${layer === 'held' ? 40 : 58}H12L${layer === 'held' ? 52 : layer === 'missing' ? 48 : 45} ${
                layer === 'held' ? 28 : layer === 'missing' ? 69 : 87
              }H${layer === 'held' ? 61 : layer === 'missing' ? 57 : 54}`}
            />
          </svg>
          {LAYERS.map((item, index) => {
            const anchors = [
              [61, 28],
              [57, 69],
              [54, 87],
            ][index]
            return (
              <button
                key={item.id}
                className="locator"
                aria-label={item.label}
                aria-pressed={layer === item.id}
                style={{ left: anchors[0] + '%', top: anchors[1] + '%' }}
                onClick={() => setLayer(item.id)}
              >
                {item.n}
              </button>
            )
          })}
          <figcaption>Illustrative section · Register cells supply all evidence</figcaption>
        </figure>
      ) : (
        <figure className="plain-evidence">
          <div className="micro">Source record · {row.id}</div>
          <h2>{row.project}</h2>
          <p>
            This view uses the register and the reminder rule. No drawing is shown, because the
            workbook does not describe a matching structure.
          </p>
          <div className="calculation">
            <div className="micro">
              Settings today − Register {book.columns?.['Date due']}
              {row.row}
            </div>
            <h2>
              {formatDate(book.settings.today, true)} − {formatDate(row.due, true)}{' '}
              <span>{row.late !== null ? `= ${row.late} days` : row.stage}</span>
            </h2>
          </div>
          <dl className="facts">
            <div className="fact">
              <dt>Due</dt>
              <dd>{formatDate(row.due, true)}</dd>
            </div>
            <div className="fact">
              <dt>Reminders sent</dt>
              <dd>{row.reminders}</dd>
            </div>
            <div className="fact">
              <dt>Last reminder</dt>
              <dd>{row.last ? formatDate(row.last, true) : 'None recorded'}</dd>
            </div>
            <div className="fact">
              <dt>Blocking</dt>
              <dd>{row.blocking || 'No entry'}</dd>
            </div>
          </dl>
          <p className="micro">
            Preview stage on {formatDate(asOf, true)} · {STAGE[preview.stage] ?? preview.stage}
          </p>
        </figure>
      )}
    </div>
  )
}
