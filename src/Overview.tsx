import { useRef, useState } from 'react'
import { useStrings } from './motion'
import type { Book, Chase, Issue, Report, Result } from './types'
import { dayNumber, formatDate } from './dates'
import { Skyline } from './Skyline'
import { blockers, rankedChases, topBlockerDescription } from './briefData'
import { gap, lateness, nextStep, STAGE } from './plain'
interface Props {
  wasLate?: boolean
  justClosed: string
  layout: string
  change: (name: string) => void
  book: Book
  report: Report
  inspect: (id: string) => void
  openPerson: (key: string) => void
  mark: (id: string) => void
  replay: (id: string) => void
  compare: () => void
  attention: () => void
  scores: () => void
  onSoon: (rows: Result[]) => void
}
/** Why this person comes first: how much is owed, how late it is and what is waiting for it. */
function oldest(g: Chase): string {
  const [worst] = [...g.items].sort((a, b) => (b.late ?? 0) - (a.late ?? 0))
  return `${worst.late} days late${worst.blocking ? `, holding up ${worst.blocking}` : ''}`
}
const why = (g: Chase) =>
  (g.items.length > 1 ? `${g.items.length} items, the oldest ` : '') + oldest(g)
export function Overview({
  justClosed,
  wasLate,
  layout,
  change,
  book,
  report,
  inspect,
  openPerson,
  mark,
  replay,
  compare,
  attention,
  scores,
  onSoon,
}: Props) {
  const [trace, setTrace] = useState(false)
  const [expanded, expand] = useState(false)
  const [hover, light] = useState<string>()
  const { rows, groups } = report,
    late = rows.filter((r) => r.overdue)
  const urgency: Record<string, number> = { Escalate: 3, 'Reminder 2': 2, 'Reminder 1': 1 }
  const ordered = rankedChases(report).sort((a, b) => urgency[b.stage] - urgency[a.stage]),
    first = ordered[0],
    due = groups.length
  const today = dayNumber(book.settings.today) ?? 0,
    soon = rows.filter(
      (r) =>
        r.stage === 'Not overdue' && (dayNumber(r.due) ?? Infinity) - today <= book.settings.window,
    )
  const spotlight = rows.find((r) => r.id === hover)
  // Point at a person, or at one of their windows: one person, their items, one letter.
  const [who, name] = useState<string>()
  const one = groups.find((a) => (who ? a.key === who : a.items.some((r) => r.id === hover)))
  const grid = useRef<HTMLDivElement>(null)
  const lines = useStrings(
    grid,
    one?.key,
    one?.items.map((r) => r.id),
  )
  const urgent = report.issues.find((i) =>
    ['contact', 'mismatch', 'invalid-email', 'ambiguous', 'receipt'].includes(i.kind),
  )
  const flat = layout === 'Timeline'
  const count = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's')
  const start = first && (
    <button className="goNow" onClick={() => openPerson(first.key)}>
      Review {due} letter{due === 1 ? '' : 's'} <span>→</span>
    </button>
  )
  const controls = (
    <div className="oModes">
      {['Sites', 'Timeline'].map((v) => (
        <button
          key={v}
          aria-pressed={v === layout}
          onClick={() => {
            // The list and the windows go away without saying that the pointer has left them.
            name(undefined)
            light(undefined)
            change(v)
          }}
        >
          {v === 'Sites' ? 'Projects' : v}
        </button>
      ))}
    </div>
  )
  const purpose = !late.length ? (
    <p>
      {rows.length} register items checked. {soon.length} due within {book.settings.window} days.{' '}
      {report.issues.length ? 'Settle the gaps in the register.' : 'No reminders needed today.'}
    </p>
  ) : !first ? (
    <p>Nobody to chase today. Check the items that wait and the gaps in the register.</p>
  ) : (
    <p>
      {due} {due === 1 ? 'person' : 'people'} to chase today. Start with <b>{first.name}</b>:{' '}
      {why(first)}.
    </p>
  )
  const queue = (
    <section className="owners">
      <div className="oTitle">
        <h2>Who to contact</h2>
        <span>
          {due > 7 ? (
            <button className="expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? 'Show fewer ↑' : 'Show all ' + due + ' ↓'}
            </button>
          ) : (
            <>
              {' '}
              {due} {due === 1 ? 'person' : 'people'}
            </>
          )}
        </span>
      </div>
      <div className="peopleList" data-expanded={expanded || undefined}>
        {!due && (
          <>
            <p className="quiet">Nobody to chase today.</p>
            {!!soon.length && (
              <button className="upcoming" onClick={() => onSoon(soon)}>
                View {soon.length} coming due →
              </button>
            )}
          </>
        )}
        {ordered.map((a) => (
          <button
            key={a.key}
            data-person={a.key}
            data-on={(one === a && !who) || undefined}
            onFocus={() => name(a.key)}
            onBlur={() => name(undefined)}
            onMouseEnter={() => name(a.key)}
            onMouseLeave={() => name(undefined)}
            onClick={() => {
              name(undefined)
              openPerson(a.key)
            }}
          >
            <b>{a.name} </b>
            <span>{nextStep(a)}</span>
            <small>{lateness(a)}</small>
            <Flag issues={report.issues.filter((i) => i.key === a.key)} />
            <i aria-hidden="true">→</i>
          </button>
        ))}
      </div>
      {due > 0 && (
        <button className="compareFast" onClick={compare}>
          Compare friendly and firm letters →
        </button>
      )}
    </section>
  )
  return (
    <div className={'overview ov' + layout} data-quiet={!late.length || undefined}>
      <div className="oLine">
        <div className="eyeline">
          {formatDate(book.settings.today, true)} &nbsp; / &nbsp; {rows.length} register items
        </div>
        {controls}
      </div>
      {layout === 'Brief' ? null : flat ? (
        <div className="oIntro">
          <div>
            <h1>{late.length} overdue items by project and person</h1>
            {purpose}
          </div>
          {start}
        </div>
      ) : (
        <>
          <div className="oIntro">
            <div>
              <h1 aria-live="polite">
                {late.length ? (
                  <>
                    {justClosed && wasLate && <del className="oldCount">{late.length + 1}</del>}
                    <span
                      className="tallyUp"
                      key={late.length}
                      data-rolled={(!!justClosed && wasLate) || undefined}
                    >
                      {late.length}
                    </span>
                    {late.length === 1 ? ' item' : ' items'} overdue across{' '}
                    {count(new Set(late.map((r) => r.project)).size, 'project')}.
                  </>
                ) : (
                  'No overdue items today.'
                )}
              </h1>
              {purpose}
            </div>
            {start}
          </div>
          {urgent && (
            <button className="alertLink" onClick={attention}>
              {report.rows.find((i) => i.id === urgent.id)?.name} · {urgent.title} · Review{' '}
              {report.issues.length === 1
                ? 'the gap'
                : `all ${report.issues.length} gaps in the register`}{' '}
              →
            </button>
          )}
          <div className="oGrid" ref={grid}>
            {one && lines.length > 0 && (
              <svg className="strings" aria-hidden="true" key={one.key}>
                {lines.map((d, i) => (
                  <path key={i} d={d} pathLength="1" style={{ animationDelay: i * 45 + 'ms' }} />
                ))}
              </svg>
            )}
            <section className="elevations">
              <div className="oTitle">
                <h2>Overdue by project</h2>
                <span>Choose a window to see its row.</span>
              </div>
              <Skyline
                justClosed={justClosed}
                wasLate={wasLate}
                items={rows}
                selected={who ? undefined : hover}
                related={
                  trace ? blockers(report)[0]?.items.map((i) => i.id) : one?.items.map((r) => r.id)
                }
                onSelect={inspect}
                onHover={light}
              />
              <div className="oFocus">
                {who && one ? (
                  <>
                    <strong>{one.name}</strong> {count(one.items.length, 'item')} on{' '}
                    {count(new Set(one.items.map((r) => r.project)).size, 'project')},{' '}
                    {one.email ? 'one letter' : 'one call'}.{' '}
                    {one.items.length === 1 ? 'It is' : 'The oldest is'} {oldest(one)}.
                  </>
                ) : spotlight ? (
                  <>
                    <strong>
                      {spotlight.id} · {spotlight.name}
                    </strong>{' '}
                    {spotlight.title} · {STAGE[spotlight.stage] ?? spotlight.stage}
                  </>
                ) : (
                  <button
                    onMouseEnter={() => setTrace(true)}
                    onMouseLeave={() => setTrace(false)}
                    onFocus={() => setTrace(true)}
                    onBlur={() => setTrace(false)}
                    onClick={() => change('Brief')}
                  >
                    <span>Holding up work</span> {topBlockerDescription(report)} →
                  </button>
                )}
              </div>
            </section>
            {queue}
          </div>
          <div className="oFooter">
            <button disabled={!report.issues.length} onClick={attention}>
              <b>{report.issues.length}</b> {report.issues.length === 1 ? 'gap' : 'gaps'} in the
              register {report.issues.length > 0 ? '→' : ''}
            </button>
            <button disabled={!soon.length} onClick={() => onSoon(soon)}>
              <b>{soon.length}</b> {soon.length === 1 ? 'item' : 'items'} due within{' '}
              {book.settings.window} {book.settings.window === 1 ? 'day' : 'days'}{' '}
              {soon.length > 0 ? '→' : ''}
            </button>
            <button onClick={scores}>How the checks scored →</button>
            <span>One checked letter or call note per person. You approve. Nothing sends.</span>
          </div>
        </>
      )}
    </div>
  )
}
/** A gap in the register, in words beside its mark. */
export function Flag({ issues }: { issues: Issue[] }) {
  if (!issues.length) return null
  return (
    <em className="flagWords" title={issues.map((i) => i.title).join(', ')}>
      <i className="flagPin" aria-hidden="true">
        !
      </i>
      {gap(issues)}
    </em>
  )
}
