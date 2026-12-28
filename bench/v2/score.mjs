import assert from 'node:assert/strict'
import { metrics, outcome } from '../metrics.mjs'
import { grade, scenario } from '../tasks.mjs'
import { audit } from './repository.mjs'

const keys = ['A', 'B', 'C']
const arms = ['standard', 'candidate']
export const treatments = ['base', 'fold', 'tail', 'both']
const count = (rs, fn) => rs.filter(fn).length
const same = (r, s) => r.key === s.key && r.arm === s.arm && (r.attempt ?? 1) === (s.attempt ?? 1)
export function analyze(data, partial = false) {
  const { requests, stages, setup, first, answers, code, incomplete } = data
  for (const r of requests) {
    assert.ok(r.dispatched && r.status === 200 && r.input > 0 && r.ms >= r.firstMs)
    assert.equal(r.input, r.hit + r.write + r.miss)
    assert.ok(r.output <= r.cap)
    assert.ok(r.cap <= (r.purpose === 'compaction' ? 65536 : 4096))
  }
  const frozen = requests.filter((r) => r.experiment === 'factorial')
  assert.equal(frozen.length, 48)
  assert.equal(first.length, 48)
  const factorial = {}
  for (const arm of treatments) {
    const trials = first.filter((r) => r.arm === arm)
    const calls = frozen.filter((r) => r.arm === arm)
    for (const key of keys) {
      const rows = trials.filter((r) => r.key === key)
      assert.equal(new Set(rows.map((r) => r.stage)).size, 4)
      assert.equal(new Set(first.filter((r) => r.key === key).map((r) => r.digest)).size, 1)
    }
    for (const r of calls) {
      const result = trials.find((t) => same(r, t) && r.stage === t.stage)
      assert.ok(result && r.checkpoint)
      // The initial wireFirst field recorded substring presence, even inside quoted history.
      const check = data.verified.find((t) => r.arm === t.arm && r.key === t.key)
      assert.equal(check.digest, result.digest)
      assert.equal(check.intro, ['base', 'tail'].includes(arm) ? 1 : 0)
      assert.equal(check.active, ['tail', 'both'].includes(arm) ? 1 : 0)
      assert.equal(result.exact, result.hits === 5 && result.toolCount === 5)
      if (result.exact) assert.deepEqual(r.tools, Array(5).fill('read'))
    }
    factorial[arm] = {
      ...metrics(calls),
      correct: count(trials, (t) => t.exact),
      old: count(trials, (t) => t.old),
      byKey: keys.map((k) => count(trials, (t) => t.key === k && t.exact)),
    }
  }
  const completed = stages.filter((r) => r.stage === 'review' && r.ended === 'completed')
  const keep = requests.filter((r) => r.experiment === 'regression' && completed.some((t) => same(r, t)))
  const interrupted = requests.filter((r) => r.experiment === 'regression' && !keep.includes(r))
  const pairs = {},
    regression = {}
  for (const arm of arms) {
    const groups = []
    for (const key of keys) {
      const task = scenario(key)
      const completion = completed.filter((t) => t.arm === arm && t.key === key)
      if (partial && !completion.length) continue
      assert.equal(completion.length, 1)
      const applies = (r) => same(r, completion[0])
      const dataSetup = setup.find(applies)
      assert.equal(dataSetup.digest, task.digest)
      assert.equal(dataSetup.contextWindow, 524288)
      const graded = stages.filter(applies).map((s) => ({ ...s, id: s.stage }))
      assert.equal(graded.length, 10)
      const reqs = keep.filter(applies)
      for (const [i, s] of graded.entries()) {
        const t = task.stages[i]
        assert.equal(s.id, t.id)
        assert.equal(s.cap, 524288)
        assert.equal(
          s.requests,
          count(reqs, (r) => r.stage === s.id),
        )
        assert.deepEqual(grade(key, t, s.actual), s.scores)
      }
      const g = { requests: reqs, stages: graded, graded }
      const rotation = graded.flatMap((s) => s.rotations.map((c) => ({ stage: s.id, ...c })))
      const pivot = reqs.findIndex((r) => r.purpose === 'compaction' || r.tools?.includes('new_context'))
      const after = pivot >= 0 ? reqs[pivot + 1] : null
      pairs[key + '-' + arm] = {
        ...outcome([g]),
        rotation,
        firstAfter: after
          ? { input: after.input, hit: after.hit, miss: after.miss, tools: after.tools ?? [] }
          : null,
      }
      groups.push(g)
    }
    if (groups.length) regression[arm] = outcome(groups)
  }
  const repo = {},
    source = requests.filter((r) => r.experiment === 'repository')
  for (const arm of arms) {
    const run = code.find((c) => c.arm === arm)
    if (partial && !run) continue
    assert.equal(run.turns, 1)
    assert.equal(run.cap, 524288)
    assert.equal(run.digest, data.manifest.digest)
    const rs = source.filter((r) => r.arm === arm)
    const replies = answers.filter((r) => r.arm === arm)
    assert.equal(rs.length, run.requests)
    assert.equal(replies.length, run.observed)
    for (const [i, r] of replies.entries()) {
      assert.equal(r.section, i + 1)
      assert.equal(r.symbolOk, r.symbol === audit[i][3])
      assert.equal(r.yesOk, r.yes === audit[i][4])
    }
    const expected = audit.map((a) => Number(a[4]))
    const tools = {}
    for (const act of run.actions) {
      const tag = act.endsWith('.rs') ? 'read' : act
      tools[tag] = (tools[tag] ?? 0) + 1
    }
    const windows = rs
      .filter((r, i) => i > 0 && rs[i - 1].input - r.input > 100000)
      .map((r) => ({ stage: r.stage, request: r.n, before: rs[r.n - 2].input, after: r.input }))
    repo[arm] = {
      ...metrics(rs),
      totalMs: run.ms,
      tools,
      files: run.complete.length,
      rotations: run.summary.length,
      windows,
      errors: run.errors,
      submitted: replies.length,
      symbol: count(replies, (r) => r.symbolOk),
      yes: count(replies, (r) => r.yesOk),
      both: count(replies, (r) => r.symbolOk && r.yesOk),
      recap: count(expected, (v, i) => run.flags[i] === v),
      agreement: count(replies, (r, i) => Number(r.yes) === run.flags[i]),
      countCorrect: run.count === expected.reduce((a, b) => a + b, 0),
      ended: run.ended,
    }
  }
  const reservations = incomplete.reduce((s, r) => s + (524288 * 2 + r.cap * 8) / 1e6, 0)
  const billable = metrics(requests)
  return {
    factorial,
    regression,
    pairs,
    repo,
    spending: {
      factorial: metrics(frozen),
      interrupted: interrupted.length ? metrics(interrupted) : null,
      regression: metrics(keep),
      repository: source.length ? metrics(source) : null,
      known: billable,
      missing: incomplete.length,
      reservations,
      withReserve: billable.peakCny + reservations,
    },
  }
}
