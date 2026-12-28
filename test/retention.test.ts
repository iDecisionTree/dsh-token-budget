import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frame } from '../src/window.ts'
import { largeResultChars, previewChars, type Keep } from '../src/policy.ts'
import type { Item } from '../src/store.ts'
const tool = (n: number, chars = 30000): Item => ({
  id: 'w1:t' + n,
  seq: n,
  win: 1,
  kind: 'tool_result',
  name: 'read',
  body: 'A'.repeat(3000) + 'MIDDLE-' + n + 'B'.repeat(chars - 3008),
})
const get = (items: Item[], keep: Keep[], limit = 131072, unread: Item[] = []) =>
  frame({
    fixed: 100,
    limit,
    users: [],
    notes: [],
    recent: unread,
    win: 2,
    lookup: (id) => items.find((r) => r.id === id),
    cost: (s) => Buffer.byteLength(s),
    transfer: { handoff: { progress: 'done', next_step: 'follow up' }, keep },
    receipts: items.map((r) => ({ id: r.id, tool: r.name, status: 'ok' })),
  })
const rows = (f: ReturnType<typeof frame>) =>
  f.text
    .split('\n')
    .filter((s) => s.startsWith('{"id":'))
    .map((s) => JSON.parse(s))
const high = (i: Item): Keep => ({ id: i.id, priority: 'high' })
test('seen tool output threshold is inclusive and independent of high priority', () => {
  const items = [tool(1, largeResultChars), tool(2, largeResultChars + 1)]
  const f = get(items, items.map(high))
  assert.equal(rows(f)[0].body, items[0].body)
  assert.equal(rows(f)[1].preview, true)
  assert.ok(rows(f)[1].body.length <= previewChars)
  assert.ok(!f.text.includes('MIDDLE-2'))
  assert.ok(f.execution?.includes('read ok preview w1:t2'))
})
test('only the requested tool is expanded, regardless of duplicate id or order', () => {
  const items = [tool(1), tool(2), tool(3)]
  const full: Keep = { ...high(items[1]), priority: 'low', mode: 'full' }
  for (const keep of [
    [...items.map(high), full],
    [full, ...items.map(high)],
  ]) {
    const f = get(items, keep)
    assert.equal(rows(f).length, 3)
    assert.deepEqual(f.previews, ['w1:t1', 'w1:t3'])
    assert.equal(rows(f).find((r) => r.id === full.id).body, items[1].body)
    assert.ok(f.execution?.includes('read ok full w1:t2'))
  }
})
test('unread results bypass automatic shortening even if also selected', () => {
  const items = [tool(1), tool(2)]
  const f = get(items, items.map(high), 131072, [items[1]])
  assert.equal(rows(f)[0].body, items[1].body)
  assert.deepEqual(f.previews, ['w1:t1'])
  assert.ok(f.execution?.includes('read ok full w1:t2'))
})
test('an explicit full request is bounded and its preview can still be recovered', () => {
  const old = tool(1)
  old.body = '头\\\n中"'.repeat(8500)
  const f = get([old], [{ ...high(old), mode: 'full' }], 2200)
  const a = rows(f)[0]
  assert.equal(a.id, old.id)
  assert.ok(a.preview && a.body.includes('[…]'))
  assert.ok(f.initial <= 2200)
  assert.ok(f.execution?.includes('read ok preview w1:t1'))
})
test('automatic previews do not affect notes, assistant records or the active request', () => {
  const assistant = { ...tool(1), kind: 'assistant' as const }
  const user = { ...tool(2), kind: 'user' as const }
  const note = {
    id: 'n1',
    version: 1,
    title: 'notes',
    content: tool(3).body,
    priority: 'high' as const,
    references: [],
    archived: false,
  }
  const f = frame({
    fixed: 100,
    limit: 131072,
    users: [user],
    notes: [note],
    recent: [assistant],
    win: 2,
    lookup: () => undefined,
    cost: (s) => Buffer.byteLength(s),
  })
  assert.deepEqual(f.previews, [])
  assert.ok(f.text.includes(user.body))
  assert.deepEqual(
    rows(f).map((r) => r.body),
    [note.content, assistant.body],
  )
})
test('a history pointer without an excerpt has history_only coverage', () => {
  const a = { ...tool(1), body: '汉'.repeat(9000) }
  const f = get([a], [high(a)], 940)
  assert.equal(rows(f)[0].body, '[read_history]')
  assert.ok(f.execution?.includes('read ok history_only ' + a.id))
  assert.ok(f.initial <= 940)
})
test('five high priority reads fit as small previews, an explicit full request can still fit', () => {
  const items = Array.from({ length: 5 }, (_, i) => tool(i + 1, 45438))
  const keep = items.map(high)
  const preview = get(items, keep)
  assert.equal(preview.previews.length, 5)
  assert.ok(rows(preview).every((r) => r.body.length <= previewChars))
  keep[2].mode = 'full'
  const mixed = get(items, keep)
  assert.equal(mixed.previews.length, 4)
  assert.equal(rows(mixed)[2].body, items[2].body)
  assert.ok(mixed.initial <= 131072)
})
