import type { Report } from './types'
import {
  blockers,
  rankedChases,
  recordedWeek,
  daysHeld,
  agendaText,
  topBlockerDescription,
} from './briefData'
import { formatDate } from './dates'
import { STAGE } from './plain'
import './brief.css'

export { topBlockerDescription } from './briefData'
export function Brief({
  report,
  onSelect,
  onDraft,
}: {
  report: Report
  onSelect: (id: string) => void
  onDraft: (key: string) => void
}) {
  const ranked = rankedChases(report),
    map = blockers(report),
    week = recordedWeek(report)
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([agendaText(report)], { type: 'text/plain;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'threadline-meeting-agenda.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <section className="brief" aria-label="Morning brief">
      <div className="brief-top">
        <div>
          <div className="brief-kicker">
            MORNING BRIEF <span> / </span>{' '}
            {week.end ? formatDate(week.end, true).toUpperCase() : 'DATE UNAVAILABLE'}
          </div>
          <h1>What’s holding up work?</h1>
          <p>Open items grouped by the work they block.</p>
        </div>
        <button className="brief-export" onClick={download}>
          Export meeting agenda <span>→</span>
        </button>
      </div>
      <div className="brief-headline">
        <div className="brief-number">
          01 <span>/ THE PRIORITY</span>
        </div>
        <div>
          <h2>{topBlockerDescription(report)}</h2>
          <p>
            {ranked.length} {ranked.length === 1 ? 'person is' : 'people are'} to chase today. The
            list below puts recorded blockers first.
          </p>
        </div>
      </div>
      <div className="brief-grid">
        <div className="brief-main">
          <div className="brief-section-head">
            <div>
              <div className="brief-kicker">02 / THE CHASE</div>
              <h2>Who to contact first</h2>
            </div>
            <span>{ranked.length} PEOPLE</span>
          </div>
          <p className="brief-caption">
            Ranked by blocking items, high priority, stage, then days late.
          </p>
          {ranked.length === 0 ? (
            <p className="brief-empty">Nobody to chase today.</p>
          ) : (
            <div className="brief-list">
              {ranked.map((g, i) => (
                <div className="brief-person" key={g.key}>
                  <div className="brief-index">{String(i + 1).padStart(2, '0')}</div>
                  <div className="brief-person-body">
                    <div className="brief-person-top">
                      <strong>{g.name || 'Unassigned'}</strong>
                      <span>{(STAGE[g.stage] ?? g.stage).toUpperCase()}</span>
                    </div>
                    <p>
                      {g.org} · {g.items.length} {g.items.length === 1 ? 'item' : 'items'}
                    </p>
                    <div className="brief-item-list">
                      {g.items.map((item) => (
                        <button key={item.key} onClick={() => onSelect(item.id)}>
                          <span>{item.id}</span> {item.title}{' '}
                          <small>
                            {item.late} days late
                            {daysHeld(item) !== null ? ` · held ${daysHeld(item)} days` : ''}
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    className="brief-open"
                    onClick={() => onDraft(g.key)}
                    aria-label={`Open the letter to ${g.name}`}
                  >
                    →
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <aside className="brief-aside">
          <div className="brief-kicker">03 / THE BLOCKING MAP</div>
          <h2>Work waiting on people</h2>
          <p className="brief-caption">
            Open items with a recorded Blocking value. Lines connect work to the people who owe it.
          </p>
          {map.length ? (
            <div className="brief-map">
              {map.map((b, i) => (
                <div className="brief-map-row" key={b.label}>
                  <div className="brief-map-node">
                    <span>{String(i + 1).padStart(2, '0')}</span>
                    <strong>{b.label}</strong>
                    <small>
                      {b.items.length} open {b.items.length === 1 ? 'item' : 'items'}
                    </small>
                  </div>
                  <div className="brief-owners">
                    {b.owners.map((o) => (
                      <div key={o.key}>
                        <span className="brief-dot" />
                        <button
                          className="open-blocker"
                          onClick={() => onSelect(o.ids[0])}
                          title={o.ids.join(', ')}
                        >
                          {o.name} <small>{o.count}</small>
                        </button>
                        {o.ids.length > 1 &&
                          o.ids.map((id) => (
                            <button key={id} className="block-ref" onClick={() => onSelect(id)}>
                              {id}
                            </button>
                          ))}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="brief-empty">No blocking work recorded on open items.</p>
          )}
          <div className="brief-week">
            <div className="brief-kicker">04 / RECORDED IN THE LAST 7 DAYS</div>
            <h2>Activity this week</h2>
            <div className="brief-week-stats">
              <div>
                <b>{week.requested}</b>
                <span>requested</span>
              </div>
              <div>
                <b>{week.received}</b>
                <span>received</span>
              </div>
              <div>
                <b>{week.reminded}</b>
                <span>last reminders</span>
              </div>
            </div>
            <p>
              Dates recorded {week.start ? formatDate(week.start) : '?'} to{' '}
              {week.end ? formatDate(week.end, true) : '?'}, inclusive. Only the latest reminder per
              row is available. Earlier activity cannot be compared.
            </p>
          </div>
        </aside>
      </div>
      <div className="brief-bottom">
        Ball in court means the named person owes the next action. Days held starts on the request
        date. Blocking and priority guide the order. The workbook contains no critical path data.
      </div>
    </section>
  )
}
