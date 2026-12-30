import { test } from 'node:test'
import assert from 'node:assert/strict'
import { illustratedStreet } from '../src/SiteWalk'

test('street artwork is used only for the five illustrated site names', () => {
  assert.equal(
    illustratedStreet([
      'Project Alder',
      'Project Birch',
      'Project Cedar',
      'Project Dogwood',
      'Project Elm',
    ]),
    true,
  )
  assert.equal(illustratedStreet(['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm']), true)
  assert.equal(illustratedStreet(['Harbour', 'Birch', 'Cedar', 'Dogwood', 'Elm']), false)
  assert.equal(
    illustratedStreet(['Project Alder', 'Project Birch', 'Project Cedar', 'Project Dogwood']),
    false,
  )
})
