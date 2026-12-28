import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { metrics, outcome } from '../metrics.mjs'
import { scenario, grade } from '../tasks.mjs'
import { audit } from '../v2/repository.mjs'
import { analyze as previous } from '../v2/score.mjs'
import { price } from './ledger.mjs'
const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const old = load('../v4/results/evidence.json').code.find((r) => r.arm === 'v013-384')
const baseline = previous(load('../v2/results/evidence.json'))
const sum = (rows, fn) => rows.reduce((s, r) => s + fn(r), 0)
const count = (rows, fn) => rows.filter(fn).length
const round = (n) => Math.round(n * 1e6) / 1e6
// Standard is a historical reference. Never add it to this round's spending.
function usage(rows, stats = metrics(rows)) {
  const { peakCny, ...rest } = stats
  return { ...rest, cny: round(rows ? sum(rows, price) : price(stats)) }
}
const tasks = Object.fromEntries(['A', 'B', 'C'].map((k) => [k, scenario(k)]))
const same = (r, a) => r.key === a.key && r.arm === a.arm && r.attempt === a.attempt
const lag = (f) => Number(tasks.A.targets[f].match(/lag=(\d+)/)[1])
function replayScores(replay, requests) {
  assert.equal(replay.length, 36)
  const results = {}
  for (const growth of [384, 256]) {
    const cases = replay.filter((r) => r.key.startsWith(growth + '-'))
    assert.equal(new Set(cases.map((r) => r.source)).size, 1)
    for (const arm of ['full', 'preview', 'ref']) {
      const matches = cases.filter((r) => r.arm === arm)
      assert.equal(new Set(matches.map((r) => r.digest)).size, 1)
      for (const question of ['resume', 'recall']) {
        const key = growth + '-' + question
        const group = matches.filter((r) => r.key === key)
        assert.deepEqual(
          group.map((r) => r.attempt),
          [1, 2, 3],
        )
        for (const row of group) {
          const rs = requests.filter((r) => same(r, row))
          assert.equal(rs.length, row.step)
          assert.ok(rs.every((r, i) => r.n === i + 1 && r.checkpoint && r.stage === question))
          assert.equal(row.source === row.digest, arm === 'full')
          assert.equal(row.old, growth === 384 ? 4 : 6)
          assert.equal(row.visible, arm === 'full' ? 5 : 0)
          const next = tasks.A.stages[growth === 384 ? 5 : 6]
          if (question === 'resume') {
            assert.equal(rs.length, 1)
            if (arm === 'full') assert.equal(rs[0].input, row.reference)
            const score = grade('A', next, row.actual)
            assert.deepEqual(
              rs[0].tools ?? [],
              row.actions.map((a) => (a.endsWith('.log') ? 'read' : a)),
            )
            assert.equal(
              row.success,
              growth === 384
                ? row.actions.length === 5 && next.files.every((f) => row.actions.includes(f))
                : !row.actions.length && score.v === 5 && score.calc === 2,
            )
          } else {
            const facts = tasks.A.stages[row.old].files.map(lag)
            assert.deepEqual(
              row.actions,
              rs.flatMap((r) => r.tools ?? []),
            )
            assert.equal(
              row.matched,
              count(facts, (n, i) => n === row.actual.lags[i]),
            )
            assert.equal(row.success, row.matched === 5)
          }
        }
      }
    }
  }
  assert.equal(
    sum(replay, (r) => r.step),
    requests.length,
  )
  for (const question of ['resume', 'recall']) {
    results[question] = {}
    for (const arm of ['full', 'preview', 'ref']) {
      const list = replay.filter((r) => r.arm === arm && r.questionType === question)
      const reqs = requests.filter((r) => r.stage === question && r.arm === arm)
      results[question][arm] = {
        ...usage(reqs),
        trials: list.length,
        success: count(list, (r) => r.success),
        matched: question === 'recall' ? sum(list, (r) => r.matched) : null,
        toolCalls: sum(list, (r) => r.actions.length),
        totalMs: sum(list, (r) => r.ms),
        firstInputs: Object.fromEntries(
          [384, 256].map((g) => [g, reqs.find((r) => r.key.startsWith(g + '-')).input]),
        ),
      }
    }
  }
  return results
}
export function evaluate(d) {
  const { requests, incomplete, stages, setup, code, answers, checks, mixed } = d
  const subset = (experiment) => requests.filter((r) => r.experiment === experiment)
  const ids = new Set()
  for (const r of requests) {
    const id = [r.experiment, r.key, r.arm, r.attempt, r.n].join('/')
    assert.ok(!ids.has(id), id)
    ids.add(id)
    const time = new Date(Date.parse(r.at) + 8 * 3600000)
    assert.equal(r.rate, 'offpeak')
    assert.ok(time.getUTCHours() === 12 || (time.getUTCHours() === 13 && time.getUTCMinutes() < 55))
    assert.ok(r.status === 200 && r.dispatched && r.ms >= r.firstMs)
    assert.equal(r.input, r.hit + r.write + r.miss)
    assert.ok(r.input <= 524288 && r.output <= r.cap && r.cap <= 4096)
  }
  const replay = replayScores(d.replay, subset('retention'))
  const sessions = {},
    defaults = {},
    repo = {},
    groups = []
  const build = code.find((c) => c.arm === 'v014-384').code
  assert.notEqual(build, old.code)
  for (const r of [...setup, ...code]) assert.equal(r.code, r.arm.startsWith('v013-') ? old.code : build)
  for (const s of setup) {
    const task = tasks[s.key]
    assert.equal(s.digest, task.digest)
    assert.equal(s.contextWindow, 524288)
    assert.deepEqual(s.settings, {
      total: 512,
      growth: Number(s.arm.slice(-3)),
      margin: 32,
      first: 75,
      second: 85,
    })
    const graded = stages.filter((r) => same(r, s)).map((r) => ({ ...r, id: r.stage }))
    const calls = subset('regression').filter((r) => same(r, s))
    assert.equal(graded.length, 10)
    for (const [i, r] of graded.entries()) {
      assert.equal(r.ended, 'completed')
      assert.equal(r.id, task.stages[i].id)
      assert.equal(r.cap, 524288)
      assert.deepEqual(r.scores, grade(s.key, task.stages[i], r.actual))
      assert.equal(
        count(calls, (c) => c.stage === r.id),
        r.requests,
      )
    }
    const g = { arm: s.arm, requests: calls, stages: graded, graded }
    groups.push(g)
    sessions[s.key + '-' + s.arm] = usage(calls, outcome([g]))
  }
  assert.equal(
    sum(groups, (g) => g.requests.length),
    subset('regression').length,
  )
  defaults.historicalStandard = usage(null, baseline.regression.standard)
  repo.historicalStandard = usage(null, baseline.repo.standard)
  for (const c of code) {
    const group = groups.filter((g) => g.arm === c.arm)
    assert.equal(group.length, 3)
    defaults[c.arm] = usage(
      group.flatMap((g) => g.requests),
      outcome(group),
    )
    const rs = subset('repository').filter((r) => r.arm === c.arm)
    const submitted = answers.filter((r) => r.arm === c.arm)
    assert.equal(c.digest, old.digest)
    assert.equal(c.promptHash, old.promptHash)
    assert.equal(c.cap, 524288)
    assert.equal(c.turns, 1)
    assert.equal(c.requests, rs.length)
    assert.equal(c.observed, submitted.length)
    assert.equal(c.ended, 'completed')
    for (const [i, a] of submitted.entries()) {
      assert.equal(a.section, i + 1)
      assert.equal(a.symbolOk, a.symbol === audit[i][3])
      assert.equal(a.yesOk, a.yes === audit[i][4])
    }
    repo[c.arm] = {
      ...usage(rs),
      totalMs: c.ms,
      files: new Set(c.complete).size,
      reads: count(c.actions, (s) => s.endsWith('.rs')),
      errors: c.errors,
      both: count(submitted, (a) => a.symbolOk && a.yesOk),
      recap: count(audit, (v, i) => Number(v[4]) === c.flags[i]),
      countCorrect: c.count === count(audit, (a) => a[4]),
      transitions: c.summary.map((t) => t.type),
    }
  }
  assert.equal(
    checks.length,
    sum(stages, (r) => r.rotations.length) + sum(code, (c) => c.summary.length),
  )
  for (const c of checks) {
    const next = requests.find((r) => r.key === c.key && r.arm === c.arm && r.n === c.next)
    assert.ok(next.checkpoint && next.input === c.input && next.miss === c.miss)
    for (const r of c.results) {
      if (r.state === 'full') assert.equal(r.size, r.kept)
      if (c.arm.startsWith('v014') && !r.unread && r.mode === 'auto' && r.size > 8192)
        assert.ok(r.kept <= 2400)
    }
  }
  assert.equal(mixed.length, 1)
  const m = mixed[0]
  assert.equal(m.code, build)
  assert.equal(m.n, subset('explicit').length)
  assert.deepEqual(m.expected, tasks.A.stages[5].files.slice(0, 2).map(lag))
  const costs = Object.fromEntries(
    ['retention', 'regression', 'repository', 'explicit'].map((k) => [k, usage(subset(k))]),
  )
  assert.equal(
    requests.length,
    sum(Object.values(costs), (s) => s.calls),
  )
  costs.known = usage(requests)
  costs.missing = incomplete.length
  costs.provision = round(sum(incomplete, (r) => (524288 + 4 * r.cap) / 1e6))
  costs.withReserve = round(costs.known.cny + costs.provision)
  assert.ok(costs.withReserve <= 10)
  return { replay, defaults, sessions, repo, costs }
}
