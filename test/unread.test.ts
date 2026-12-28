import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frame } from '../src/window.ts'
import type { Item } from '../src/store.ts'

const tool = (seq: number, body: string): Item => ({
  id: 'w1:t' + seq,
  seq,
  body,
  name: 'read',
  win: 1,
  kind: 'tool_result',
})
const records = (text: string) =>
  text
    .split('\n')
    .filter((s) => s.startsWith('{"id":'))
    .map((s) => JSON.parse(s))
function pack(limit: number, recent: Item[], preceding?: Item) {
  return frame({
    limit,
    recent,
    preceding,
    fixed: 64,
    users: [],
    notes: [],
    win: 2,
    lookup: () => undefined,
    cost: (s) => Buffer.byteLength(s),
  })
}
test('unread text over 3200 characters remains whole if the serialized batch fits', () => {
  const recent = [tool(1, 'L'.repeat(14000)), tool(2, '中'.repeat(4200)), tool(3, 'OK')]
  const prompt = tool(0, 'question from a tool, not a user instruction')
  const f = pack(34000, recent, prompt)
  assert.deepEqual(f.previews, [])
  assert.deepEqual(
    records(f.text).map((r) => r.body),
    [...recent, prompt].map((r) => r.body),
  )
  assert.equal(pack(34000, [], prompt).selected.length, 0)
})
test('a huge result cannot crowd out a smaller peer or erase a recoverable ID', () => {
  const items = [tool(11, 'big'.repeat(40000)), tool(12, 'y'.repeat(6000)), tool(13, 'z'.repeat(5200))]
  for (const a of [items, items.slice().reverse()]) {
    const f = pack(14500, a)
    assert.deepEqual(f.previews, [items[0].id])
    const rows = records(f.text)
    assert.deepEqual(
      rows.map((r) => r.id),
      a.map((r) => r.id),
    )
    assert.ok(
      rows.filter((r) => !r.preview).every((r) => r.body === items.find((i) => i.id === r.id)?.body),
    )
    assert.ok(rows.find((r) => r.preview).body.includes('[…]'))
    assert.ok(f.initial <= 14500)
  }
})
test('bounded mixed batches charge escaped bytes, deduplicate and always retain a resolvable ID', () => {
  const inputs = Array.from({ length: 16 }, (_, n) =>
    tool(n, ('中\\\n"' + n + '🪴').repeat((n + 1) * 100)),
  )
  for (const limit of [2400, 4100, 10240, 62040, 200000]) {
    const f = pack(limit, [...inputs, inputs[1]], inputs[0])
    const list = records(f.text)
    assert.equal(list.length, inputs.length)
    assert.deepEqual(
      list.map((r) => r.id),
      inputs.map((r) => r.id),
    )
    assert.ok(Buffer.byteLength(f.text) + 64 <= limit)
    assert.ok(f.initial <= limit)
    for (const [k, r] of list.entries()) {
      assert.equal(r.preview, f.previews.includes(r.id))
      if (!r.preview) assert.equal(r.body, inputs[k].body)
    }
  }
  assert.throws(() => pack(560, inputs), /已保留原会话/)
})
test('high-priority notes, the active request and tool IDs are protected without duplicating keep entries', () => {
  const recent = [tool(3, 'q'.repeat(20000)), tool(4, 'x'.repeat(6000))]
  const f = frame({
    limit: 7900,
    fixed: 64,
    users: [],
    notes: [
      {
        id: 'n7',
        priority: 'high',
        title: 'rules',
        content: 'required',
        references: [],
        version: 1,
        archived: false,
      },
    ],
    recent,
    win: 2,
    lookup: (id) => recent.find((r) => r.id === id),
    cost: (s) => s.length,
    transfer: {
      handoff: { progress: 'continue', next_step: 'read' },
      keep: [{ id: 'w1:t4', priority: 'high' }],
    },
  })
  assert.deepEqual(f.previews, [recent[0].id])
  assert.ok(f.text.includes('required'))
  assert.equal(f.selected.filter((id) => id === 'w1:t4').length, 1)
})
