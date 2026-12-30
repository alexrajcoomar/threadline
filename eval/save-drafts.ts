/**
 * npm run save-drafts
 *
 * Drafts all 14 follow-ups once with the AI tool on this computer and keeps the result in
 * data/saved-drafts.json: the examples the app can open when no AI is available, and the drafts
 * the Evaluation screen counts. Nothing is retried or left out. Calls run one at a time.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { detectProvider } from '../server/ai'
import { standIn } from '../server/providers'
import { prepare } from '../server/service'
import { analyze } from '../src/engine'
import { evidence } from '../src/aiInput'
import type { SavedRun } from '../src/saved'
import { readBook } from '../src/workbook'

if (standIn()) {
  console.error('A test stand-in is set. Only real drafts are saved.')
  process.exit(2)
}
const status = await detectProvider()
if (!status.configured) {
  console.error(`No AI tool is ready. ${status.detail}`)
  process.exit(1)
}
const book = await readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)
const { groups } = analyze(book)
const out: SavedRun = {
  ranAt: new Date().toISOString(),
  label: status.label,
  model: status.model,
  drafts: [],
}
console.log(`Using ${status.label}. ${groups.length} follow-ups, one at a time.\n`)
for (const group of groups) {
  const row: SavedRun['drafts'][number] = {
    name: group.name,
    stage: group.stage,
    kind: group.email ? 'Email' : 'Call note',
    items: group.items.length,
    seconds: 0,
    evidence: evidence(group),
  }
  const started = performance.now()
  try {
    row.result = await prepare(group, { logFailures: false })
    out.model = row.result.calls[0]?.model ?? out.model
  } catch (e) {
    row.error = e instanceof Error ? e.message : 'The call failed.'
  }
  row.seconds = Math.round((performance.now() - started) / 100) / 10
  out.drafts.push(row)
  await writeFile('data/saved-drafts.json', JSON.stringify(out, null, 1) + '\n')
  const last = row.result?.attempts.at(-1)
  const outcome = row.error
    ? row.error
    : last!.findings.length
      ? `held, ${last!.findings.map((f) => f.reason).join(' ')}`
      : row.result!.audit === 'done'
        ? `passed both checks${row.result!.attempts.length > 1 ? ' after one correction' : ''}`
        : 'the audit did not finish'
  console.log(`${group.name}: ${outcome}, ${row.seconds} s`)
}
console.log('\nSaved to data/saved-drafts.json')
