import { undatedPromises, promiseTicks } from './promiseTicks'
import './promises.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Book, Report, Result, Stage } from './types'
import { identity } from './engine'
import { dayNumber, formatDate, monthLabel } from './dates'

const STAGE_MARK: Record<string, string> = {
  Wait: 'II',
  'Reminder 1': '1',
  'Reminder 2': '2',
  Escalate: '↑',
}
const STAGE_LABEL: Record<string, string> = {
  Wait: 'Wait',
  'Reminder 1': 'First reminder',
  'Reminder 2': 'Second reminder',
  Escalate: 'Escalate',
}
const CHASE: Stage[] = ['Reminder 1', 'Reminder 2', 'Escalate']

function route(x: number, y: number, u: number, v: number) {
  return `M${x} ${y} C${x + (u - x) * 0.48} ${y} ${u - (u - x) * 0.48} ${v} ${u} ${v}`
}

function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
}

function pathDistance(path: SVGPathElement, x: number, y: number) {
  const len = path.getTotalLength()
  if (!Number.isFinite(len) || len === 0) return Infinity
  const steps = Math.max(32, Math.ceil(len / 2.5))
  let best = Infinity
  let bestAt = 0
  for (let i = 0; i <= steps; i++) {
    const at = (len * i) / steps
    const point = path.getPointAtLength(at)
    const dist = Math.hypot(point.x - x, point.y - y)
    if (dist < best) {
      best = dist
      bestAt = at
    }
  }
  const span = len / steps
  for (let i = 0; i <= 10; i++) {
    const at = Math.min(len, Math.max(0, bestAt - span + (2 * span * i) / 10))
    const point = path.getPointAtLength(at)
    best = Math.min(best, Math.hypot(point.x - x, point.y - y))
  }
  return best
}

function strandDistance(group: SVGGElement, x: number, y: number) {
  let best = Infinity
  for (const path of group.querySelectorAll('path')) {
    if (path.classList.contains('travel') || path.getAttribute('stroke') === '#f8f6f2') continue
    best = Math.min(best, pathDistance(path, x, y))
  }
  const circle = group.querySelector('circle')
  if (circle) {
    best = Math.min(
      best,
      Math.hypot(Number(circle.getAttribute('cx')) - x, Number(circle.getAttribute('cy')) - y),
    )
  }
  const diamond = group.querySelector('rect[transform]')
  if (diamond) {
    best = Math.min(
      best,
      Math.hypot(
        Number(diamond.getAttribute('x')) + 3.5 - x,
        Number(diamond.getAttribute('y')) + 3.5 - y,
      ),
    )
  }
  return best
}

function nearestStrand(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  selected: string,
  limit = 11,
) {
  const point = svgPoint(svg, clientX, clientY)
  if (!point) return ''
  const ranked = [...svg.querySelectorAll<SVGGElement>('g.thread[data-item]')]
    .map((group) => ({
      id: group.getAttribute('data-item') || '',
      dist: strandDistance(group, point.x, point.y),
    }))
    .filter((item) => item.id && item.dist <= limit)
    .sort((a, b) => a.dist - b.dist)
  if (!ranked.length) return ''
  const close = ranked.filter((item) => item.dist <= ranked[0].dist + 1.25)
  return close.find((item) => item.id === selected)?.id || ranked[0].id
}

function reservedTarget(target: Element) {
  return Boolean(
    target.closest('.person') ||
    target.closest('#drag') ||
    target.closest('g.click[aria-label$="overdue"]'),
  )
}

export function Timeline({
  book,
  report,
  selected,
  onSelect,
  onOpen,
  onProject,
  onPerson,
  onStage,
  onGap,
  onReceive,
  onInterval,
  onEvidence,
}: {
  book: Book
  report: Report
  selected: string
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onProject: (project: string) => void
  onPerson: (key: string) => void
  onStage: (stage: Stage) => void
  onGap: (gap: number) => void
  onReceive: (id: string) => void
  onInterval: () => void
  onEvidence: (id: string) => void
}) {
  const plot = useRef<SVGSVGElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1200, h: 440 })
  useLayoutEffect(() => {
    const fit = () => {
      const box = frame.current?.getBoundingClientRect()
      if (!box?.width) return
      // Fill the screen but leave the legend and the selected item in view.
      const h = Math.max(325, window.innerHeight - (box.top + window.scrollY) - 154)
      setSize((old) => (old.w === box.width && old.h === h ? old : { w: box.width, h }))
    }
    fit()
    const observer = new ResizeObserver(fit)
    if (frame.current) observer.observe(frame.current)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [])
  const dragging = useRef(false)
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const overdue = report.rows.filter((row) => row.overdue)
  const focus =
    report.rows.find((row) => row.id === selected) ||
    overdue.find((row) => row.id === selected) ||
    overdue[0]
  const gap = book.settings.gap
  const today = dayNumber(book.settings.today) ?? 0

  const layout = useMemo(() => {
    const rows = [...overdue].sort((a, b) => {
      const projects = [...new Set(book.items.map((item) => item.project))]
      return (
        projects.indexOf(a.project) - projects.indexOf(b.project) ||
        a.due.localeCompare(b.due) ||
        a.id.localeCompare(b.id)
      )
    })
    const projects = [...new Set(rows.map((row) => row.project))]
    const chasePeople: { key: string; name: string; email: string; count: number }[] = []
    for (const row of rows) {
      if (!CHASE.includes(row.stage)) continue
      const key = identity(row, book)
      if (!chasePeople.some((person) => person.key === key)) {
        const group = report.groups.find((item) => item.key === key)
        chasePeople.push({
          key,
          name: row.name,
          email: group?.email || row.email,
          count: group?.items.length || 1,
        })
      }
    }
    const dates = rows.flatMap((row) =>
      [
        row.due,
        row.last,
        ...promiseTicks(row)
          .map((t) => t.date)
          .filter((d) => (dayNumber(d) ?? today) <= today),
      ].filter(Boolean),
    )
    const earliest = Math.min(today - 28, ...dates.map((iso) => dayNumber(iso) ?? today))
    const start = Math.min(earliest, today - 1)
    const span = Math.max(1, today - start)
    const top = 72
    const rowH = Math.max(12, (size.h - top - 12) / Math.max(1, rows.length))
    const height = top + rows.length * rowH + 12
    const labelW = Math.min(
      230,
      Math.max(158, ...projects.map((project) => project.length * 9 + 26)),
    )
    const junction = labelW + 12
    const curveEnd = junction + size.w * 0.08
    const calStart = curveEnd + 16
    const peopleX = size.w - 196
    const todayX = peopleX - Math.max(150, size.w * 0.13)
    const x = (iso: string) => {
      const day = dayNumber(iso)
      if (day === null) return calStart
      return calStart + ((todayX - calStart) * (day - start)) / span
    }
    const y = (index: number) => top + rowH / 2 + index * rowH
    const edge = x(new Date((today - gap) * 86400000).toISOString().slice(0, 10))
    return {
      rows,
      projects,
      chasePeople,
      start,
      span,
      rowH,
      height,
      personY: (i: number) =>
        top + 12 + (i * (height - top - 32)) / Math.max(13, chasePeople.length - 1),
      x,
      y,
      edge,
      labelW,
      junction,
      curveEnd,
      calStart,
      todayX,
      peopleX,
    }
  }, [book, overdue, report.groups, gap, today, size])

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!dragging.current || !plot.current) return
      const matrix = plot.current.getScreenCTM()
      if (!matrix) return
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      const dayWidth = (layout.todayX - layout.calStart) / layout.span
      const next = Math.round((layout.todayX - point.x) / dayWidth)
      onGap(Math.min(Math.max(next, 0), Math.min(28, layout.span)))
    }
    const stop = () => {
      dragging.current = false
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [layout.span, layout.todayX, layout.calStart, onGap])

  if (!focus) {
    return (
      <div className="empty">
        <h1>Nothing overdue.</h1>
        <p>
          All open items with a due date are clear as of {formatDate(book.settings.today, true)}.
        </p>
      </div>
    )
  }

  const relatedKey = identity(focus, book)
  const ticks: number[] = []
  for (let day = layout.start; day <= today; day++) {
    if (day === layout.start || day === today || (today - day) % 7 === 0) ticks.push(day)
  }
  const activate = (id: string) => {
    if (!id) return
    if (id === focus.id) onOpen(id)
    else onSelect(id)
  }
  const showTip = (id: string, clientX: number, clientY: number) => {
    const row = layout.rows.find((item) => item.id === id)
    if (!row) {
      setTip(null)
      return
    }
    setTip({
      x: clientX,
      y: clientY,
      text: `${row.id}, ${row.name}, ${row.late} days late\n${row.title}\n${STAGE_LABEL[row.stage] || row.stage}${
        row.since !== null ? `, ${row.since} days since the last reminder` : ''
      }`,
    })
  }

  return (
    <>
      <div className="phoneDates">
        <button onClick={onInterval}>{gap} days between reminders · Change</button>
        {[...overdue]
          .sort((a, b) => (b.late ?? 0) - (a.late ?? 0))
          .map((i) => (
            <button key={i.key} onClick={() => onEvidence(i.id)}>
              <span>
                {formatDate(i.due)}
                <b>{i.late} days late</b>
              </span>
              <span>
                {i.project} · {i.id}
                <strong>{i.title}</strong>
                {i.name} · {STAGE_LABEL[i.stage] || i.stage}
              </span>
            </button>
          ))}
      </div>
      <div className="graph" ref={frame}>
        <svg
          id="plot"
          ref={plot}
          viewBox={`0 0 ${size.w} ${layout.height}`}
          style={{ height: layout.height }}
          role="group"
          aria-label="Project to person reminder timeline"
          onClick={(event) => {
            const target = event.target as Element
            if (reservedTarget(target) || target.classList.contains('row-hit')) return
            activate(nearestStrand(event.currentTarget, event.clientX, event.clientY, focus.id))
          }}
          onPointerMove={(event) => {
            const target = event.target as Element
            if (reservedTarget(target)) {
              setTip(null)
              return
            }
            const rowId = target.classList.contains('row-hit')
              ? target.closest('[data-item]')?.getAttribute('data-item') || ''
              : nearestStrand(event.currentTarget, event.clientX, event.clientY, focus.id)
            showTip(rowId, event.clientX, event.clientY)
          }}
          onPointerLeave={() => setTip(null)}
        >
          <defs>
            <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse">
              <path d="M0 7L7 0" stroke="#e6d9d6" strokeWidth="1" />
            </pattern>
          </defs>
          <rect
            x={layout.edge}
            width={Math.max(0, layout.todayX - layout.edge)}
            y="58"
            height={layout.height - 64}
            fill="#f3ece9"
          />
          <rect
            x={layout.edge}
            width={Math.max(0, layout.todayX - layout.edge)}
            y="58"
            height={layout.height - 64}
            fill="url(#hatch)"
          />
          <g className="cap">
            <text x="0" y="22">
              Project
            </text>
            <text x={layout.calStart - 18} y="22">
              {monthLabel(book.settings.today)}
            </text>
            <text x={layout.todayX} textAnchor="middle" y="22">
              Today
            </text>
            <text x={layout.peopleX - 5} y="22">
              Follow up with
            </text>
            <text x={size.w} textAnchor="end" y="22">
              Items
            </text>
          </g>
          {ticks.map((day) => {
            const iso = new Date(day * 86400000).toISOString().slice(0, 10)
            const x = layout.x(iso)
            const underTab = Math.abs(x - layout.edge) < 28
            return (
              <g key={day}>
                <path
                  d={`M${x} 58V${day === today || day === layout.start ? layout.height - 6 : 64}`}
                  stroke={day === today || day === layout.start ? '#d5ccc8' : '#b5aaa9'}
                />
                {!underTab && (
                  <text x={x} y="48" textAnchor="middle" className="tick">
                    {iso.slice(8)}
                  </text>
                )}
              </g>
            )
          })}
          {layout.projects.map((project) => {
            const items = layout.rows.filter((row) => row.project === project)
            const first = layout.rows.indexOf(items[0])
            const cy = layout.y(first + (items.length - 1) / 2)
            return (
              <g
                key={project}
                className="click"
                tabIndex={0}
                role="button"
                aria-label={`${project}, ${items.length} overdue`}
                onClick={() => onProject(project)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onProject(project)
                  }
                }}
              >
                <text x="0" y={cy + 5} className="major">
                  {project}
                </text>
                <text x={layout.labelW - 16} y={cy + 5} textAnchor="end" className="tick">
                  {items.length}
                </text>
                <circle cx={layout.junction} cy={cy} r="4" />
              </g>
            )
          })}
          {[...layout.rows]
            .map((row, index) => ({ row, index }))
            .sort((a, b) => Number(a.row.id === focus.id) - Number(b.row.id === focus.id))
            .map(({ row, index }) => {
              const yy = layout.y(index)
              const projectItems = layout.rows.filter((item) => item.project === row.project)
              const cy = layout.y(
                layout.rows.indexOf(projectItems[0]) + (projectItems.length - 1) / 2,
              )
              const chase = CHASE.includes(row.stage)
              const personIndex = layout.chasePeople.findIndex(
                (person) => person.key === identity(row, book),
              )
              const to = layout.personY(personIndex)
              const selectedRow = row.id === focus.id
              const active =
                identity(row, book) === relatedKey &&
                (!CHASE.includes(focus.stage) ? row.id === focus.id : chase)
              const color = selectedRow
                ? '#c84b24'
                : active
                  ? '#4a1935'
                  : chase
                    ? '#8f8287'
                    : '#a69a9c'
              const width = selectedRow ? 2.7 : active ? 2 : 1.25
              const left =
                route(layout.junction, cy, layout.curveEnd, yy) + ` H${layout.x(row.due)}`
              const right =
                chase && personIndex >= 0 ? route(layout.todayX + 54, yy, layout.peopleX, to) : ''
              const path = `M${layout.x(row.due)} ${yy} H${layout.todayX + 54} ${right}`
              return (
                <g
                  key={row.key}
                  data-item={row.id}
                  className="thread click"
                  tabIndex={0}
                  role="button"
                  aria-label={`${row.id}, ${row.name}, ${row.title}, ${STAGE_LABEL[row.stage] || row.stage}`}
                  onClick={() => activate(row.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      activate(row.id)
                    }
                  }}
                >
                  <path
                    d={left}
                    fill="none"
                    stroke={active ? color : '#ddd4d1'}
                    strokeWidth={active ? 1.55 : 1}
                  />
                  {chase && <path d={right} stroke="#f8f6f2" strokeWidth={width + 3} fill="none" />}
                  <path
                    d={path}
                    stroke={color}
                    strokeWidth={width}
                    fill="none"
                    strokeDasharray={chase ? undefined : '4 4'}
                  />
                  <circle
                    cx={layout.x(row.due)}
                    cy={yy}
                    r={selectedRow ? 5 : 3.8}
                    fill={color}
                    stroke="#f8f6f2"
                    strokeWidth="1.2"
                  />
                  {row.last && (
                    <rect
                      x={layout.x(row.last) - 3.5}
                      y={yy - 3.5}
                      width="7"
                      height="7"
                      transform={`rotate(45 ${layout.x(row.last)} ${yy})`}
                      fill="#f8f6f2"
                      stroke={color}
                      strokeWidth="1.6"
                    />
                  )}
                  {promiseTicks(row)
                    .filter((t) => (dayNumber(t.date) ?? Infinity) <= today)
                    .map((tick) => (
                      <path
                        key={`${tick.source}:${tick.date}`}
                        className="promise-tick"
                        d={`M${layout.x(tick.date)} ${yy - 6}v12`}
                      >
                        <title>{`Promise ${formatDate(tick.date, true)}, ${tick.source}`}</title>
                      </path>
                    ))}
                  {selectedRow && <path d={path} className="travel" pathLength={1} />}
                  <rect x={layout.todayX + 14} y={yy - 8} width="35" height="15" fill="#f8f6f2" />
                  <text
                    x={layout.todayX + 31}
                    y={yy + 4}
                    textAnchor="middle"
                    className="tick"
                    style={{ fill: active ? color : '#5e5458' }}
                  >
                    {STAGE_MARK[row.stage] || '·'}
                  </text>
                  <rect
                    className="row-hit"
                    x={layout.curveEnd}
                    y={yy - layout.rowH / 2 + 0.4}
                    width={layout.todayX - layout.curveEnd}
                    height={Math.max(12, layout.rowH - 0.8)}
                    fill="transparent"
                  />
                </g>
              )
            })}
          {layout.chasePeople.map((person, index) => {
            const cy = layout.personY(index)
            const active = person.key === relatedKey && CHASE.includes(focus.stage)
            return (
              <g
                key={person.key}
                className={`click person ${active ? 'active' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={`${person.name}, ${person.email ? person.count + ' items' : 'call note'}`}
                onClick={() => onPerson(person.key)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onPerson(person.key)
                  }
                }}
              >
                <rect
                  x={layout.peopleX - 10}
                  y={cy - 13}
                  width="206"
                  height="26"
                  fill="transparent"
                />
                <circle cx={layout.peopleX} cy={cy} r={active ? 5 : 3} />
                <text x={layout.peopleX + 15} y={cy + 5}>
                  {person.name}
                </text>
                <text x={size.w} y={cy + 5} textAnchor="end" className="tick">
                  {person.email ? `${person.count} →` : 'call'}
                </text>
              </g>
            )
          })}
          <path
            d={`M${layout.edge} 36 V${layout.height - 6}`}
            stroke="#4a1935"
            strokeDasharray="3 4"
            pointerEvents="none"
          />
          <g
            id="drag"
            tabIndex={0}
            role="slider"
            aria-label={`${gap} days between reminders. Drag left to wait longer.`}
            aria-valuemin={0}
            aria-valuemax={Math.min(28, layout.span)}
            aria-valuenow={gap}
            transform={`translate(${layout.edge} 0)`}
            onPointerDown={(event) => {
              dragging.current = true
              event.preventDefault()
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault()
                onGap(Math.min(gap + 1, Math.min(28, layout.span)))
              }
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault()
                onGap(Math.max(gap - 1, 0))
              }
            }}
          >
            <path d="M-49 7 H49 V35 H6 L0 41 L-6 35 H-49Z" fill="#4a1935" />
            <text y="26" textAnchor="middle" style={{ fill: 'white' }} className="tab">
              ‹ {gap} days ›
            </text>
          </g>
        </svg>
      </div>
      <div className="legend">
        <div>
          {(['Reminder 1', 'Reminder 2', 'Escalate', 'Wait'] as Stage[]).map((stage) => (
            <button key={stage} onClick={() => onStage(stage)}>
              <b>{STAGE_MARK[stage]}</b> {STAGE_LABEL[stage]}{' '}
              <strong>{overdue.filter((row) => row.stage === stage).length}</strong>
            </button>
          ))}
          <span className="keys">
            <i className="dot" /> Due <i className="diamond" /> Last reminder{' '}
            <span style={{ color: '#bd421f' }}>│</span> Recorded promise
          </span>
        </div>
        <button onClick={onInterval}>{gap} days between reminders · Change</button>
      </div>
      <section className="selection">
        <div>
          <div className="where">
            {focus.id} · {focus.name} · {focus.project}
          </div>
          <h3>{focus.title}</h3>
          {promiseTicks(focus).length > 0 && (
            <div className="promise-history">
              <strong>Recorded promises</strong>
              {promiseTicks(focus).map((t) => (
                <span key={`${t.source}:${t.date}`}>
                  {formatDate(t.date, true)} <small>({t.source})</small>
                </span>
              ))}
            </div>
          )}
          {undatedPromises(focus.notes).length > 0 && (
            <div className="promise-history">
              <strong>Promises in notes · year unspecified</strong>
              {undatedPromises(focus.notes).map((s, i) => (
                <span key={i}>{s}</span>
              ))}
            </div>
          )}
        </div>
        <div className="actions">
          <strong>
            {focus.overdue ? `${focus.late} days late` : STAGE_LABEL[focus.stage] || focus.stage}
          </strong>
          {CHASE.includes(focus.stage) && (
            <button onClick={() => onEvidence(focus.id)}>See the row</button>
          )}
          {focus.status.toLowerCase() === 'open' && focus.overdue && (
            <button onClick={() => onReceive(focus.id)}>Mark received</button>
          )}
          <button className="primary" onClick={() => onOpen(focus.id)}>
            {CHASE.includes(focus.stage) ? 'Open the letter' : 'See the row'}
          </button>
        </div>
      </section>
      {tip && (
        <div
          id="tip"
          style={{
            left: Math.min(window.innerWidth - 350, tip.x + 16),
            // Above the pointer, or below it where it would cover the days tab.
            top: tip.y < 330 ? tip.y + 22 : tip.y - 110,
          }}
        >
          {tip.text}
        </div>
      )}
    </>
  )
}
