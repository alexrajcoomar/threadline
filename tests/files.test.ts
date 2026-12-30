import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import test from 'node:test'

// On a Mac or on Windows, './Evidence' can open evidence.ts. Linux never shows the mistake.
test('no two source files differ only by a capital letter', async () => {
  for (const folder of ['src', 'server', 'eval', 'tests']) {
    const names = (await readdir(folder))
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => f.replace(/\.tsx?$/, '').toLowerCase())
    const twice = names.filter((n, i) => names.indexOf(n) !== i)
    assert.deepEqual(twice, [], `in ${folder}`)
  }
})
