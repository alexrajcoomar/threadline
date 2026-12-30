import type { Result } from './types'

// Name alone determines architectural details. Workbook order never affects the roof.
export function seedFor(name: string) {
  let hash = 2166136261
  for (const c of name.normalize('NFC')) hash = Math.imul(hash ^ c.codePointAt(0)!, 16777619)
  return hash >>> 0
}
type Row = Pick<Result, 'key' | 'overdue' | 'project'>
export function elevation(rows: Row[]) {
  const name = rows[0].project,
    seed = seedFor(name)
  const late = rows.filter((r) => r.overdue),
    rest = rows.filter((r) => !r.overdue)
  // A low base carries other records. Spread larger queues across wider floors.
  const floors: Row[][] = []
  function stack(list: Row[], count: number) {
    let index = 0
    for (let i = count; i > 0; i--) {
      const n = Math.ceil((list.length - index) / i)
      floors.push(list.slice(index, index + n))
      index += n
    }
  }
  stack(rest, Math.ceil(rest.length / 5))
  const n = late.length
  stack(
    late,
    n <= 12 ? Math.ceil(n / 2) : n <= 21 ? 7 : n <= 32 ? 8 : Math.max(9, Math.ceil(n / 8)),
  )
  const width = floors.reduce(
    (m, f) => Math.max(m, f.length * (f[0].overdue ? 28 : 19) + 8),
    55 + Math.min(56, n * 4 + rows.length),
  )
  const pitch = 28,
    base = 16,
    height = base + pitch * floors.length
  const step = 4 + ((seed >>> 8) % 6)
  const levels = floors.map((floor, i) => {
    const inset = i > 0 && i >= floors.length - 2 && width - floor.length * 24 > step + 8 ? step : 0
    const x = 6 + (seed % 2 ? inset : 0),
      w = width - inset
    const cell = Math.min((w - 6) / floor.length, 36)
    const y = height - base - (i + 1) * pitch
    return {
      x,
      w,
      y,
      slots: floor.map((r, k) => ({
        key: r.key,
        x: x + w / 2 + (k - (floor.length - 1) / 2) * cell,
        y: y + 14,
        size: Math.min(28, cell - 4),
      })),
    }
  })
  return { name, seed, levels, width, widthAll: width + 39, height, pitch, base }
}
export function city(rows: Row[]) {
  const projects = new Map<string, Row[]>()
  for (const row of rows) {
    if (!projects.has(row.project)) projects.set(row.project, [])
    projects.get(row.project)!.push(row)
  }
  return new Map(Array.from(projects, ([name, items]) => [name, elevation(items)]))
}
