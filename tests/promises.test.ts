import { test } from 'node:test'
import { deepStrictEqual } from 'node:assert'
import { promiseTicks } from '../src/promiseTicks'
test('requires a complete year and a valid date', () => {
  deepStrictEqual(
    promiseTicks({ notes: 'Promised for Dec 11, then Dec 18', promise: undefined }),
    [],
  )
  deepStrictEqual(
    promiseTicks({
      notes: 'Promised for Dec 11, 2026; promised 2026-02-30',
      promise: '2027-01-08',
    }),
    [
      { date: '2026-12-11', source: 'Notes' },
      { date: '2027-01-08', source: 'Accepted reply' },
    ],
  )
})
test('does not treat unrelated dates as promises', () => {
  deepStrictEqual(promiseTicks({ notes: 'Meeting 2026-12-11', promise: undefined }), [])
})
import { undatedPromises } from '../src/promiseTicks'
test('keeps promise sequence without assuming a year', () => {
  deepStrictEqual(undatedPromises('Promised for Dec 11, then Dec 18'), ['Dec 11', 'Dec 18'])
  deepStrictEqual(undatedPromises('Promised for Dec 11, 2026'), [])
})
