import { useLayoutEffect, useRef, useState } from 'react'
import type { Cell } from './Register'

/** `dot` marks where a thread meets a cell head on. One that arrives from below needs none. */
type Line = { key: string; d: string; dot?: [number, number]; tone: Cell['tone'] }

/**
 * Hairlines from one sentence to the register cells it rests on. They are measured from the page,
 * so they land on the real cell whatever the text length, and they redraw when the layout moves.
 */
export function Threads({ from, to, watch }: { from: number | null; to: Cell[]; watch: unknown }) {
  const ref = useRef<SVGSVGElement>(null)
  const [lines, draw] = useState<Line[]>([])
  const signature = from + '|' + to.map((t) => t.cell + t.tone).join(',')
  useLayoutEffect(() => {
    const svg = ref.current
    const desk = svg?.parentElement
    if (!svg || !desk) return
    const measure = () => {
      const box = desk.getBoundingClientRect()
      const start = desk.querySelector(`[data-pill="${from}"]`)?.getBoundingClientRect()
      if (from === null || !start) return draw([])
      const rows = desk.querySelector('.rows')?.getBoundingClientRect()
      const x1 = start.right - box.left
      const y1 = start.top + start.height / 2 - box.top
      draw(
        to.flatMap(({ cell, tone }) => {
          const end = desk
            .querySelector(`[data-cell="${CSS.escape(cell)}"]`)
            ?.getBoundingClientRect()
          if (!end) return []
          // A cell in the first column is met head on. Any other is reached along the line under
          // its neighbours, so a thread never crosses a word or reads like a minus sign.
          const inner = !!rows && end.left - rows.left > 20
          const x2 = end.left - box.left + (inner ? 6 : -1)
          const y2 = inner ? end.bottom - box.top + 1.5 : end.top + end.height / 2 - box.top
          const edge = (rows?.left ?? end.left) - box.left - 10
          const bend = (edge - x1) * 0.55
          return [
            {
              key: cell,
              tone,
              dot: inner ? undefined : [x2, y2],
              d: `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + bend).toFixed(1)} ${y1.toFixed(1)} ${(edge - bend).toFixed(1)} ${y2.toFixed(1)} ${edge.toFixed(1)} ${y2.toFixed(1)}H${x2.toFixed(1)}`,
            },
          ]
        }),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(desk)
    window.addEventListener('scroll', measure, { passive: true })
    void document.fonts?.ready.then(measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', measure)
    }
  }, [signature, watch])
  return (
    <svg className="threads" ref={ref} aria-hidden="true">
      {lines.map((l) => (
        <g key={signature + l.key} data-tone={l.tone}>
          <path d={l.d} pathLength={1} />
          {l.dot && <circle cx={l.dot[0]} cy={l.dot[1]} r={l.tone === 'lit' ? 2.5 : 3.5} />}
        </g>
      ))}
    </svg>
  )
}
