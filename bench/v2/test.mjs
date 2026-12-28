import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { analyze, treatments } from './score.mjs'
const json = (name) =>
  JSON.parse(readFileSync(new URL('./results/' + name + '.json', import.meta.url), 'utf8'))
const data = json('evidence')
const stats = analyze(data)
test('published tables reconcile with all receipts, including interrupted attempts', () => {
  assert.deepEqual(stats, json('summary'))
  assert.equal(data.requests.length, 224)
  assert.equal(data.incomplete.length, 4)
  assert.equal(data.requests.filter((r) => r.retried).length, 2)
  const q = stats.spending
  assert.equal(
    q.known.calls,
    q.factorial.calls + q.interrupted.calls + q.regression.calls + q.repository.calls,
  )
  assert.ok(q.withReserve <= 20)
})
test('four conditions rotate through all positions, with a fixed handoff within each case', () => {
  for (const k of 'ABC') {
    const rows = data.first.filter((r) => r.key === k)
    for (const a of treatments) {
      assert.deepEqual(
        rows
          .map((r, i) => (r.arm === a ? i % 4 : -1))
          .filter((i) => i >= 0)
          .sort(),
        [0, 1, 2, 3],
      )
    }
  }
  assert.deepEqual(
    treatments.map((t) => stats.factorial[t].correct),
    [0, 12, 11, 12],
  )
})
test('complete paired histories with no user retries of the fifth batch', () => {
  for (const k of 'ABC') {
    const c = stats.pairs[k + '-candidate']
    assert.equal(c.files, 35)
    assert.equal(c.completeBatches, 7)
    assert.equal(c.rotation.length, 1)
    const w = c.rotation[0]
    assert.ok(w.stage === 'batch5' && w.currentBlock && !w.currentQuote && w.openingReplaced)
    assert.deepEqual(c.firstAfter.tools, Array(5).fill('read'))
  }
})
test('single-turn comparison covers each public Rust volume and both types of handoff', () => {
  assert.equal(data.manifest.meta.length, 51)
  const expected = data.manifest.stages.flatMap((s) => s.files).sort()
  assert.equal(expected.length, 70)
  for (const run of data.code) {
    assert.deepEqual(run.complete.slice().sort(), expected)
    assert.equal(run.observed, 12)
    assert.equal(run.turns, 1)
    assert.equal(run.ended, 'completed')
  }
  const windows = data.code.find((r) => r.arm === 'candidate').summary
  assert.deepEqual(
    windows.map((r) => r.type),
    ['handoff', 'fallback'],
  )
  assert.ok(windows.every((r) => r.active))
  assert.equal(new Set(data.code.map((r) => r.promptHash)).size, 1)
  assert.equal(new Set([...data.code, ...data.setup].map((r) => r.code)).size, 1)
})
test(
  'built agent matches the exact bundle used in the evaluation',
  { skip: !process.env.CHECK_TESTED_BUILD },
  () => {
    const bytes = readFileSync(new URL('../../lib/agent.js', import.meta.url))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), data.code[0].code)
  },
)
