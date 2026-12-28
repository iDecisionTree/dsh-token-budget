import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budget, Control, defaults, invalid, K } from '../src/policy.ts'

test('双重预算使用同一缓冲区，临界值按先到者触发', () => {
  for (const base of [0, 32, 96, 128]) {
    const get = (growth: number) => budget(defaults, (base + growth) * K, base * K)
    assert.equal(get(0).initial_limit, 128 * K)
    assert.equal(get(288).stage, 'notes')
    assert.equal(get(330).stage, 'prepare')
    assert.equal(get(352 - 1 / K).working_remaining, 1)
    assert.equal(get(352).stage, 'handoff')
    assert.equal(get(352).remaining, 32 * K)
    assert.equal(get(384).stage, 'force')
    assert.equal(get(385).remaining, 0)
  }
  assert.equal(budget(defaults, 480 * K, 190 * K).stage, 'handoff')
  assert.equal(budget(defaults, 100 * K, 10 * K, 99 * K).stage, 'force')
  assert.equal(budget(defaults, 0, 0).working_remaining, 352 * K)
})
test('保存前校验', () => {
  assert.equal(invalid(defaults), undefined)
  for (const change of [
    { growth: 512 },
    { total: 384 },
    { margin: 384 },
    { margin: 0 },
    { total: 1.1 },
    { first: 85 },
    { second: 100 },
  ]) {
    assert.ok(invalid({ ...defaults, ...change }))
  }
})
test('重复提醒与并发请求合并，允许最后一次交接，耗尽后不再发请求', () => {
  const c = new Control()
  assert.equal(c.decide('prepare'), 'prepare')
  c.warned = 2
  assert.equal(c.decide('prepare'), 'none')
  assert.equal(c.decide('notes'), 'none')
  c.pending = true
  assert.equal(c.decide('handoff'), 'ask')
  c.prompted = true
  assert.equal(c.decide('handoff'), 'missed')
  c.transfer = { handoff: { progress: 'A', next_step: 'B' } }
  assert.equal(c.decide('handoff'), 'model')
  c.clear()
  assert.equal(c.decide('force'), 'limit')
})
