import assert from 'node:assert/strict'
import { scenario, grade } from './tasks.mjs'
import { probe } from './probe.mjs'

const sum = (a, fn) => a.reduce((v, x) => v + fn(x), 0)
const count = (a, f) => a.filter(f).length
const round = (v) => Math.round(1e6 * v) / 1e6
const q = (arr, f) => arr.slice().sort((a, b) => a - b)[Math.ceil(f * arr.length) - 1]
export const kind = (id) => (id.startsWith('probe') ? id : id.startsWith('repeat-') ? 'recover' : 'main')
export function metrics(reqs) {
  const usage = Object.fromEntries(
    ['input', 'hit', 'miss', 'write', 'output', 'ms'].map((key) => [key, sum(reqs, (r) => r[key])]),
  )
  const { input, hit, miss, write, output } = usage
  return {
    calls: reqs.length,
    ...usage,
    total: input + output,
    hitPct: round((hit * 100) / input),
    peak: Math.max(...reqs.map((r) => r.input)),
    medianFirstMs: q(
      reqs.map((r) => r.firstMs),
      0.5,
    ),
    p95FirstMs: q(
      reqs.map((r) => r.firstMs),
      0.95,
    ),
    peakCny: round((hit * 0.04 + (miss + write) * 2 + output * 8) / 1e6),
  }
}
export function verify(data) {
  const { runs, requests } = data
  const unique = new Set()
  for (const r of requests) {
    assert.ok(r.sent && r.status === 200 && !r.incomplete && r.input > 0)
    assert.equal(r.input, r.hit + r.write + r.miss)
    assert.equal(Math.round(r.hit * 0.04 + 2 * (r.miss + r.write) + 8 * r.output), r.micro)
    assert.ok(
      r.cap <= (r.purpose === 'compaction' ? 65536 : r.stage.endsWith('-12k') ? 12288 : 4096) &&
        r.output <= r.cap,
    )
    assert.equal(r.thinking, 'enabled')
    assert.equal(r.effort, 'high')
    assert.ok(r.firstMs >= 0 && r.firstMs <= r.ms)
    const id = [r.key, r.preset, kind(r.stage), r.n].join('/')
    assert.ok(!unique.has(id), id)
    unique.add(id)
  }
  const seen = new Set()
  for (const run of runs) {
    const { key, preset, model, contextWindow, mode, cut, policy, digest, probeDigest, stages } = run
    const task = scenario(key)
    assert.equal(task.digest, digest)
    assert.equal(contextWindow, 524288)
    assert.equal(model, 'deepseek-flash')
    assert.deepEqual(
      policy,
      preset === 'standard' ? null : { total: 512, growth: 384, margin: 32, first: 75, second: 85 },
    )
    const subset = requests.filter((r) => r.key === key && r.preset === preset && kind(r.stage) === mode)
    const expected =
      mode === 'main' ? task.stages : mode === 'recover' ? task.stages.slice(cut) : [probe(key, cut)]
    if (mode.startsWith('probe')) assert.equal(probeDigest, expected[0].digest)
    assert.equal(stages.length, expected.length)
    assert.equal(
      subset.length,
      sum(stages, (s) => s.requests),
    )
    for (const [j, s] of stages.entries()) {
      const t = expected[j]
      assert.equal(s.id.replace(/^repeat-/, '').replace(/-12k$/, ''), t.id)
      assert.equal(s.cap, 524288)
      const rows = subset.filter((r) => r.stage === s.id)
      assert.equal(rows.length, s.requests)
      assert.deepEqual(grade(key, t, s.actual), s.scores)
      for (const r of rows) {
        assert.ok(!seen.has(r))
        seen.add(r)
      }
    }
  }
  assert.equal(seen.size, requests.length)
}
export function paths(data, key, preset, mode = 'main') {
  const run = (m) => data.runs.find((r) => r.key === key && r.preset === preset && r.mode === m)
  const req = (m) =>
    data.requests.filter((r) => r.key === key && r.preset === preset && kind(r.stage) === m)
  if (mode === 'matched') {
    const branch = run('recover')
    if (!branch) return paths(data, key, preset)
    const previous = run('main').stages.slice(0, branch.cut + 1)
    // Count the failed attempt and the repeat in costs. Use the retry only in the corrected grade.
    return {
      requests: [
        ...req('main').slice(
          0,
          sum(previous, (s) => s.requests),
        ),
        ...req('recover'),
      ],
      stages: [...previous, ...branch.stages],
      graded: [...previous.slice(0, -1), ...branch.stages],
    }
  }
  const stages = run(mode).stages
  return { requests: req(mode), stages, graded: stages }
}
export function outcome(rows) {
  const requests = rows.flatMap((o) => o.requests),
    stages = rows.flatMap((o) => o.stages),
    graded = rows.flatMap((o) => o.graded)
  const batches = graded.filter((s) => s.id.includes('batch')),
    reviews = graded.filter((s) => s.id.endsWith('review'))
  const points = (arr, key) => sum(arr, (s) => s.scores[key] ?? 0)
  const actions = stages.flatMap((s) => s.actions)
  const tools = {}
  for (const tool of actions) {
    const type = tool.endsWith('.log') ? 'read' : tool
    tools[type] = (tools[type] ?? 0) + 1
  }
  const totalMs = sum(stages, (s) => s.ms)
  const reviewMs = sum(reviews, (s) => s.ms)
  return {
    ...metrics(requests),
    totalMs,
    reviewMs,
    tools,
    errors: sum(stages, (s) => s.errors),
    completeBatches: count(
      batches,
      (s) =>
        s.evidence.length === 5 &&
        s.actual.v.every(Number.isInteger) &&
        s.actual.calc.every(Number.isInteger),
    ),
    files: sum(batches, (s) => s.evidence.length),
    v: points(batches, 'v'),
    calc: points(batches, 'calc'),
    calcGiven: points(batches, 'conditional'),
    calcPossible: 2 * count(batches, (s) => s.scores.conditional !== null),
    picks: points(reviews, 'picks'),
    audit: points(reviews, 'audit'),
    auditGiven: points(reviews, 'conditional'),
    auditPossible: 4 * count(reviews, (s) => s.scores.conditional !== null),
    perfectReviews: count(reviews, (s) => s.scores.picks === 14 && s.scores.audit === 4),
    early: points(
      graded.filter((s) => s.id === 'early'),
      'trace',
    ),
    late: points(
      graded.filter((s) => s.id.endsWith('late')),
      'trace',
    ),
    probe: points(
      graded.filter((s) => s.id.startsWith('probe')),
      'trace',
    ),
  }
}
