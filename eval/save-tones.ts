/**
 * npm run save-tones
 * npm run save-tones -- "Sofia Marchetti" "Daniel Cho"
 *
 * Writes each first and second reminder again in the other tone, with the AI tool on this computer
 * and the same two checks, and keeps the result in data/saved-tones.json. That is what
 * "Friendly beside firm" can show when no AI is available. Only a letter that passed both checks is
 * ever offered. Nothing is retried. Calls run one at a time.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { detectProvider } from '../server/ai'
import { standIn } from '../server/providers'
import { prepare } from '../server/service'
import { analyze } from '../src/engine'
import { evidence } from '../src/aiInput'
import type { SavedRun } from '../src/saved'
import type { Tone } from '../src/types'
import { readBook } from '../src/workbook'

const FILE = 'data/saved-tones.json'
if (standIn()) {
  console.error('A test stand-in is set. Only real drafts are saved.')
  process.exit(2)
}
const status = await detectProvider()
if (!status.configured) {
  console.error(`No AI tool is ready. ${status.detail}`)
  process.exit(1)
}
const names = process.argv.slice(2)
const book = await readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)
const groups = analyze(book).groups.filter(
  (g) =>
    g.email &&
    ['Reminder 1', 'Reminder 2'].includes(g.stage) &&
    (!names.length || names.includes(g.name)),
)
if (!groups.length) {
  console.error('Nobody by that name is due a first or second reminder by email.')
  process.exit(1)
}
const before = JSON.parse(await readFile(FILE, 'utf8')) as SavedRun
const out: SavedRun = {
  ranAt: new Date().toISOString(),
  label: status.label,
  model: status.model,
  // Asked for a few names only? Then the others keep the letters they have.
  drafts: names.length ? before.drafts.filter((d) => !names.includes(d.name)) : [],
}
console.log(`Using ${status.label}. ${groups.length} letters, one at a time.\n`)
let kept = 0
for (const own of groups) {
  const tone: Tone = own.stage === 'Reminder 1' ? 'firm' : 'friendly'
  const group = { ...own, tone }
  const row: SavedRun['drafts'][number] = {
    name: group.name,
    stage: group.stage,
    kind: 'Email',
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
  await writeFile(FILE, JSON.stringify(out, null, 1) + '\n')
  const last = row.result?.attempts.at(-1)
  const passed = row.result?.audit === 'done' && !last?.findings.length
  if (passed) kept++
  const outcome = row.error
    ? row.error
    : last!.findings.length
      ? `held, ${last!.findings.map((f) => f.reason).join(' ')}`
      : passed
        ? 'passed both checks'
        : 'the audit did not finish'
  console.log(`${group.name}, ${tone}: ${outcome}, ${row.seconds} s`)
}
console.log(`\n${kept} of ${groups.length} can be shown. Saved to ${FILE}`)
