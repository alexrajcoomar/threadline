/**
 * npm run compare-models
 *
 * Which Grok model should write, and which should read? Each candidate drafts the same two
 * follow-ups, read by one fixed auditor. Then each candidate audits the same six emails, whose
 * right answers are known. Those six are practice emails, kept apart from the 30 unseen ones, so the
 * choice of model does not touch the final score. 38 calls, one at a time.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { audit, detectProvider, generate } from '../server/ai'
import { resetProviders, standIn, type CallMeta } from '../server/providers'
import { check } from '../src/checker'
import { analyze } from '../src/engine'
import type { Draft, Finding } from '../src/types'
import { readBook } from '../src/workbook'
import { isRight, type UnseenCase } from './cases'

type Model = { name: string; model: string; effort: string }
const PLAN: Model = { name: 'Plan default', model: '', effort: 'low' }
const MODELS: Model[] = [
  PLAN,
  { name: 'Plan default, no thinking', model: '', effort: 'none' },
  { name: 'grok-4.7', model: 'grok-4.7', effort: 'low' },
  { name: 'grok-4.6', model: 'grok-4.6', effort: 'low' },
  { name: 'grok-4.5', model: 'grok-4.5', effort: 'low' },
]
const AUDITORS = [PLAN, MODELS[3], MODELS[4]]
const PEOPLE = ['Daniel Cho', 'Avery Stone']

type Written = {
  by: string
  name: string
  call?: CallMeta
  draft?: Draft
  rules?: Finding[]
  ai?: Finding[]
  error?: string
}
type Read = {
  by: string
  id: string
  call?: CallMeta
  right?: boolean
  findings?: Finding[]
  error?: string
}
const out = {
  ranAt: new Date().toISOString(),
  written: [] as Written[],
  read: [] as Read[],
  chosen: { draft: PLAN, audit: PLAN },
}
const save = async () => {
  await mkdir('results', { recursive: true })
  await writeFile('results/models.json', JSON.stringify(out, null, 1) + '\n')
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'The call failed.')
const secs = (ms = 0) => (ms / 1000).toFixed(1) + ' s'
const use = (draft: Model, reader: Model) => {
  // A model this plan does not have must not put the next one to rest.
  resetProviders()
  process.env.THREADLINE_GROK_MODEL = draft.model
  process.env.THREADLINE_GROK_EFFORT = draft.effort
  process.env.THREADLINE_AUDIT_MODEL = reader.model
  process.env.THREADLINE_AUDIT_EFFORT = reader.effort
}

process.env.THREADLINE_AI_PROVIDER = 'grok'
if (standIn() && !process.argv.includes('--rehearse')) {
  console.error('A stand-in is set in place of a real AI tool, so there is nothing to compare.')
  process.exit(2)
}
const status = await detectProvider()
if (!status.configured) {
  console.error(`Grok is not ready. ${status.others.map((o) => `${o.label}: ${o.why}`).join('. ')}`)
  process.exit(1)
}
const book = await readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)
const { groups } = analyze(book)
const groupOf = (name: string) => groups.find((g) => g.name === name)!
const { cases } = JSON.parse(await readFile('eval/practice.json', 'utf8')) as {
  cases: UnseenCase[]
}

console.log('Writing: two follow-ups each, read by the plan default model')
for (const m of MODELS)
  for (const name of PEOPLE) {
    const group = groupOf(name)
    const row: Written = { by: m.name, name }
    use(m, PLAN)
    try {
      row.draft = await generate(group, undefined, undefined, { onCall: (c) => (row.call = c) })
      row.rules = check(group, row.draft)
      row.ai = await audit(group, row.draft)
    } catch (e) {
      row.error = message(e)
    }
    out.written.push(row)
    await save()
    const thought = row.call?.tokens ? `, ${row.call.tokens.thinking} thinking tokens` : ''
    console.log(
      `  ${m.name}, ${name}: ${row.error ?? `${secs(row.call?.ms)}${thought}, rules ${row.rules!.length}, audit ${row.ai!.length}`}${row.call?.note ? ` (${row.call.note})` : ''}`,
    )
    if (row.draft) {
      console.log(`      ${row.draft.subject}`)
      for (const s of row.draft.sentences) console.log(`      ${s.text}`)
      for (const f of [...(row.rules ?? []), ...(row.ai ?? [])]) console.log(`      ! ${f.reason}`)
    }
  }

console.log('Reading: six emails with known answers')
for (const m of AUDITORS)
  for (const c of cases) {
    const row: Read = { by: m.name, id: c.id }
    use(PLAN, m)
    try {
      row.findings = await audit(groupOf(c.name), c.draft, { onCall: (x) => (row.call = x) })
      row.right = isRight(c, row.findings)
    } catch (e) {
      row.error = message(e)
    }
    out.read.push(row)
    await save()
    console.log(
      `  ${m.name}, ${c.id} ${c.verdict}: ${row.error ?? `${row.right ? 'right' : 'WRONG'}, ${secs(row.call?.ms)}`}`,
    )
  }

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const byScore = (score: (m: Model) => number, ms: (m: Model) => number) => (a: Model, b: Model) =>
  score(b) - score(a) || ms(a) - ms(b)
// Fewest problems first, then the shortest time. A failed call counts as many problems.
const wrote = (m: Model) => out.written.filter((w) => w.by === m.name)
const read = (m: Model) => out.read.filter((r) => r.by === m.name)
out.chosen = {
  draft: [...MODELS].sort(
    byScore(
      (m) => -sum(wrote(m).map((w) => (w.error ? 100 : w.rules!.length + w.ai!.length))),
      (m) => sum(wrote(m).map((w) => w.call?.ms ?? 1e6)),
    ),
  )[0],
  audit: [...AUDITORS].sort(
    byScore(
      (m) => read(m).filter((r) => r.right).length,
      (m) => sum(read(m).map((r) => r.call?.ms ?? 1e6)),
    ),
  )[0],
}
await save()
console.log(`\nWrites best: ${out.chosen.draft.name}. Reads best: ${out.chosen.audit.name}.`)
console.log('Saved to results/models.json')
