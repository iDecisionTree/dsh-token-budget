import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { conditions, evaluate, versions } from './score.mjs'
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))
const prior = json('../v3/results/evidence.json')
const d = json('./results/evidence.json'),
  stats = evaluate(d, prior)
test('all receipts billed once at half rate and within this separate 10 yuan limit', () => {
  assert.deepEqual(stats, json('./results/summary.json'))
  const b = stats.costs
  assert.equal(b.known.calls, b.frozen.calls + b.fresh.calls + b.regression.calls + b.repository.calls)
  const total = (0.02 * b.known.hit + b.known.miss + b.known.write + 4 * b.known.output) / 1e6
  assert.ok(Math.abs(total - b.known.cny) <= 0.00000051)
  assert.ok(b.withReserve <= 10)
})
test('balanced first-action replay, off-sample refresh requests still select the exact files', () => {
  const turns = d.actions.filter((a) => a.experiment === 'frozen')
  assert.equal(turns.length, 64)
  for (const key of new Set(turns.map((t) => t.key))) {
    const group = turns.filter((t) => t.key === key)
    assert.equal(group.length, 16)
    for (const arm of conditions) {
      assert.deepEqual(
        group
          .map((a, i) => (a.arm === arm ? i % 4 : -1))
          .filter((n) => n >= 0)
          .sort(),
        [0, 1, 2, 3],
      )
    }
  }
  assert.equal(stats.single.fresh.both.refresh, 8)
  assert.equal(stats.single.frozen.both.direct, 16)
})
test('identical task inputs and settings for versions, new execution metadata only for actual results', () => {
  for (const growth of [256, 320, 384]) {
    for (const v of versions) {
      const o = stats.sessions['A-' + v + '-' + growth]
      assert.equal(o.files, 35)
      assert.equal(o.v, 35)
      assert.equal(o.calc, 14)
      assert.equal(o.picks, 14)
      assert.equal(o.audit, 4)
    }
  }
  const rows = d.stages.filter((r) => r.key === 'A' && r.arm.startsWith('v013'))
  const stamps = rows.flatMap((r) => r.rotations.flatMap((w) => w.statusLines))
  assert.ok(stamps.some((s) => s.startsWith('read ok full ')))
  assert.ok(stamps.some((s) => s.startsWith('read ok history_only ')))
  assert.ok(
    d.stages
      .filter((r) => r.arm.startsWith('v012'))
      .every((r) => r.rotations.every((w) => w.statusLines.length === 0)),
  )
  for (const r of rows)
    for (const w of r.rotations) {
      assert.ok(w.statusLines.length <= 16)
      assert.equal(
        w.statusLines.length,
        new Set(w.statusLines.map((line) => line.split(' ').at(-1))).size,
      )
    }
})
test('one request from the user, all 70 source volumes and all answers on both builds', () => {
  for (const v of versions) {
    const r = stats.repo[v + '-384']
    assert.equal(r.correct, 12)
    assert.equal(r.files, 70)
    assert.equal(r.reads, 70)
    assert.equal(r.recap, 12)
    assert.ok(r.countCorrect)
  }
})
test('all captured execution IDs and coverage agree with the local event checks', () => {
  const stamps = [
    ...d.stages.filter((r) => r.arm.startsWith('v013')).flatMap((r) => r.rotations),
    ...d.code.filter((r) => r.arm.startsWith('v013')).flatMap((r) => r.summary),
  ]
  assert.equal(d.checks.length, stamps.length)
  const lines = stamps.flatMap((s) => s.statusLines)
  for (const label of ['full', 'preview', 'history_only']) {
    assert.equal(
      d.checks.reduce((sum, r) => sum + r[label], 0),
      lines.filter((line) => line.split(' ')[2] === label).length,
    )
  }
  assert.equal(
    d.checks.reduce((sum, r) => sum + r.records, 0),
    lines.length,
  )
  assert.equal(lines.length, 53)
})
test('latest build matches recorded experiments', { skip: !process.env.CHECK_TESTED_BUILD }, () => {
  const bytes = readFileSync(new URL('../../lib/agent.js', import.meta.url))
  const hash = createHash('sha256').update(bytes).digest('hex')
  for (const r of [...d.setup, ...d.code].filter((r) => r.arm.startsWith('v013')))
    assert.equal(hash, r.code)
})
