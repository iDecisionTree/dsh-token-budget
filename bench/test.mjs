import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { scenario, grade, parse } from './tasks.mjs'
import { verify, paths, metrics, kind, outcome } from './metrics.mjs'
const data = JSON.parse(readFileSync(new URL('./results/evidence.json', import.meta.url), 'utf8'))
test('session checksums, exact answer keys, wire settings and usage reconcile', () => {
  verify(data)
  assert.equal(data.checks.length, 6)
  for (const r of data.requests) {
    assert.equal(r.cap, r.purpose === 'compaction' ? 65536 : r.stage.endsWith('-12k') ? 12288 : 4096)
    assert.equal(r.write, 0)
    assert.ok(r.input < 524288)
  }
})
test('only the specified production records provide the quantities', () => {
  for (const group of 'ABC') {
    const task = scenario(group)
    assert.equal(new Set(Object.keys(task.files)).size, 35)
    for (const stage of task.stages.filter((s) => s.files.length)) {
      const v = stage.files.map((name) => {
        const lines = task.files[name].trim().split('\n')
        assert.equal(lines.length, 510)
        const matches = lines.filter((s) => !s.includes('key=UNIT'))
        assert.equal(matches.length, 3)
        const targets = matches.filter((s) => s.includes('mode=prod') && s.includes('state=done'))
        assert.deepEqual(targets, [task.targets[name]])
        return Number(targets[0].match(/qty=(\d+)/)[1])
      })
      assert.deepEqual(v, stage.expected.v)
    }
  }
})
test('a wrong output schema cannot score, and a missing operand is ineligible for conditional grading', () => {
  const t = scenario('A').stages[5]
  const wrong = parse('{"trace":[1,2,3,4,5,6]}', t.expected)
  assert.deepEqual(grade('A', t, wrong), { v: 0, calc: 0, conditional: null })
  assert.deepEqual(parse(JSON.stringify(t.expected), t.expected), t.expected)
  const picked = parse('{"v":[1,2,3,4,5],"calc":[0,5]}', t.expected)
  assert.equal(grade('A', t, picked).conditional, 2)
})
test('weighted cache hit and fee are token-based', () => {
  const m = metrics([
    { input: 100, hit: 100, miss: 0, write: 0, output: 5, ms: 1, firstMs: 1 },
    { input: 900, hit: 0, miss: 900, write: 0, output: 10, ms: 2, firstMs: 1 },
  ])
  assert.equal(m.hitPct, 10)
  assert.equal(m.peakCny, 0.001924)
})
test('recovery replaces the suffix only, charging both the failure and the retry', () => {
  for (const key of 'ABC') {
    for (const preset of ['standard', 'token-budget']) {
      const main = paths(data, key, preset)
      const matched = paths(data, key, preset, 'matched')
      assert.equal(matched.graded.length, 10)
      assert.equal(outcome([matched]).files, 35)
      assert.equal(new Set(matched.requests.flatMap((r) => r.visible)).size, 35)
      for (const t of matched.graded.filter((t) => t.id.includes('batch'))) {
        const seen = matched.requests
          .filter((r) => r.stage === t.id && r.purpose === 'main')
          .flatMap((r) => r.visible)
        assert.equal(t.evidence.length, 5)
        assert.ok(t.evidence.every((k) => seen.includes(k)))
      }
      const recovery = data.requests.filter(
        (r) => r.key === key && r.preset === preset && kind(r.stage) === 'recover',
      )
      if (recovery.length) {
        assert.deepEqual(matched.requests, [
          ...main.requests.filter((r) => !['batch6', 'batch7', 'late', 'review'].includes(r.stage)),
          ...recovery,
        ])
      } else assert.deepEqual(matched, main)
    }
  }
})
test('the 4K calibration remains billable but separate from the three matched code probes', () => {
  const probe = data.requests.filter((r) => r.stage.endsWith('-12k'))
  assert.equal(probe.length, 18)
  const calibration = data.requests.filter((r) => r.stage === 'probe0')
  assert.equal(calibration.length, 1)
  assert.equal(calibration[0].finish, 'max-tokens')
  for (const key of 'ABC') {
    const runs = data.runs.filter((r) => r.key === key && r.mode.endsWith('-12k'))
    assert.equal(runs.length, 6)
    assert.equal(new Set(runs.map((r) => r.probeDigest)).size, 1)
  }
})
