import { test } from 'node:test'
import assert from 'node:assert/strict'
import { city, seedFor, elevation } from '../src/city'
import { sampleBook } from './helpers'
import { analyze } from '../src/engine'
test('the register maps to a unique window per row and an unmistakably taller Alder', async () => {
  const rows = analyze(await sampleBook()).rows
  const plans = city(rows)
  const slots = [...plans.values()].flatMap((p) =>
    p.levels.flatMap((l) => l.slots.map((s) => s.key)),
  )
  assert.deepEqual(slots.sort(), rows.map((r) => r.key).sort())
  const a = plans.get('Project Alder')!,
    e = plans.get('Project Elm')!
  assert.ok(a.height > e.height * 2)
  assert.ok(a.width > e.width)
  assert.equal(new Set([...plans.values()].map((p) => p.seed)).size, 5)
  assert.deepEqual(city(rows), plans)
})
test('TEST FIXTURE geometry keeps distinct nonoverlapping windows for dense and sparse inputs', () => {
  for (let n = 1; n <= 150; n++) {
    for (const late of [0, Math.floor(n / 3), n]) {
      const plan = elevation(
        Array.from({ length: n }, (_, i) => ({
          project: 'TEST FIXTURE',
          key: String(i),
          overdue: i < late,
        })),
      )
      const items = plan.levels.flatMap((l) => l.slots)
      assert.equal(new Set(items.map((i) => i.key)).size, n)
      for (const l of plan.levels) {
        let edge = l.x
        for (const s of l.slots) {
          assert.ok(s.size >= 15)
          assert.ok(s.x - s.size / 2 - 2 >= edge - 0.001)
          edge = s.x + s.size / 2 + 2
          assert.ok(edge <= l.x + l.w)
        }
      }
    }
  }
})
test('TEST FIXTURE roof details depend on Unicode names, independent of project order', () => {
  const rows = ['Érable', 'Île', 'São José'].map((project) => ({
    key: project,
    project,
    overdue: true,
  }))
  const plans = city(rows),
    reverse = city(rows.slice().reverse())
  for (const row of rows) assert.deepEqual(plans.get(row.project), reverse.get(row.project))
  assert.equal(seedFor('Érable'), seedFor('Érable'.normalize('NFD')))
  assert.notEqual(seedFor('Érable'), seedFor('Île'))
  assert.equal(city([]).size, 0)
})
