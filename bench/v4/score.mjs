import assert from 'node:assert/strict'
import { metrics, outcome } from '../metrics.mjs'
import { scenario, grade } from '../tasks.mjs'
import { audit } from '../v2/repository.mjs'
import { price } from './ledger.mjs'

const sum = (items, fn) => items.reduce((s, r) => s + fn(r), 0)
const count = (items, fn) => items.filter(fn).length
const round = (n) => Math.round(n * 1e6) / 1e6
function usage(rows, summary) {
  if (!rows.length) return null
  const { peakCny, ...counts } = summary ?? metrics(rows)
  return { ...counts, cny: round(sum(rows, price)) }
}
export const conditions = ['control', 'status', 'guide', 'both']
export const versions = ['v012', 'v013']
const keys = ['batch3', 'batch4', 'batch5', 'batch7']
export function evaluate(d, prior) {
  const { requests, actions, setup, stages, answers, code, incomplete } = d
  for (const r of requests) {
    assert.equal(r.rate, 'offpeak')
    const local = new Date(Date.parse(r.at) + 8 * 3600000)
    assert.ok(local.getUTCHours() === 12 || local.getUTCHours() === 13)
    assert.ok(
      r.sent !== false && r.dispatched && r.status === 200 && r.input === r.hit + r.miss + r.write,
    )
    assert.ok(r.output <= r.cap && r.ms >= r.firstMs)
  }
  const single = {},
    tasks = Object.fromEntries(['A', 'B', 'C'].map((k) => [k, scenario(k)]))
  for (const exp of ['frozen', 'fresh']) {
    const ids = exp === 'fresh' ? keys.slice(0, 2) : keys
    for (const key of ids) {
      const g = actions.filter((a) => a.experiment === exp && a.key === key)
      assert.equal(new Set(g.map((a) => a.source)).size, 1)
    }
    const arms = exp === 'fresh' ? ['control', 'both'] : conditions
    single[exp] = {}
    for (const arm of arms) {
      const list = actions.filter((a) => a.experiment === exp && a.arm === arm)
      assert.equal(list.length, 4 * ids.length)
      for (const a of list) {
        const req = requests.find(
          (r) => r.experiment === exp && r.arm === a.arm && r.key === a.key && r.stage === a.stage,
        )
        assert.deepEqual(req.tools ?? [], a.tools)
        assert.equal(
          a.reads,
          count(a.tools, (t) => t === 'read'),
        )
        assert.equal(req.statusBlock, arm === 'both' || arm === 'status')
        if (exp === 'frozen' && arm === 'control') assert.equal(req.input, a.referenceInput)
        const t = tasks.A.stages.find((t) => t.id === a.key)
        const s = grade('A', t, a.actual)
        assert.equal(a.direct, !a.tools.length && s.v === 5 && s.calc === 2)
      }
      const subset = requests.filter((r) => r.experiment === exp && r.arm === arm)
      assert.equal(subset.length, list.length)
      single[exp][arm] = {
        ...usage(subset),
        direct: count(list, (a) => a.direct),
        readSteps: count(list, (a) => a.reads > 0),
        refresh: count(list, (a) => a.exactRefresh),
        hitsByCase: Object.fromEntries(ids.map((k) => [k, count(list, (a) => a.key === k && a.direct)])),
      }
    }
  }
  const sessions = {},
    aggregate = {},
    repo = {},
    groups = []
  const successful = []
  const previous = prior.code.find((r) => r.arm === 'g384').code
  const newer = new Set()
  const checkBuild = (r) => {
    if (r.arm.startsWith('v012')) assert.equal(r.code, previous)
    else {
      assert.notEqual(r.code, previous)
      newer.add(r.code)
    }
  }
  for (const s of setup) {
    checkBuild(s)
    const match = (r) => r.key === s.key && r.arm === s.arm && r.attempt === s.attempt
    const rows = stages.filter(match)
    const reqs = requests.filter((r) => r.experiment === 'regression' && match(r))
    const task = tasks[s.key]
    assert.equal(task.digest, s.digest)
    assert.equal(s.contextWindow, 524288)
    assert.equal(Number(s.arm.slice(-3)), s.settings.growth)
    if (rows.at(-1)?.stage !== 'review' || rows.at(-1)?.ended !== 'completed') continue
    assert.equal(rows.length, 10)
    for (const [i, r] of rows.entries()) {
      assert.equal(r.stage, task.stages[i].id)
      assert.deepEqual(r.scores, grade(s.key, task.stages[i], r.actual))
      assert.equal(
        count(reqs, (c) => c.stage === r.stage),
        r.requests,
      )
      assert.equal(r.cap, 524288)
    }
    successful.push(...reqs)
    const graded = rows.map((r) => ({ ...r, id: r.stage }))
    const g = { requests: reqs, stages: graded, graded, arm: s.arm, key: s.key }
    groups.push(g)
    const transitions = graded.flatMap((r) =>
      r.rotations.map((w) => ({
        stage: r.id,
        kind: w.kind,
        active: w.currentBlock,
        receipt: w.statusLines,
        fullTargets: w.completeTargets,
        duplicates:
          count(r.actions, (a) => a.endsWith('.log')) -
          new Set(r.actions.filter((a) => a.endsWith('.log'))).size,
      })),
    )
    sessions[s.key + '-' + s.arm] = { ...usage(reqs, outcome([g])), transitions }
  }
  for (const v of versions) {
    const matches = groups.filter((r) => r.key === 'A' && r.arm.startsWith(v))
    aggregate[v] = usage(
      matches.flatMap((r) => r.requests),
      outcome(matches),
    )
  }
  const defaults = groups.filter((r) => r.arm === 'v013-384')
  const regression = usage(
    defaults.flatMap((r) => r.requests),
    outcome(defaults),
  )
  for (const c of code) {
    checkBuild(c)
    const reqs = requests.filter((r) => r.experiment === 'repository' && r.arm === c.arm)
    const subs = answers.filter((a) => a.arm === c.arm)
    assert.equal(c.promptHash, prior.code[0].promptHash)
    assert.equal(c.digest, prior.code[0].digest)
    assert.equal(c.cap, 524288)
    assert.equal(c.turns, 1)
    assert.equal(c.requests, reqs.length)
    assert.equal(c.observed, subs.length)
    for (const [i, a] of subs.entries()) {
      assert.equal(a.section, i + 1)
      assert.equal(a.symbolOk, a.symbol === audit[i][3])
      assert.equal(a.yesOk, a.yes === audit[i][4])
    }
    repo[c.arm] = {
      ...usage(reqs),
      duration: c.ms,
      files: c.complete.length,
      reads: count(c.actions, (s) => s.endsWith('.rs')),
      errors: c.errors,
      correct: count(subs, (a) => a.symbolOk && a.yesOk),
      recap: count(audit, (a, i) => Number(a[4]) === c.flags[i]),
      countCorrect: c.count === count(audit, (a) => a[4]),
      handoffs: c.summary.map((s) => s.type),
      records: c.summary.map((s) => s.statusLines.length),
    }
  }
  assert.ok(newer.size <= 1)
  const costs = Object.fromEntries(
    ['frozen', 'fresh', 'regression', 'repository'].map((k) => [
      k,
      usage(requests.filter((r) => r.experiment === k)),
    ]),
  )
  costs.interrupted = usage(
    requests.filter((r) => r.experiment === 'regression' && !successful.includes(r)),
  )
  costs.known = usage(requests)
  costs.missing = incomplete.length
  costs.provision = round(sum(incomplete, (r) => (524288 + 4 * r.cap) / 1e6))
  costs.withReserve = round(costs.known.cny + costs.provision)
  return { single, sessions, aggregate, regression, repo, costs }
}
