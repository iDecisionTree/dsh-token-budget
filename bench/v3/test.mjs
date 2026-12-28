import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { score, arms } from './score.mjs'
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))
const raw = json('./results/evidence.json')
const prior = json('../v2/results/evidence.json')
const stats = score(raw, prior)
test('all reported totals, transport attempts and isolated budget reconcile', () => {
  assert.deepEqual(stats, json('./results/summary.json'))
  const c = stats.costs
  assert.equal(c.known.calls, c.frozen.calls + c.repository.calls + c.regression.calls)
  assert.ok(c.ceilingWithReserve < 20)
  assert.equal(raw.incomplete.length, raw.requests.filter((r) => r.retried).length)
})
test('four balanced orders and controlled cases use the original six-result cut', () => {
  const orig = prior.requests.find(
    (r) => r.experiment === 'repository' && r.arm === 'candidate' && r.n === 26,
  )
  assert.equal(stats.ablation.preview.peak, orig.input)
  for (const arm of Object.keys(stats.ablation)) {
    assert.deepEqual(
      raw.choices
        .map((r, i) => (r.arm === arm ? i % 4 : -1))
        .filter((i) => i >= 0)
        .sort(),
      [0, 1, 2, 3],
    )
  }
  assert.deepEqual(
    raw.boundary.map((b) => b.complete),
    [6, 4, 2],
  )
  assert.ok(
    raw.boundary.every(
      (b) => b.records.length === 6 && new Set(b.records.map((r) => r.id)).size === 6 && b.question,
    ),
  )
})
test('same repository, same task, no extra round or duplicate read at a forced handoff', () => {
  const volumes = prior.manifest.stages.flatMap((t) => t.files).sort()
  for (const arm of arms) {
    const r = raw.code.find((r) => r.arm === arm)
    assert.deepEqual(r.complete.slice().sort(), volumes)
    assert.equal(r.turns, 1)
    assert.equal(r.ended, 'completed')
    assert.equal(stats.repository[arm].reads, 70)
    assert.equal(stats.repository[arm].correct, 12)
    assert.equal(stats.repository[arm].recap, 12)
  }
  const swaps = arms.flatMap((a) => stats.repository[a].windows).filter((s) => s.kind === 'fallback')
  assert.equal(swaps.length, 3)
  assert.ok(swaps.every((s) => s.directlyCorrect && s.brief && s.full >= 6 && s.preview === 0))
})
test('active request and first-attempt coverage survive all default-budget regressions', () => {
  const d = stats.defaultRuns
  assert.equal(d.files, 105)
  assert.equal(d.completeBatches, 21)
  assert.equal(d.v, 105)
  assert.equal(d.calc, 42)
  assert.equal(d.tools.read, 105)
  assert.ok(
    raw.stages
      .filter((s) => s.arm === 'g384' && s.stage === 'batch5')
      .every((s) => s.rotations[0]?.currentBlock),
  )
})
test('all new presets use one tested build', { skip: !process.env.CHECK_TESTED_BUILD }, () => {
  const hash = createHash('sha256')
    .update(readFileSync(new URL('../../lib/agent.js', import.meta.url)))
    .digest('hex')
  for (const r of [...raw.setup, ...raw.code].filter((r) => r.arm.startsWith('g')))
    assert.equal(r.code, hash)
})
