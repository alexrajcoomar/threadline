import { sourceFields } from './sourceFields'
import type ExcelJS from 'exceljs'
import type { Book, Finding } from './types'
import type { Approval } from './review'
import { asText, EXCEPTION } from './review'

const labels: Record<string, string> = {
  id: 'Item ID',
  project: 'Project',
  title: 'Item',
  type: 'Type',
  name: 'Owed by',
  org: 'Organisation',
  party: 'Party type',
  email: 'Email',
  sender: 'Requested by',
  requested: 'Date requested',
  due: 'Date due',
  status: 'Status',
  received: 'Date received',
  reminders: 'Reminders sent',
  last: 'Last reminder',
  priority: 'Priority',
  blocking: 'Blocking',
  notes: 'Notes',
}
export function approvalRows(book: Book, a: Approval) {
  const rows: { field: string; value: string }[] = []
  const add = (field: string, value: string) => rows.push({ field, value })
  add('Decision', a.withdrawn ? 'Withdrawn' : 'Approved')
  add('Person', a.group.name)
  add('Items', a.group.items.map((i) => i.id + ' · ' + i.project + ' · ' + i.title).join('\n'))
  add('Approved by', a.by || 'Not recorded')
  add('Approval time (UTC)', a.approvedAt || 'Not recorded')
  add('Register date', a.date || 'Not recorded')
  add('Draft source', a.mode)
  add(
    'To',
    [a.group.name, a.group.email].filter(Boolean).join(' <') +
      (a.group.email && a.group.name ? '>' : ''),
  )
  add('Cc', [a.group.ccName, a.group.cc].filter(Boolean).join(' · ') || 'None')
  add('Sender', a.group.sender || 'Not recorded')
  add('Subject', a.draft.subject)
  add('Letter', asText(a.group, a.draft))
  const findings = a.findings
  const rules = findings?.filter((f) => f.source === 'rule')
  const audits = findings?.filter((f) => f.source === 'ai')
  add(
    'Rule check',
    rules
      ? rules.length
        ? `${rules.length} finding(s) recorded`
        : 'Passed'
      : 'Outcome not recorded',
  )
  add(
    'AI audit',
    a.audit === 'done'
      ? audits
        ? audits.length
          ? audits.length + ' finding(s) recorded'
          : 'Passed'
        : 'Completed'
      : a.audit === 'failed'
        ? 'Failed'
        : a.audit === 'skipped'
          ? 'Skipped'
          : 'Not recorded or not run',
  )
  const who = a.by || 'the manager'
  for (const decision of a.decisions ?? [])
    if (decision.startsWith(EXCEPTION + ': '))
      add('Register gap', `Accepted by ${who}: ${decision.slice(EXCEPTION.length + 2)}`)
    else add('Manager decision', decision)
  add(
    'Checked against the register by hand',
    a.acknowledged ? `Yes, by ${who}, as well as the two checks above` : 'No',
  )
  for (const f of [
    ...(findings ?? []).filter((f) => !f.kept),
    ...a.kept.map((f) => ({ ...f, kept: true })),
  ])
    add(
      f.kept ? 'Finding kept by reviewer' : 'Finding',
      `${f.source || 'Source not recorded'}: ${f.reason}${f.words ? ` | Text: ${f.words}` : ''}`,
    )
  for (const sentence of a.draft.sentences) {
    const refs: string[] = []
    for (const id of sentence.ids) {
      const item = a.group.items.find((i) => i.id === id)
      if (!item) {
        refs.push(`${id}: item not in approval`)
        continue
      }
      for (const field of new Set(sentence.fields.flatMap(sourceFields))) {
        const header = labels[field] || field
        const column = book.columns?.[header]
        refs.push(
          column
            ? `Register!${column}${item.row} (${header})`
            : `${id}: ${header} (cell unavailable)`,
        )
      }
    }
    for (const derived of sentence.fields.filter((f) => ['stage', 'late', 'since'].includes(f)))
      refs.push(
        derived === 'stage'
          ? 'Stage from Settings date, interval and threshold with Register inputs'
          : derived + ' from Settings date and Register inputs',
      )
    add('Sentence evidence', `${sentence.text}\n${refs.join(', ') || 'No cells recorded'}`)
  }
  for (const item of a.group.items)
    add('Item and rule', `${item.id}: ${item.title} | ${item.stage} | ${item.rule}`)
  return rows
}
export function addApprovalSheet(wb: ExcelJS.Workbook, book: Book, approvals: Approval[]) {
  let name = 'Approval log',
    n = 2
  while (wb.worksheets.some((s) => s.name.toLowerCase() === name.toLowerCase()))
    name = 'Approval log ' + n++
  const ws = wb.addWorksheet(name)
  ws.columns = [{ width: 25 }, { width: 29 }, { width: 99 }]
  ws.views = [{ state: 'frozen', ySplit: 2 }]
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  function row(cells: string[], bg: string, fg: string, bold = false) {
    const r = ws.addRow(cells)
    r.height = Math.min(
      400,
      10 +
        16 *
          Math.max(
            ...cells.map((s, i) =>
              s
                .split('\n')
                .reduce(
                  (total, line) => total + Math.max(1, Math.ceil(line.length / [20, 24, 82][i])),
                  0,
                ),
            ),
          ),
    )
    r.eachCell((c) => {
      c.alignment = { vertical: 'middle', wrapText: true, indent: 1 }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + bg } }
      c.font = { name: 'Calibri', size: 11, bold, color: { argb: 'FF' + fg } }
    })
  }
  row(
    ['APPROVAL LOG', book.settings.today, 'Session decisions · No messages sent'],
    '232721',
    'FFFFFF',
    true,
  )
  row(['Person', 'Field', 'Value'], 'E8E6DC', '252820', true)
  if (!approvals.length) row(['', '', 'No decisions in this session.'], 'FAF9F5', '343831')
  for (const a of approvals)
    approvalRows(book, a).forEach(({ field, value }, i) =>
      row(
        [a.group.name, field, value],
        !i ? 'FCE7DB' : i % 2 ? 'FFFFFF' : 'F6F5F1',
        !i ? '9D3113' : '232721',
        i === 0,
      ),
    )
}
