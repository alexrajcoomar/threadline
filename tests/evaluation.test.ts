import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { isRight, type UnseenCase } from '../eval/cases'
import type { Finding } from '../src/types'

const read = async (path: string) => JSON.parse(await readFile(path, 'utf8'))
const unseen = (await read('eval/unseen.json')) as {
  sealedSha256: string
  right: { first: string[] }
  cases: UnseenCase[]
}

test('the 30 emails are word for word the sealed file', async () => {
  const bytes = await readFile('eval/sealed/cases.json')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), unseen.sealedSha256)
  const sealed = JSON.parse(bytes.toString('utf8')).cases as (UnseenCase & { recipient: string })[]
  assert.equal(sealed.length, 30)
  for (const [i, c] of unseen.cases.entries()) {
    assert.deepEqual(
      [c.id, c.verdict, c.name],
      [sealed[i].id, sealed[i].verdict, sealed[i].recipient],
    )
    assert.deepEqual(c.draft, sealed[i].draft)
  }
})
test('the first unseen score follows from the findings recorded that day', async () => {
  const { results } = (await read('eval/sealed/first-score.json')) as {
    results: { id: string; findings: Finding[] }[]
  }
  const right = unseen.cases.filter((c) => isRight(c, results.find((r) => r.id === c.id)!.findings))
  assert.deepEqual(
    right.map((c) => c.id),
    unseen.right.first,
  )
})
