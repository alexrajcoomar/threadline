import type { Book, Chase, Item, Report, Stage } from './types'
export { identity } from './engine.ts'

/** Update exactly one item without mutating the original book. */
export function updateItem(book: Book, id: string, patch: Partial<Item>): Book {
  const matches = book.items.filter((item) => item.id === id)
  if (matches.length !== 1)
    throw new Error(`Expected one item with ID ${id}; found ${matches.length}`)
  return {
    ...book,
    items: book.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  }
}

export function receive(book: Book, id: string): Book {
  return updateItem(book, id, { status: 'Received', received: book.settings.today })
}

// Sort object keys, so a comparison does not depend on the order things were built in.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, val]) => [key, canonical(val)]),
    )
  return value
}

// Who a follow-up goes to, who it is from, and which items it covers at which stage.
function composition(group: Chase): string {
  return JSON.stringify(
    canonical({
      key: group.key,
      name: group.name,
      org: group.org,
      email: group.email,
      cc: group.cc,
      ccName: group.ccName,
      sender: group.sender,
      senders: [...group.senders].sort(),
      stage: group.stage,
      items: group.items
        .map((item) => ({ key: item.key, stage: item.stage }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    }),
  )
}
export function compare(
  before: Report,
  after: Report,
): {
  moved: { id: string; from: Stage; to: Stage }[]
  added: Chase[]
  removed: Chase[]
  changed: Chase[]
} {
  const oldRows = new Map(before.rows.map((row) => [row.key, row]))
  const moved = after.rows.flatMap((row) => {
    const previous = oldRows.get(row.key)
    return previous && previous.stage !== row.stage
      ? [{ id: row.id, from: previous.stage, to: row.stage }]
      : []
  })
  const oldGroups = new Map(before.groups.map((group) => [group.key, group]))
  const newGroups = new Map(after.groups.map((group) => [group.key, group]))
  const added = after.groups.filter((group) => !oldGroups.has(group.key))
  const removed = before.groups.filter((group) => !newGroups.has(group.key))
  const changed = after.groups.filter((group) => {
    const old = oldGroups.get(group.key)
    return old && composition(old) !== composition(group)
  })
  return { moved, added, removed, changed }
}
