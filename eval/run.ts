/**
 * npm run evaluate            the rule check and the AI audit on the 30 unseen emails, and 3 replies
 * npm run evaluate -- --rules only the rule check. No AI is called, and recorded AI answers stay.
 *
 * Calls run one at a time. The result replaces results/latest.json, which the Evaluation screen
 * reads. Nothing is retried to get a better answer, and failed calls are recorded as failed.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { audit, detectProvider } from '../server/ai'
import { standIn } from '../server/providers'
import { check } from '../src/checker'
import { analyze } from '../src/engine'
import type { Chase, Finding } from '../src/types'
import { readBook } from '../src/workbook'
import { isRight, type UnseenCase } from './cases'
import { replyChecks } from './replies'

export type { UnseenCase } from './cases'
export type Check = { name: string; passed: boolean | null; detail: string }
export type Reading = { findings: Finding[]; right: boolean; ms?: number }
export type Evaluation = {
  /** When the AI answers were recorded. The rules may have been run again since. */
  ranAt: string
  engine: { label: string; model: string } | null
  /** Why no AI result is here, in plain words. */
  reason: string
  unseen: { id: string; rules: Reading; ai: Reading | { error: string } | null }[]
  replies: Check[]
}

const { cases } = JSON.parse(await readFile('eval/unseen.json', 'utf8')) as { cases: UnseenCase[] }
const book = await readBook(Uint8Array.from(await readFile('data/sample-data.xlsx')).buffer)
const { groups } = analyze(book)
const groupOf = (name: string): Chase => {
  const found = groups.find((g) => g.name === name)
  if (!found) throw new Error(`${name} has no follow-up in the sample workbook`)
  return found
}

const rulesOnly = process.argv.includes('--rules')
const fake = standIn()
const status = rulesOnly || fake ? null : await detectProvider()
const live = !!status?.configured
const recorded = new Map<string, Evaluation['unseen'][number]['ai']>()
const out: Evaluation = {
  ranAt: new Date().toISOString(),
  engine: null,
  reason: live
    ? ''
    : fake
      ? 'A test stand-in was set in place of a real AI tool, so no AI result was recorded.'
      : rulesOnly
        ? 'This run was asked for the rule check only.'
        : 'No AI tool was ready on this computer.',
  unseen: [],
  replies: [],
}
if (rulesOnly) {
  const before = await readFile('results/latest.json', 'utf8').then(JSON.parse, () => null)
  if (before?.engine) {
    Object.assign(out, { ...before, unseen: [] })
    for (const row of before.unseen) recorded.set(row.id, row.ai)
  }
}
const save = async () => {
  await mkdir('results', { recursive: true })
  await writeFile('results/latest.json', JSON.stringify(out, null, 1) + '\n')
}

if (live) console.log(`Using ${status.label}. One call at a time.\n`)
for (const c of cases) {
  const group = groupOf(c.name)
  const found = check(group, c.draft).map((f) => ({ ...f, source: 'rule' as const }))
  const row: Evaluation['unseen'][number] = {
    id: c.id,
    rules: { findings: found, right: isRight(c, found) },
    ai: recorded.get(c.id) ?? null,
  }
  out.unseen.push(row)
  if (!live) continue
  let ms = 0
  try {
    const findings = await audit(group, c.draft, {
      onCall: (m) => {
        ms = m.ms
        out.engine = { label: m.label, model: m.model }
      },
    })
    row.ai = {
      findings: findings.map((f) => ({ ...f, source: 'ai' })),
      right: isRight(c, findings),
      ms,
    }
  } catch (e) {
    row.ai = { error: e instanceof Error ? e.message : 'The call failed.' }
  }
  await save()
  const outcome = 'error' in row.ai ? row.ai.error : row.ai.right ? 'right' : 'WRONG'
  console.log(`${c.id} ${c.verdict}: ${outcome}, ${(ms / 1000).toFixed(1)} s`)
}
if (live) out.replies = await replyChecks(book)
await save()

const score = (pick: (r: Evaluation['unseen'][number]) => boolean | undefined) => {
  const tally = (v: UnseenCase['verdict']) => {
    const read = cases
      .filter((c) => c.verdict === v)
      .map((c) => pick(out.unseen.find((r) => r.id === c.id)!))
    return `${read.filter((r) => r).length} of ${read.filter((r) => r !== undefined).length}`
  }
  return `mistakes caught ${tally('flawed')}, correct emails passed ${tally('truthful')}`
}
console.log(`\nRule check today: ${score((r) => r.rules.right)}`)
if (live || recorded.size)
  console.log(
    `AI audit:         ${score((r) => (r.ai && 'right' in r.ai ? r.ai.right : undefined))}`,
  )
for (const r of out.replies)
  console.log(`Reply  ${r.name}: ${r.passed ? 'right' : 'WRONG'}. ${r.detail}`)
if (out.reason) console.log(out.reason)
console.log('Saved to results/latest.json')
