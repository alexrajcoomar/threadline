import { useMemo, useState } from 'react'
import type { Book, Report, Result } from './types'
import { identity } from './engine'
import { STAGE } from './plain'
import { formatDate } from './dates'

const ART_SITES = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm']
const HEIGHTS = ['76%', '43%', '62%', '51%', '38%']
const PINS = ['64%', '78%', '72%', '86%', '92%']

function siteKey(name: string) {
  return name.replace(/^project\s+/i, '').trim()
}

export function illustratedStreet(projects: string[]) {
  return (
    projects.length === 5 &&
    projects.every((project, index) => siteKey(project) === ART_SITES[index])
  )
}

type Filter = 'All overdue' | 'Escalate' | 'Wait'

export function SiteWalk({
  book,
  report,
  onInspect,
  onCrossSection,
}: {
  book: Book
  report: Report
  onInspect: (id: string) => void
  onCrossSection: (id: string) => void
}) {
  const projects = useMemo(() => {
    const seen: string[] = []
    for (const item of book.items) if (!seen.includes(item.project)) seen.push(item.project)
    return seen
  }, [book.items])
  const street = illustratedStreet(projects)
  const [site, setSite] = useState(0)
  const [filter, setFilter] = useState<Filter>('All overdue')
  const overdue = report.rows.filter((row) => row.overdue)
  const matches = (row: Result) => filter === 'All overdue' || row.stage === filter
  const matching = overdue.filter(matches)
  const maxLate = Math.max(1, ...overdue.map((row) => row.late || 0))
  const current = projects[site] || projects[0]
  const rows = matching
    .filter((row) => row.project === current)
    .sort((a, b) => (b.late || 0) - (a.late || 0))
  const people = new Set(rows.map((row) => identity(row, book))).size
  const longest = rows[0]
  const countAt = (project: string) => matching.filter((row) => row.project === project).length

  return (
    <div className="sitewalk">
      <section className="streetTop split">
        <div>
          <h1>
            {matching.length}{' '}
            {filter === 'All overdue'
              ? 'overdue'
              : filter === 'Escalate'
                ? 'to escalate'
                : 'waiting'}
            {' across '}
            {projects.length} sites
          </h1>
        </div>
        <div className="switch">
          {(['All overdue', 'Escalate', 'Wait'] as Filter[]).map((item) => (
            <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>
              {item}
            </button>
          ))}
        </div>
      </section>
      {street ? (
        <section className="district">
          <img
            src="/art/street.png"
            alt="Illustrative scale models. Building height does not represent delay."
          />
          {projects.map((project, index) => (
            <button
              key={project}
              className="lot"
              aria-pressed={site === index}
              aria-label={`${project}, ${countAt(project)} items`}
              style={{
                ['--i' as string]: index,
                ['--height' as string]: HEIGHTS[index],
                ['--pin' as string]: PINS[index],
              }}
              onClick={() => setSite(index)}
            >
              <span className="pin" />
              <span className="lotlabel">
                <span>{project}</span> <b>{countAt(project)}</b>
              </span>
            </button>
          ))}
        </section>
      ) : (
        <section className="project-cards">
          <p>
            This workbook’s projects are shown by name. No building illustration is assigned unless
            the register uses the five illustrated site names.
          </p>
          {projects.map((project, index) => (
            <button
              key={project}
              className="project-card"
              aria-pressed={site === index}
              onClick={() => setSite(index)}
            >
              <strong>{project}</strong>
              <span>{countAt(project)} matching</span>
              <span className="miniBars">
                {matching
                  .filter((row) => row.project === project)
                  .slice(0, 12)
                  .map((row) => (
                    <i
                      key={row.id}
                      style={{ height: `${Math.max(8, ((row.late || 0) / maxLate) * 48)}px` }}
                    />
                  ))}
              </span>
            </button>
          ))}
        </section>
      )}
      <section className="siteInfo split">
        <div>
          <div className="micro">
            {current}, {filter.toLowerCase()}
          </div>
          <h2>
            {people} {people === 1 ? 'person' : 'people'} affected
          </h2>
        </div>
        <div className="miniBars" aria-label="Days late for each matching item">
          {rows.slice(0, 12).map((row) => (
            <button
              key={row.id}
              title={`${row.id} · ${row.late} days late`}
              aria-label={`Inspect ${row.id}, ${row.late} days late`}
              style={{ height: `${Math.max(10, ((row.late || 0) / maxLate) * 48)}px` }}
              onClick={() => onInspect(row.id)}
            />
          ))}
        </div>
        <div>
          <div className="micro">Longest delay</div>
          <strong>{longest ? `${longest.late} days, ${longest.name}` : 'No matching items'}</strong>
        </div>
        <button
          className="primary"
          disabled={!rows.length}
          onClick={() => rows[0] && onInspect(rows[0].id)}
        >
          See the longest delay
        </button>
      </section>
      <div className="site-list">
        {rows.map((row) => (
          <button className="row" key={row.id} onClick={() => onInspect(row.id)}>
            <span>
              <small>
                {row.id}, {row.name}
              </small>
              {row.title}
            </span>
            <strong>
              {STAGE[row.stage] ?? row.stage}, {row.late} days late
            </strong>
          </button>
        ))}
        {!rows.length && <p>No matching items remain for this project and filter.</p>}
      </div>
      <footer className="split site-foot">
        <span>Illustrative models do not encode delay. Each bar shows one item’s days late.</span>
        {longest && (
          <button onClick={() => onCrossSection(longest.id)}>
            Replay the rule for {longest.id}
          </button>
        )}
      </footer>
    </div>
  )
}
