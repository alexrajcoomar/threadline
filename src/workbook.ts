import { rowFlags, location } from './validation.ts'
import { analyze } from './engine.ts'
import type { Approval } from './review'
import { addApprovalSheet } from './approvalSheet'
import ExcelJS from 'exceljs'
import { contactFields, registerFields } from './columns'
import type { Book, Contact, Item, Settings } from './types'

const dateFields = new Set(['requested', 'due', 'received', 'last'])
const promiseTag = /(?:\n)?\[Outstanding Items Chaser promise: (\d{4}-\d{2}-\d{2})\]$/
function unpackNotes(notes: string, where: string): { notes: string; promise?: string } {
  const match = promiseTag.exec(notes)
  if (!match) return { notes }
  return { notes: notes.slice(0, match.index), promise: date(match[1], where, false) }
}
function packNotes(notes: string, promise: string | undefined, where: string): string {
  if (!promise) return notes
  const validated = date(promise, where, false)
  return `${notes}${notes ? '\n' : ''}[Outstanding Items Chaser promise: ${validated}]`
}
function isUncachedFormula(cell: ExcelJS.Cell): boolean {
  const v = cell.value
  return !!v && typeof v === 'object' && !(v instanceof Date) && 'formula' in v && !('result' in v)
}
function value(cell: ExcelJS.Cell): unknown {
  const v = cell.value
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return v.result
    if ('text' in v) return v.text
    if ('richText' in v) return v.richText.map((x) => x.text).join('')
  }
  return v
}
function text(v: unknown): string {
  return v == null ? '' : String(v).trim()
}
function date(v: unknown, where: string, allowBlank = true): string {
  if (v == null || v === '') {
    if (allowBlank) return ''
    throw new Error(`${where}: date is required`)
  }
  let s: string
  if (v instanceof Date && !isNaN(v.getTime()))
    s = `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`
  else if (typeof v === 'number' && Number.isFinite(v)) {
    const d = new Date(Math.round((v - 25569) * 86400000))
    s = Number.isNaN(d.getTime()) ? text(v) : d.toISOString().slice(0, 10)
  } else s = text(v)
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
    if (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3])
      return s
  }
  throw new Error(`${where}: unreadable date “${text(v)}”; use an Excel date or YYYY-MM-DD`)
}
function sheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const ws = wb.getWorksheet(name)
  if (!ws) throw new Error(`Missing worksheet: ${name}`)
  return ws
}
function headers(ws: ExcelJS.Worksheet, fields: Record<string, string>): Record<string, number> {
  const known = new Set(Object.keys(fields).map((h) => h.toLowerCase()))
  const out: Record<string, number> = {}
  ws.getRow(1).eachCell((c, n) => {
    const raw = text(value(c))
    const lower = raw.toLowerCase()
    if (!lower) return
    if (known.has(lower) && out[lower] !== undefined) {
      throw new Error(
        `${ws.name}: duplicate column “${raw}” (columns ${ws.getColumn(out[lower]).letter} and ${ws.getColumn(n).letter})`,
      )
    }
    out[lower] = n
  })
  for (const h of Object.keys(fields))
    if (!out[h.toLowerCase()]) throw new Error(`${ws.name}: missing column “${h}”`)
  return out
}
export async function readBook(data: ArrayBuffer): Promise<Book> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(data as never)
  } catch {
    throw new Error(
      'Could not read the Excel workbook. Sheet, row and column unavailable. Reopen the original in Excel and save an .xlsx copy.',
    )
  }
  const errors: string[] = []
  // A missing sheet is never substituted into a returned workbook.
  function inspectSheet(name: string, fields: Record<string, string>) {
    const ws = wb.getWorksheet(name)
    const map: Record<string, number> = Object.create(null)
    if (!ws) {
      errors.push(
        name +
          ' · sheet missing · row and column unavailable. Add the ' +
          name +
          ' sheet with its headers in row 1.',
      )
      return { ws: new ExcelJS.Workbook().addWorksheet(name), map }
    }
    const keys = Object.keys(fields)
    ws.getRow(1).eachCell((cell, n) => {
      const raw = text(value(cell)),
        key = raw.toLowerCase()
      if (!keys.some((h) => h.toLowerCase() === key)) return
      if (map[key])
        errors.push(
          name +
            ': duplicate column “' +
            raw +
            '” (columns ' +
            ws.getColumn(map[key]).letter +
            ' and ' +
            ws.getColumn(n).letter +
            '). Row 1 · keep one header and combine its values.',
        )
      else map[key] = n
    })
    for (const h of keys.filter((h) => !map[h.toLowerCase()])) {
      // A renamed header usually still sits where the original was, so point at that cell.
      const cell = ws.getRow(1).getCell(keys.indexOf(h) + 1)
      const says = text(value(cell))
      const found = says && !map[says.toLowerCase()]
      errors.push(
        `${name}: missing column “${h}”. ` +
          (found
            ? `Cell ${cell.address} says “${says}”. If that is the same column, rename it to “${h}”.`
            : `Row 1 · restore the ${h} header in any column.`),
      )
    }
    return { ws, map }
  }
  const { ws: reg, map: rh } = inspectSheet('Register', registerFields)
  const { ws: contactsSheet, map: ch } = inspectSheet('Contacts', contactFields)
  const { ws: settingsSheet, map: sh } = inspectSheet('Settings', { Setting: '', Value: '' })
  const letters = (
    ws: ExcelJS.Worksheet,
    map: Record<string, number>,
    fields: Record<string, string>,
  ) =>
    Object.fromEntries(
      Object.keys(fields)
        .filter((h) => map[h.toLowerCase()])
        .map((h) => [h, ws.getColumn(map[h.toLowerCase()]).letter]),
    )
  const columns = letters(reg, rh, registerFields),
    contactColumns = letters(contactsSheet, ch, contactFields)
  const items: Item[] = []
  reg.eachRow((row, n) => {
    if (n === 1 || !row.hasValues) return
    const obj: Record<string, unknown> = { row: n }
    const cellIssues: NonNullable<Item['cellIssues']> = []
    for (const [h, k] of Object.entries(registerFields)) {
      if (!rh[h.toLowerCase()]) {
        obj[k] = ''
        continue
      }
      const cell = row.getCell(rh[h.toLowerCase()])
      const v = value(cell)
      if (dateFields.has(k)) {
        if (isUncachedFormula(cell)) {
          cellIssues.push({
            field: k,
            header: h,
            raw: 'formula without cached value',
            reason: `Register row ${n}, ${h}: formula has no cached date value; open and save in Excel or enter YYYY-MM-DD`,
          })
          obj[k] = ''
        } else {
          try {
            obj[k] = date(v, `Register row ${n}, ${h}`)
          } catch (e) {
            cellIssues.push({
              field: k,
              header: h,
              raw: text(v),
              reason: e instanceof Error ? e.message : `Register row ${n}, ${h}: unreadable date`,
            })
            obj[k] = ''
          }
        }
      } else if (k === 'reminders') {
        if (isUncachedFormula(cell)) {
          cellIssues.push({
            field: k,
            header: h,
            raw: 'formula without cached value',
            reason: `Register row ${n}, ${h}: formula has no cached result; expected a non-negative whole number`,
          })
          obj[k] = -1
        } else {
          const num = v == null || v === '' ? 0 : Number(v)
          if (!Number.isInteger(num) || num < 0) {
            cellIssues.push({
              field: k,
              header: h,
              raw: text(v),
              reason: `Register row ${n}, ${h}: unreadable value “${text(v)}”; expected a non-negative whole number`,
            })
            obj[k] = -1
          } else {
            obj[k] = num
          }
        }
      } else obj[k] = text(v)
    }
    if (cellIssues.length) obj.cellIssues = cellIssues
    try {
      Object.assign(obj, unpackNotes(obj.notes as string, `Register row ${n}, Notes promise`))
    } catch {
      errors.push(
        'Register · row ' +
          n +
          ' · ' +
          columns.Notes +
          ' / Notes. Correct the saved promise to YYYY-MM-DD.',
      )
    }
    items.push(obj as unknown as Item)
  })
  const seen = new Map<string, number>()
  if (rh['item id'])
    for (const item of items) {
      const id = item.id.toLowerCase(),
        first = seen.get(id)
      const at = 'Register · row ' + item.row + ' · ' + columns['Item ID'] + ' / Item ID. '
      if (!id) errors.push(at + 'Missing ID. Enter a unique item ID.')
      else if (first)
        errors.push(
          at +
            'Duplicate ID ' +
            item.id +
            ' also appears in row ' +
            first +
            '. Give each item its own ID.',
        )
      else seen.set(id, item.row)
    }
  const contacts: Contact[] = []
  contactsSheet.eachRow((row, n) => {
    if (n === 1 || !row.hasValues) return
    const obj: Record<string, unknown> = { row: n }
    for (const [h, k] of Object.entries(contactFields))
      obj[k] = ch[h.toLowerCase()] ? text(value(row.getCell(ch[h.toLowerCase()]))) : ''
    contacts.push(obj as unknown as Contact)
  })
  const vals = new Map<string, { raw: unknown; row: number }>()
  const expected = [
    'Today',
    'Days between reminders',
    'Reminders before escalation',
    'Heads-up window (days)',
  ]
  if (sh.setting && sh.value)
    settingsSheet.eachRow((row, n) => {
      if (n === 1) return
      const key = text(value(row.getCell(sh.setting))).toLowerCase()
      if (!expected.some((h) => h.toLowerCase() === key)) return
      if (vals.has(key))
        errors.push(
          'Settings · row ' +
            n +
            ' · ' +
            settingsSheet.getColumn(sh.setting).letter +
            ' / Setting. Duplicate ' +
            key +
            '. Keep one value from rows ' +
            vals.get(key)!.row +
            ' and ' +
            n +
            '.',
        )
      vals.set(key, { raw: value(row.getCell(sh.value)), row: n })
    })
  const setting = (name: string, min?: number) => {
    if (!sh.setting || !sh.value) return
    const cell = vals.get(name.toLowerCase())
    if (!cell) {
      errors.push(
        'Settings · missing row · ' +
          settingsSheet.getColumn(sh.setting).letter +
          ' / Setting. Add a row named ' +
          name +
          ' with its Value.',
      )
      return
    }
    const at =
      'Settings · row ' +
      cell.row +
      ' · ' +
      settingsSheet.getColumn(sh.value).letter +
      ' / Value · ' +
      name
    if (min === undefined) {
      try {
        return date(cell.raw, at, false)
      } catch {
        errors.push(at + '. Enter a valid Excel date or YYYY-MM-DD.')
        return
      }
    }
    const num = Number(cell.raw)
    if (cell.raw == null || cell.raw === '' || !Number.isInteger(num) || num < min) {
      errors.push(at + '. Enter a whole number of at least ' + min + '.')
      return
    }
    return num
  }
  const settings: Settings = {
    today: setting(expected[0]) as string,
    gap: setting(expected[1], 0) as number,
    threshold: setting(expected[2], 1) as number,
    window: setting(expected[3], 0) as number,
  }
  const book = { items, contacts, settings, columns, contactColumns }
  if (errors.length) {
    // Collect readable data problems even if IDs or workbook structure prevent import.
    if (
      Object.values(settings).every((v) => v !== undefined) &&
      Object.keys(rh).length === Object.keys(registerFields).length &&
      Object.keys(ch).length === Object.keys(contactFields).length
    ) {
      // A rejected file can still be checked by physical row even when IDs collide.
      // These row keys stay inside this diagnostic pass. No book is returned.
      const diagnostic =
        seen.size === items.length
          ? book
          : { ...book, items: items.map((i) => ({ ...i, id: String(i.row) })) }
      for (const f of analyze(diagnostic).issues)
        errors.push(f.place + ' · ' + f.title + '. ' + f.reason)
    } else
      for (const i of items) {
        for (const ci of i.cellIssues ?? [])
          errors.push(location(book, i, ci.header) + ' · ' + ci.reason)
        for (const f of rowFlags(book, i, '')) {
          if (f.kind === 'contact' && !(rh['owed by'] && ch.name)) continue
          if (['email', 'invalid-email'].includes(f.kind) && !rh.email) continue
          if (
            ['mismatch', 'ambiguous'].includes(f.kind) &&
            !(rh['owed by'] && rh.email && ch.name && ch.email)
          )
            continue
          errors.push(f.place + ' · ' + f.title + '. ' + f.reason)
        }
        if (i.status.toLowerCase() === 'open' && rh['date due']) {
          if (!i.due && !i.cellIssues?.some((ci) => ci.field === 'due'))
            errors.push(location(book, i, 'Date due') + ' · Missing due date. Enter an Excel date.')
          if (i.due && i.requested && i.due < i.requested)
            errors.push(
              location(book, i, 'Date due') + ' · Due before requested. Check both dates.',
            )
        }
      }
    throw new Error(errors.join('\n'))
  }
  return book
}

/** Update the supplied workbook in place, preserving unrelated sheets, columns, and cell styles. */
export async function writeBook(
  original: ArrayBuffer,
  book: Book,
  approvals?: Approval[],
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(original as never)
  } catch {
    throw new Error('Could not read the original Excel workbook. Select a valid .xlsx file.')
  }
  const reg = sheet(wb, 'Register')
  const contacts = sheet(wb, 'Contacts')
  const settings = sheet(wb, 'Settings')
  const rh = headers(reg, registerFields)
  const ch = headers(contacts, contactFields)
  const sh = headers(settings, { Setting: '', Value: '' })
  for (const item of book.items) {
    const row = reg.getRow(item.row)
    if (text(value(row.getCell(rh['item id']))) !== item.id)
      throw new Error(
        `Register row ${item.row}: item ID no longer matches the original workbook. Check column ${reg.getColumn(rh['item id']).letter} and reopen the original file.`,
      )
    for (const [header, key] of Object.entries(registerFields)) {
      const cell = row.getCell(rh[header.toLowerCase()])
      const desired =
        key === 'notes'
          ? packNotes(item.notes, item.promise, `Register row ${item.row}, promise`)
          : item[key]
      const unresolvedIssue = item.cellIssues?.some((ci) => ci.field === key)
      if (dateFields.has(key)) {
        if (unresolvedIssue && !desired) continue
        const iso = date(desired, `Register row ${item.row}, ${header}`)
        let existing = ''
        try {
          existing = date(value(cell), `Register row ${item.row}, ${header}`)
        } catch {
          existing = '__invalid__'
        }
        if (existing !== iso) {
          cell.value = iso ? new Date(`${iso}T00:00:00.000Z`) : null
          if (iso && (!cell.numFmt || cell.numFmt === 'General'))
            cell.style = { ...cell.style, numFmt: 'yyyy-mm-dd' }
        }
      } else if (key === 'reminders') {
        if (unresolvedIssue && desired === -1) continue
        if (!Number.isInteger(desired) || Number(desired) < 0)
          throw new Error(
            `Register row ${item.row}, ${header}: expected a non-negative whole number`,
          )
        if (Number(value(cell) ?? 0) !== desired) cell.value = desired as number
      } else if (text(value(cell)) !== desired) cell.value = (desired as string) || null
    }
  }
  for (const contact of book.contacts) {
    const row = contacts.getRow(contact.row)
    for (const [header, key] of Object.entries(contactFields)) {
      const cell = row.getCell(ch[header.toLowerCase()])
      if (text(value(cell)) !== contact[key]) cell.value = (contact[key] as string) || null
    }
  }
  const settingNames: Record<string, keyof Settings> = {
    today: 'today',
    'days between reminders': 'gap',
    'reminders before escalation': 'threshold',
    'heads-up window (days)': 'window',
  }
  const found = new Set<string>()
  settings.eachRow((row, n) => {
    if (n === 1) return
    const name = text(value(row.getCell(sh.setting))).toLowerCase()
    const key = settingNames[name]
    if (!key) return
    found.add(name)
    const cell = row.getCell(sh.value)
    const desired = book.settings[key]
    if (key === 'today') {
      const iso = date(desired, 'Settings: Today', false)
      if (date(value(cell), 'Settings: Today', false) !== iso)
        cell.value = new Date(`${iso}T00:00:00.000Z`)
    } else {
      const min = key === 'threshold' ? 1 : 0
      if (!Number.isInteger(desired) || Number(desired) < min)
        throw new Error(`Settings: “${name}” must be a whole number of at least ${min}`)
      if (Number(value(cell)) !== desired) cell.value = desired as number
    }
  })
  for (const name of Object.keys(settingNames))
    if (!found.has(name)) throw new Error(`Settings: missing setting “${name}”`)
  if (approvals) addApprovalSheet(wb, book, approvals)
  const buffer = await wb.xlsx.writeBuffer()
  // ExcelJS returns a Uint8Array in browsers and a Buffer in Node.
  return new Uint8Array(buffer as ArrayBuffer).slice().buffer
}
