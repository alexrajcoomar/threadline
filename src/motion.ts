import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'

/** Motion is an extra. Without it, or in a page that cannot say, everything is simply in place. */
export const calm = () =>
  !globalThis.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The opening: the buildings rise, and the late windows light one after another while they do. The
 * headline has its number from the first moment, so no part of the opening shows one that is not true.
 */
export const LIGHTS_FROM = 180
export const lightStep = (n: number) => Math.min(46, 1080 / Math.max(1, n))
export const openingMs = (n: number) => LIGHTS_FROM + lightStep(n) * n + 300

/** Lines that were measured for one thing and are only ever shown for that same thing. */
export type Drawn = { for: string; lines: string[] }
export const linesFor = (drawn: Drawn, wanted: string): string[] =>
  wanted && drawn.for === wanted ? drawn.lines : []

/**
 * Lines from one person's row to each of their windows, in the pixels of the box around both. They
 * are measured after the page is laid out. So on the render in which the person changes, what was
 * measured still belongs to the last one, and nothing is drawn.
 */
export function useStrings(box: RefObject<HTMLElement | null>, key?: string, ids: string[] = []) {
  const [drawn, draw] = useState<Drawn>({ for: '', lines: [] })
  const wanted = key ? [key, ...ids].join('\n') : ''
  useLayoutEffect(() => {
    const at = box.current
    const row = key && at?.querySelector(`[data-person="${CSS.escape(key)}"]`)
    const list = row ? row.parentElement?.getBoundingClientRect() : undefined
    if (!at || !row || !list) return draw({ for: '', lines: [] })
    const base = at.getBoundingClientRect()
    const from = row.getBoundingClientRect()
    // A row that is scrolled out of its list has no place for a line to start.
    const y = Math.max(list.top + 6, Math.min(list.bottom - 6, from.top + from.height / 2))
    const lines = ids.flatMap((id) => {
      const pane = at.querySelector(`[data-window="${CSS.escape(id)}"] .glass`)
      if (!pane) return []
      const to = pane.getBoundingClientRect()
      if (to.right > from.left - 8) return []
      const [x1, y1] = [from.left - base.left - 4, y - base.top]
      const [x2, y2] = [to.right - base.left + 1, to.top + to.height / 2 - base.top]
      const bend = Math.min(90, (x1 - x2) / 2)
      return `M${x1} ${y1}C${x1 - bend} ${y1} ${x2 + bend} ${y2} ${x2} ${y2}`
    })
    draw({ for: wanted, lines })
  }, [wanted])
  return linesFor(drawn, wanted)
}
