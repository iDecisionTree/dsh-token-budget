import assert from 'node:assert/strict'
import { metrics, outcome } from '../metrics.mjs'
import { scenario, grade } from '../tasks.mjs'
import { audit } from '../v2/repository.mjs'
export const arms = ['standard', 'v011', 'g256', 'g320', 'g384']
const count = (list, f) => list.filter(f).length
const observations = (list) => (list.length ? metrics(list) : null)

export function score(data, prior) {
  const { choices, snapshot, boundary, requests, incomplete, code, answers, stages, setup } = data
  const issued = requests.filter((r) => r.experiment === 'unread')
  const repo = requests.filter((r) => r.experiment === 'repository')
  const logs = requests.filter((r) => r.experiment === 'regression')
  assert.equal(issued.length + repo.length + logs.length, requests.length)
  for (const r of requests) {
    assert.ok(r.dispatched && r.status === 200 && r.input > 0 && r.firstMs <= r.ms)
    assert.equal(r.input, r.hit + r.write + r.miss)
    assert.ok(r.output <= r.cap && r.cap <= (r.purpose === 'compaction' ? 65536 : 4096))
  }
  assert.equal(snapshot.length, 1)
  assert.equal(snapshot[0].chars.length, 6)
  assert.equal(issued.length, 16)
  assert.equal(choices.length, 16)
  const ablation = {}
  for (const arm of ['preview', 'full', 'brief', 'both']) {
    const rows = choices.filter((c) => c.arm === arm)
    const calls = issued.filter((c) => c.arm === arm)
    assert.equal(rows.length, 4)
    assert.equal(new Set(rows.map((c) => c.digest)).size, 1)
    for (const r of rows) {
      const req = calls.find((s) => s.stage === r.stage)
      assert.ok(req?.checkpoint)
      assert.equal((req.tools ?? []).filter((n) => n === 'read').length, r.reads)
      if (r.submitted || r.checksProgress) assert.ok(req.tools.includes('submit_review'))
    }
    ablation[arm] = {
      ...metrics(calls),
      correct: count(rows, (c) => c.correct),
      progress: count(rows, (c) => c.checksProgress),
      reread: count(rows, (c) => c.reads > 0),
      search: count(calls, (c) => c.tools?.some((n) => n === 'grep' || n === 'glob')),
    }
  }
  for (const r of boundary) {
    assert.ok(r.estimatedInput <= r.limit && r.complete + r.preview === 6 && r.verifiedRefs === 6)
  }
  const repository = {}
  for (const arm of arms) {
    const run = code.find((c) => c.arm === arm),
      submits = answers.filter((r) => r.arm === arm),
      calls = repo.filter((r) => r.arm === arm)
    assert.equal(run.digest, prior.manifest.digest)
    assert.equal(run.promptHash, prior.code[0].promptHash)
    assert.equal(run.cap, 524288)
    assert.equal(run.turns, 1)
    assert.equal(run.requests, calls.length)
    assert.equal(run.observed, submits.length)
    if (arm === 'v011') assert.equal(run.code, prior.code[0].code)
    if (arm.startsWith('g')) {
      assert.equal(run.growth, Number(arm.slice(1)))
      assert.equal(run.initial, 512 - run.growth)
    }
    for (const [i, s] of submits.entries()) {
      assert.equal(s.section, i + 1)
      assert.equal(s.symbolOk, s.symbol === audit[i][3])
      assert.equal(s.yesOk, s.yes === audit[i][4])
      assert.ok(calls[s.n - 1].tools.includes('submit_review'))
    }
    const windows = calls
      .filter((r, i) => i > 0 && calls[i - 1].input - r.input > 100000)
      .map((r, i) => {
        const event = run.summary[i]
        const reads = (event.results ?? []).filter((o) => o.name === 'read')
        return {
          request: r.n,
          stage: r.stage,
          kind: event.type,
          from: calls[r.n - 2].input,
          to: r.input,
          full: count(reads, (x) => !x.preview),
          preview: count(reads, (x) => x.preview),
          brief: (event.results ?? []).some((o) => o.name === 'submit_review' && !o.preview),
          directlyCorrect: submits.some((a) => a.n === r.n && a.symbolOk && a.yesOk),
        }
      })
    assert.equal(windows.length, run.summary.length)
    const expected = audit.map((a) => Number(a[4]))
    repository[arm] = {
      ...metrics(calls),
      elapsed: run.ms,
      windows,
      files: run.complete.length,
      reads: count(run.actions, (n) => n.endsWith('.rs')),
      errors: run.errors,
      denied: count(run.actions, (n) => n === 'deny'),
      correct: count(submits, (s) => s.symbolOk && s.yesOk),
      recap: count(expected, (i, n) => i === run.flags[n]),
      countCorrect: run.count === expected.reduce((a, b) => a + b, 0),
    }
  }
  const regression = {},
    all = []
  for (const s of setup) {
    const task = scenario(s.key),
      group = (r) => r.key === s.key && r.arm === s.arm && r.attempt === s.attempt
    assert.equal(s.digest, task.digest)
    assert.equal(s.contextWindow, 524288)
    assert.equal(s.settings.growth, Number(s.arm.slice(1)))
    const graded = stages.filter(group).map((r) => ({ ...r, id: r.stage }))
    const calls = logs.filter(group)
    if (graded.at(-1)?.id !== 'review' || graded.at(-1).ended !== 'completed') continue
    assert.equal(graded.length, task.stages.length)
    for (const [i, r] of graded.entries()) {
      const t = task.stages[i]
      assert.equal(r.cap, 524288)
      assert.equal(r.id, t.id)
      assert.deepEqual(grade(s.key, t, r.actual), r.scores)
      assert.equal(
        r.requests,
        count(calls, (c) => c.stage === r.id),
      )
    }
    const groupData = { requests: calls, stages: graded, graded }
    regression[s.key + '-' + s.arm] = {
      ...outcome([groupData]),
      swaps: graded.flatMap((t) => t.rotations.map((r) => ({ stage: t.id, ...r }))),
    }
    if (s.arm === 'g384') all.push(groupData)
  }
  const known = metrics(requests)
  const provision = incomplete.reduce((n, r) => n + (2 * 524288 + 8 * r.cap) / 1e6, 0)
  return {
    ablation,
    repository,
    regression,
    defaultRuns: all.length ? outcome(all) : null,
    costs: {
      frozen: metrics(issued),
      repository: metrics(repo),
      regression: observations(logs),
      known,
      missing: incomplete.length,
      provision,
      ceilingWithReserve: known.peakCny + provision,
    },
  }
}
