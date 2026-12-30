import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import type { ReactElement } from 'react'
import { Guard } from '../src/Guard'
import { ended, nothingKept, onlyApproved, type Kept } from '../src/kept'
import { LIGHTS_FROM, lightStep, linesFor, openingMs } from '../src/motion'
import type { Approval, Review } from '../src/review'

test('lines are only drawn for the person they were measured for', () => {
  const drawn = { for: 'avery\nOI-001\nOI-002', lines: ['M0 0', 'M1 1'] }
  assert.deepEqual(linesFor(drawn, 'avery\nOI-001\nOI-002'), drawn.lines)
  // The pointer has just left, or has just moved on. This once blanked the page in a real browser.
  assert.deepEqual(linesFor(drawn, ''), [])
  assert.deepEqual(linesFor(drawn, 'omar\nOI-005'), [])
  assert.deepEqual(linesFor({ for: '', lines: [] }, ''), [])
})
test('the overview never assumes that something it points at is still there', async () => {
  for (const file of ['Overview.tsx', 'Skyline.tsx', 'Timeline.tsx', 'Evidence.tsx', 'motion.ts']) {
    const text = await readFile('src/' + file, 'utf8')
    assert.deepEqual(text.match(/[\w)\]]!(?=[.[),;:\s}])(?!=)/g) ?? [], [], file)
  }
})
test('the opening is short, however many items are late', () => {
  assert.ok(openingMs(24) < 2000)
  assert.ok(openingMs(300) < 2000)
  assert.ok(LIGHTS_FROM + lightStep(24) * 24 < openingMs(24))
})
test('after a fault, letters come back, and after a second one the approvals do', () => {
  const approved = { approved: true } as Review
  const kept: Kept = {
    reviews: { a: approved, b: {} as Review },
    history: [{ by: 'Dana Kessler' } as Approval],
    edits: { b: { subject: 'x', sentences: [] } },
    wishes: { b: [{ request: 'Shorter', state: 'running', before: approved }] },
  }
  assert.deepEqual(onlyApproved(kept), {
    ...nothingKept(),
    reviews: { a: approved },
    history: kept.history,
  })
  assert.equal(ended(kept.wishes).b[0].state, 'cancelled')
})
test('a part that breaks says so and offers a way back, and a drawing just goes', () => {
  const guard = (props: object, fault?: string) => {
    const g = new Guard({ children: 'letters', ...props })
    g.state = { fault, times: 0 }
    return g.render()
  }
  assert.equal(guard({}), 'letters')
  assert.equal(guard({ quiet: true }, 'TypeError'), null)
  assert.equal(guard({ hidden: true }, 'TypeError'), null)
  const shown = JSON.stringify(
    guard({ way: { label: 'Go to Drafts', go() {} } }, 'TypeError') as ReactElement,
  )
  assert.match(shown, /stopped working.*approvals are still here.*Open it again.*Go to Drafts/)
  assert.deepEqual(Guard.getDerivedStateFromError(new Error('no key')), { fault: 'no key' })
})
