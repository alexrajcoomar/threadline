import { useContext, useId, useState } from 'react'
import type { Result } from './types'
import { type elevation } from './city'
import { CityContext } from './CityContext'
import './skyline.css'
import { LIGHTS_FROM, lightStep } from './motion'
type Plan = ReturnType<typeof elevation>
type Vars = React.CSSProperties
type Props = {
  items: Result[]
  selected?: string
  related?: string[]
  justClosed: string
  wasLate?: boolean
  onSelect: (id: string) => void
  onHover: (id?: string) => void
}
const glyph: Record<string, string> = {
  'Reminder 1': '1',
  'Reminder 2': '2',
  'No due date': '?',
  Review: '!',
}
const blocks = (r: Result) => r.status.toLowerCase() === 'open' && !!r.blocking.trim()
function Roof({ plan }: { plan: Plan }) {
  const { seed, levels } = plan,
    { x, w } = levels.at(-1) ?? { x: 6, w: plan.width }
  const kind = seed % 7
  const vent = Math.min(27, w * 0.35)
  return (
    <g transform={`translate(${x} 0)`} strokeWidth=".9">
      <path fill="#fffef9" d={`M-2 0l14 -7h${w + 4}l-14 7Z`} />
      <path fill="#e9e8e0" d={`M-2 0v3h${w + 4}v-3M${w + 2} 3l14 -7v-3`} />
      <g transform={`translate(${8 + ((seed >>> 16) % 8)} -3)`} fill="#f5f4ee">
        {kind === 4 ? (
          <g fill="none">
            <path d="M4 0v-33h6v33M4 0l6-7 -6-7 6-7 -6-7M10 0l-6-7 6-7 -6-7 6-7M-10-28l17-10 51 10M7-38v10" />
            <path fill="#e3e2d9" d="M-12-28h73v4h-73zM-12-24h10v5h-10zM10-23h8v6h-8z" />
            <path d="M45-24v15l2 2q-2 4-4 0M15-28l5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4" />
          </g>
        ) : kind === 0 || kind === 5 ? (
          <g>
            <path d="M2 0l2-13h14l2 13M3 0l16-12M19 0L3-12" fill="none" />
            <path fill="#dddcd2" d="M0-12v-15h22v15q-11 4-22 0Z" />
            <path d="M-2-27l13-6 13 6q-13 3-26 0ZM0-22q11 3 22 0M0-16q11 3 22 0" />
          </g>
        ) : (
          <g>
            <path d={`M0 0v-12l8-4h${vent}v12l-8 4ZM0-12h${vent}v12m0-12 8-4M4-5h10M4-8h10`} />
            {kind === 1 && <path d="M11-14v-18m-6 5h12m-10-3h8M36 0v-11h5v11" fill="none" />}
            {kind === 2 && <path d="M29 0v-19h6v19m3 0v-15h6v15" />}
          </g>
        )}
      </g>
      {w > 78 && <path d={`M${w - 25} -3v-6h26v6m-5 0v-6m-6 0v6m-6 0v-6`} fill="none" />}
    </g>
  )
}
function Building({
  plan,
  byKey,
  related,
  selected,
  justClosed,
  wasLate,
  order,
  onSelect,
  onHover,
}: { plan: Plan; byKey: Map<string, Result>; order: Map<string, number> } & Omit<Props, 'items'>) {
  const { width: w, height: h, levels, pitch, seed, name, widthAll } = plan
  // The plan is kept from when the workbook was opened, so a slot without a row is left out.
  const slots = levels.flatMap((f) => f.slots).filter((s) => byKey.has(s.key))
  const rows = slots.flatMap((s) => byKey.get(s.key) ?? [])
  const scaffold = rows.some(blocks),
    count = rows.filter((r) => r.overdue).length
  const floorOf = new Map(levels.flatMap((f, i) => f.slots.map((s) => [s.key, i] as const)))
  const crown = seed % 7 === 4 ? 45 : 37
  const bx = 6 + w
  return (
    <div
      className="plot"
      data-fit={levels.length <= 9 || undefined}
      data-wide={widthAll > 165 || undefined}
    >
      <svg
        className="building"
        width={widthAll}
        height={h + crown + 3}
        viewBox={`0 ${-crown} ${widthAll} ${h + crown + 3}`}
        aria-label={name + ', ' + count + ' overdue'}
      >
        <g stroke="#575b53" strokeWidth=".85" fill="#f1f0ea" strokeLinejoin="round">
          <path d={`M6 ${h}v-16h${w}v16ZM${bx} ${h}l14-7v-16l-14 7`} />
          <path fill="#fffef9" d={`M${w / 2 - 6} ${h}v-13h24v13m-12 0v-13`} />
          <path d={`M${w / 2 - 10} ${h - 12}l6-3h31l-6 3Z`} fill="#cecec4" />
          {levels.map(({ x, y, w: fw }, i) => (
            <g transform={`translate(${x} ${y})`} key={i} data-floor style={{ '--f': i } as Vars}>
              <g className="rise">
                <path d={`M0 0H${fw}v${pitch}H0Z`} fill={seed % 2 ? '#f3f2ec' : '#ebeae2'} />
                <path d={`M${fw} 0l14-7v${pitch}l-14 7Z`} fill="#d3d3ca" />
                {Array.from({ length: 4 }, (_, k) => (
                  <path
                    key={k}
                    d={`M${fw + 3 + k * 3} ${-1.5 - k * 1.5}v${pitch}`}
                    stroke="#96988e"
                    strokeWidth=".55"
                  />
                ))}
                <path
                  d={`M${fw + 4} -2v${pitch}m6 -3v-${pitch}M3 0v${pitch}M${fw - 3} 0v${pitch}`}
                  opacity=".55"
                />
                <path
                  d={`M-2 26H${fw + 2}l14-7v2l-14 7H-2Z`}
                  fill={seed % 3 === 0 ? '#c2c1b7' : '#fffefb'}
                />
              </g>
            </g>
          ))}
          <g className="rise" style={{ '--f': levels.length } as Vars}>
            <Roof plan={plan} />
          </g>
          {Array.from({ length: 1 + ((seed >>> 5) % 4) }, (_, j) => (
            <path key={j} d={`M${11 + 4 * j} ${h - 11}v7`} strokeWidth=".7" stroke="#83877c" />
          ))}
          <path
            d={`M8 ${h - 3}h${w / 2 - 17}m28 0h${w / 2 - 15}M15 ${h - 15}v15M${bx - 10} ${h - 15}v15`}
            stroke="#a5a69c"
            fill="none"
          />
          {scaffold && (
            <g transform={`translate(${bx + 16} 0)`} stroke="#76796f" fill="none" strokeWidth=".85">
              <path d={`M0 ${h}V-10M13 ${h}V-10`} />
              {levels.map(({ y }) => (
                <path key={y} d={`M-2 ${y - 6}h17M0 ${y - 6}l13 28m0-28-13 28`} />
              ))}
              <path d={`M-2 ${h - 22}h17M0 ${h - 22}l13 22m0-22-13 22`} />
            </g>
          )}
        </g>
        {slots.map(({ x, y, size }, i) => {
          const r = rows[i],
            stage = r.stage,
            closed = stage === 'Received' || stage === 'Cancelled'
          return (
            <g
              key={r.key}
              className="pane"
              tabIndex={0}
              role="button"
              data-window={r.id}
              data-stage={stage}
              data-late={r.overdue || undefined}
              style={{ '--f': floorOf.get(r.key), '--n': order.get(r.key) ?? 0 } as Vars}
              data-active={selected === r.id || related?.includes(r.id) || undefined}
              data-closing={(justClosed === r.id && closed) || undefined}
              aria-label={`${name}, ${r.id}, ${r.title}, ${stage}${blocks(r) ? ', blocking ' + r.blocking : ''}`}
              transform={`translate(${x} ${y})`}
              onClick={() => onSelect(r.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(r.id)
                }
              }}
              onFocus={() => onHover(r.id)}
              onBlur={() => onHover()}
              onMouseEnter={() => onHover(r.id)}
              onMouseLeave={() => onHover()}
            >
              {justClosed === r.id && closed && (
                <g className="receiptTag" pointerEvents="none">
                  <path
                    d={`M${x < w / 2 ? -size / 2 : size / 2} 0H${(x < w / 2 ? 0 : w + 11) - x}V${-y - 6}`}
                    fill="none"
                    stroke="var(--signal)"
                    strokeWidth="2"
                  />
                  <rect x={-x} y={-y - 30} width={w + 12} height="25" fill="var(--signal)" />
                  <text
                    x={w / 2 - x + 6}
                    y={-y - 12}
                    textAnchor="middle"
                    style={{ fill: 'white', fontSize: Math.min(16, (w + 10) / 5.6) }}
                  >
                    {r.id.length < 10 ? r.id + ' ✓' : 'Received'}
                  </text>
                </g>
              )}
              <rect x={-size / 2 - 2} y="-14" width={size + 4} height="28" fill="transparent" />
              <rect className="glass" x={-size / 2} y="-11" width={size} height="20" />
              <path
                fill="none"
                stroke="currentColor"
                opacity=".22"
                d={`M${-size / 2 + 2} 8V-9h${size - 3}`}
              />
              {stage === 'Wait' ? (
                <path d="M-3 -7v12M3 -7v12" stroke="#32352f" strokeWidth="3" />
              ) : stage === 'Escalate' ? (
                <path d="M0 6V-7M-5 -2l5-5 5 5" stroke="#fff" fill="none" strokeWidth="2.4" />
              ) : (
                <text textAnchor="middle" y="5">
                  {glyph[stage] || ''}
                </text>
              )}
              {blocks(r) && (
                <path d={`M${-size / 2} 11h${size}`} stroke="#ac3615" strokeWidth="3" />
              )}
            </g>
          )
        })}
      </svg>
      <div className="siteName" title={name}>
        <span>{name.replace(/^project\s+/i, '') || name}</span>
        <b data-none={!count || undefined}>
          {wasLate && rows.some((r) => r.id === justClosed) && (
            <del className="oldCount">{count + 1}</del>
          )}
          {count}
        </b>
      </div>
    </div>
  )
}
export function Skyline({ items, ...props }: Props) {
  const plans = Array.from(useContext(CityContext).values())
  const byKey = new Map(items.map((r) => [r.key, r]))
  // The windows light from the least late to the most, so the last ones are where to start.
  const late = items.filter((r) => r.overdue).sort((a, b) => (a.late ?? 0) - (b.late ?? 0))
  const order = new Map(late.map((r, i) => [r.key, i]))
  const min = plans.some((p) => p.name.length > 24) ? 244 : 124
  return (
    <div
      className="skyline"
      style={{ '--from': LIGHTS_FROM + 'ms', '--step': lightStep(late.length) + 'ms' } as Vars}
    >
      <div
        className="plots"
        data-few={plans.length <= 2 || undefined}
        data-long={min > 200 || undefined}
        style={{
          gridTemplateColumns: `repeat(auto-fit,minmax(min(100%,max(${min}px,16.66%)),1fr))`,
        }}
      >
        {plans.map((plan) => (
          <Building key={plan.name} {...props} plan={plan} byKey={byKey} order={order} />
        ))}
      </div>
      <div className="skyKey">
        <p>
          Each window is one item. A lit window is late, and a taller building has more of them.
        </p>
        <Marks />
      </div>
    </div>
  )
}
const MARKS = [
  ['1', 'Late, first reminder is due', 'first'],
  ['2', 'Late, second reminder is due', 'second'],
  ['↑', 'Late after several reminders, time to copy someone in', 'escalate'],
  ['II', 'Late, and reminded too recently to ask again', 'wait'],
  ['', 'Something else is waiting for it', 'blocking'],
  ['?', 'No due date in the register', 'nodate'],
  ['', 'Not due yet', 'open'],
  ['', 'Received', 'closed'],
]
/** The full key, for whoever wants it. It opens under a pointer, by keyboard and by a press. */
function Marks() {
  const id = useId()
  const [over, setOver] = useState(false)
  const [kept, keep] = useState(false)
  const open = over || kept
  return (
    <div
      className="marksKey"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setOver(true)}
      onPointerLeave={() => setOver(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (setOver(false), keep(false))
      }}
      onBlur={() => keep(false)}
    >
      <button aria-expanded={open} aria-controls={id} onClick={() => keep(!kept)}>
        What the marks mean
      </button>
      <ul id={id} hidden={!open}>
        {MARKS.map(([mark, label, kind]) => (
          <li key={kind} data-kind={kind}>
            <b aria-hidden="true">{mark}</b>
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}
