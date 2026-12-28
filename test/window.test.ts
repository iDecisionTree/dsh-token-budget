import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frame } from '../src/window.ts'
import type { Item } from '../src/store.ts'
const rec = (id: string, text: string, kind: Item['kind'] = 'assistant'): Item => ({
  seq: 1,
  win: 1,
  id,
  body: text,
  name: 'fixture',
  kind,
})
const base: Parameters<typeof frame>[0] = {
  fixed: 2048,
  limit: 4096,
  win: 2,
  users: [rec('w1:e2', '必须保留用户原文 CELADON', 'user')],
  notes: [],
  recent: [],
  lookup: () => undefined,
  cost: (t) => Math.ceil(t.length / 2),
}
test('large tool output falls back to a recoverable preview; user text is not shortened', () => {
  const f = frame({ ...base, recent: [rec('w1:t4', 'a'.repeat(64000), 'tool_result')] })
  assert.deepEqual(f.previews, ['w1:t4'])
  assert.ok(f.initial <= 4096 && f.text.includes('必须保留用户原文 CELADON'))
  assert.throws(
    () => frame({ ...base, users: [rec('w1:e2', 'a'.repeat(20000), 'user')] }),
    /已保留原会话/,
  )
})
test('higher-priority records win even if requested later; unknown references are skipped', () => {
  const f = frame({
    ...base,
    lookup: (id) => (id === 'none' ? undefined : rec(id, 'b'.repeat(2300))),
    transfer: {
      handoff: { progress: 'A', next_step: 'B' },
      keep: [
        { id: 'low', priority: 'low' },
        { id: 'high', priority: 'high' },
        { id: 'none', priority: 'high' },
      ],
    },
  })
  assert.deepEqual(f.selected, ['high'])
  assert.deepEqual(f.skipped, ['none', 'low'])
  assert.ok(f.text.includes('"next_step":"B"'))
})
