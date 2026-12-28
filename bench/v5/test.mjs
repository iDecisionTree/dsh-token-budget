import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { evaluate } from './score.mjs'

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)))
const data = json('./results/evidence.json')
const stats = evaluate(data)
test('all usage is charged once, with a separate provision for a missing receipt', () => {
  assert.deepEqual(stats, json('./results/summary.json'))
  const { known, withReserve, provision } = stats.costs
  assert.equal(known.calls, 281)
  const estimated = (known.hit * 0.02 + known.miss + known.write + 4 * known.output) / 1e6
  assert.ok(Math.abs(estimated - known.cny) < 0.00000051)
  assert.equal(provision, 0.540672)
  assert.ok(withReserve <= 10)
  assert.equal(data.incomplete.length, 1)
  const r = data.requests.find((r) => r.retried)
  assert.equal(data.incomplete[0].at, r.at)
  assert.equal(data.incomplete[0].networkCode, 'ECONNRESET')
})
test('three rotated treatments for each source and objective, recovers missing fields from history', () => {
  for (const key of ['384-resume', '256-resume', '384-recall', '256-recall']) {
    const rows = data.replay.filter((r) => r.key === key)
    for (const arm of ['full', 'preview', 'ref']) {
      assert.deepEqual(rows.flatMap((r, i) => (r.arm === arm ? [i % 3] : [])).sort(), [0, 1, 2])
      const recall = stats.replay.recall[arm]
      assert.equal(stats.replay.resume[arm].success, 6)
      assert.equal(recall.matched, 30)
      assert.equal(recall.success, 6)
    }
  }
  assert.ok(
    data.replay
      .filter((r) => r.questionType === 'recall')
      .every((r) => r.actions.every((a) => ['search_history', 'read_history'].includes(a))),
  )
})
test('same 512K capacity, every default case has 35 distinct reads, all task grades preserved', () => {
  assert.equal(data.setup.length, 8)
  for (const [arm, r] of Object.entries(stats.defaults)) {
    assert.equal(r.files, 105)
    assert.equal(r.tools.read, 105)
    assert.equal(r.v, 105)
    assert.equal(r.calc, 42)
    assert.equal(r.late, 18)
    assert.deepEqual([r.picks, r.audit], arm === 'v013-384' ? [40, 11] : [42, 12])
  }
  for (const v of ['v013', 'v014']) {
    const a = stats.sessions['A-' + v + '-256']
    assert.deepEqual([a.files, a.picks, a.audit, a.late], [35, 14, 4, v === 'v014' ? 4 : 6])
    const c = stats.repo[v + '-384']
    assert.deepEqual([c.files, c.reads, c.both, c.recap, c.countCorrect], [70, 70, 12, 12, true])
    assert.deepEqual(c.transitions, ['handoff', 'fallback'])
  }
})
test('actual transfers distinguish chosen results from unread results', () => {
  const selected = data.checks.filter((c) => c.results.some((t) => t.size > 8192))
  assert.equal(selected.length, 2)
  assert.deepEqual(
    selected.map((c) => [c.arm, c.results.length]),
    [
      ['v013-256', 5],
      ['v014-256', 2],
    ],
  )
  assert.ok(selected[0].results.every((r) => r.state === 'full' && !r.unread))
  assert.ok(selected[1].results.every((r) => r.state === 'preview' && r.kept === 2399 && !r.unread))
  for (const c of data.checks.filter((c) => c.kind === 'fallback')) {
    assert.equal(c.unread.length, 6)
    assert.ok(c.unread.every((r) => r.full))
  }
  const mixed = data.mixed[0]
  assert.equal(mixed.ended, 'completed')
  assert.deepEqual(mixed.actual, mixed.expected)
  assert.deepEqual(
    mixed.detail.map((r) => [r.priority, r.mode, r.full, r.visible]),
    [
      ['high', 'auto', false, false],
      ['high', 'full', true, true],
    ],
  )
  assert.ok(mixed.detail[0].chars <= 2400 && mixed.detail[1].chars === 45438)
})
test('match evaluated build with local release', { skip: !process.env.CHECK_TESTED_BUILD }, () => {
  const bytes = readFileSync(new URL('../../lib/agent.js', import.meta.url))
  const hash = createHash('sha256').update(bytes).digest('hex')
  assert.equal(data.mixed[0].code, hash)
  for (const a of [...data.setup, ...data.code].filter((r) => r.arm.startsWith('v014')))
    assert.equal(a.code, hash)
})
