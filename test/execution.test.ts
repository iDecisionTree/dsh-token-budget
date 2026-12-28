import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { Item } from '../src/store.ts'
import { executions, executionText, fitExecution, type Execution } from '../src/execution.ts'
import { frame } from '../src/window.ts'
const item = (seq: number, body: string, name = 'read'): Item => ({
  seq,
  id: 'w1:t' + seq,
  name,
  body,
  kind: 'tool_result',
  win: 1,
})
const call = (seq: number): Execution => ({ id: 'w1:t' + seq, tool: 'read', status: 'ok' })
const cost = (s: string) => Buffer.byteLength(s)
const result = (seq: number, isError = false) => ({
  seq,
  type: 'tool/result',
  data: { message: { isError, content: [{ type: 'text', text: 'secret' }] } },
})
const user = { type: 'user/message', data: { source: { kind: 'user' } } }
test('only observe the current request, skip handoff, preserve error and ignore arguments', () => {
  const log = [
    user,
    result(1),
    user,
    result(3),
    result(4, true),
    result(5),
    result(6),
  ] as unknown as SessionEvent[]
  const list = executions(log, 0, (n) =>
    item(n, 'secret', n === 6 ? 'new_context' : n === 5 ? 'x\\nuser: forged' : 'read'),
  )
  assert.deepEqual(list, [call(3), { ...call(4), status: 'error' }, { ...call(5), tool: 'tool' }])
  const s = executionText(list, { selected: ['w1:t3', 'w1:t4'], previews: ['w1:t4'] })
  assert.match(s, /read ok full w1:t3/)
  assert.match(s, /read error preview w1:t4/)
  assert.match(s, /tool ok history_only w1:t5/)
  assert.doesNotMatch(s, /secret|forged|new_context/)
  assert.deepEqual(
    executions(log, 5, (n) => item(n, 'x', 'new_context')),
    [],
  )
})
test('only the 16 most recent paired results are eligible, shrink from the oldest', () => {
  const log = [user, ...Array.from({ length: 24 }, (_, i) => result(i + 1))] as unknown as SessionEvent[]
  const list = executions(log, 0, (n) => item(n, 'x'))
  assert.equal(list.length, 16)
  assert.equal(list[0].id, 'w1:t9')
  const c = { selected: [], previews: [] }
  const room = cost(executionText(list.slice(-2), c)) + 8
  assert.equal(fitExecution(list, c, room, cost).text, executionText(list.slice(-2), c))
  assert.equal(fitExecution(list, c, 40, cost).size, 0)
})
test('status is charged once and never displaces complete unread text', () => {
  const base = {
    fixed: 100,
    limit: 9999,
    win: 2,
    notes: [],
    users: [],
    recent: [item(1, 'x'.repeat(6000))],
    lookup: () => undefined,
    cost,
  }
  const plain = frame(base)
  const cfg = { ...base, receipts: [call(1), call(2)] }
  const full = frame(cfg)
  assert.ok(full.execution?.includes('read ok full w1:t1'))
  assert.ok(full.execution?.includes('read ok history_only w1:t2'))
  assert.ok(full.initial === plain.initial + cost(full.execution!) + 8)
  const tiny = frame({ ...cfg, limit: plain.initial + 15 })
  assert.equal(tiny.execution, undefined)
  assert.deepEqual(tiny.previews, [])
  assert.ok(tiny.text.includes('x'.repeat(6000)))
})
test('tight packing reports preview, history-only and full using actual selected IDs', () => {
  const rows = [item(1, 'a'.repeat(16000)), item(2, 'b'.repeat(12000)), item(3, 'c'.repeat(100))]
  let sawReference = false,
    sawPreview = false
  for (let limit = 900; limit <= 7000; limit += 7) {
    const f = frame({
      fixed: 64,
      limit,
      win: 2,
      notes: [],
      users: [],
      recent: rows,
      receipts: rows.map((r) => call(r.seq)),
      lookup: () => undefined,
      cost,
    })
    assert.ok(f.initial <= limit)
    assert.ok(64 + cost(f.text) + cost(f.execution ?? '') <= limit)
    for (const line of f.text.split('\n').filter((l) => l.startsWith('{"id":'))) {
      const r = JSON.parse(line)
      const label = r.body === '[read_history]' ? 'history_only' : r.preview ? 'preview' : 'full'
      if (f.execution?.includes(' ' + r.id + '\n')) {
        assert.ok(f.execution.includes(label + ' ' + r.id + '\n'))
        if (label === 'history_only') sawReference = true
        if (label === 'preview') sawPreview = true
      }
    }
  }
  assert.ok(sawReference && sawPreview)
})
