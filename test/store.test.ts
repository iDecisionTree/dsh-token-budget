import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { History, editNote } from '../src/store.ts'
import type { Session } from '@deepseek-ai/dsh-session'

function log() {
  const rows: unknown[] = []
  const push = (type: string, data: unknown) => rows.push({ seq: rows.length, type, data })
  const user = (text: string, kind = 'user') =>
    push('user/message', { content: [{ type: 'text', text }], source: { kind } })
  const tool = (name: string, value: string, note?: unknown) => {
    const callId = 'call' + rows.length
    push('tool/call', { callId, name, arguments: '{}' })
    push('tool/result', {
      message: { toolCallId: callId, content: [{ type: 'text', text: value }] },
      meta: note ? { tokenBudget: { version: 1, note } } : undefined,
    })
  }
  const snap = (n = rows.length) =>
    ({ seq: n, readEvents: async (a: number, b: number) => rows.slice(a, b) }) as unknown as Session
  return { push, user, tool, snap }
}
test('SQLite 全文索引、短中文、字面字符、精确引用、重启、Fork 及重建', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'tb-history-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const s = log()
  const n = editNote(
    { action: 'create', title: '约束', content: '数据库缓存不变', references: ['w1:t1'] },
    3,
  )
  s.user('测试输入')
  s.tool('bash', '[ref:w1:t1]\nTypeError: "unset" [错误] 中文字符')
  s.tool('write_note', 'ok', n)
  const cut = s.snap()
  const d = new History(root, 'source')
  await d.sync(cut)
  assert.equal(d.find('w1:t1')?.body, 'TypeError: "unset" [错误] 中文字符')
  assert.equal(d.search({ query: '中文字符' })[0].name, 'bash')
  assert.equal(d.search({ query: '"unset"' }).length, 1)
  assert.equal(d.search({ query: 'typeerror', type: 'tool_result' })[0].seq, 2)
  assert.equal(d.search({ query: '库缓' }).length, 1)
  assert.equal(d.search({ query: '" OR 1=1 --' }).length, 0)
  assert.equal(d.search({ query: 'typeerror', window: 2 }).length, 0)
  s.user('<tb-window base="4000">abc', 'compact-checkpoint')
  const updated = editNote({ action: 'update', content: '新结论' }, 10, n)
  s.tool('write_note', 'ok', updated)
  await Promise.all([d.sync(s.snap()), d.sync(s.snap())])
  assert.equal(d.win, 2)
  assert.equal(d.base, 4000)
  assert.equal(d.note(n.id)?.version, 2)
  assert.equal(d.find(n.id + ':v1')?.body, '约束\n数据库缓存不变')
  s.tool('write_note', 'archived', editNote({ action: 'archive' }, 11, updated))
  await d.sync(s.snap())
  assert.equal(d.notes().length, 0)
  assert.equal(d.notes(true)[0].version, 3)
  d.close()
  const again = new History(root, 'source')
  await again.sync(s.snap())
  assert.equal(again.note('n3')?.version, 3)
  again.close()
  writeFileSync(
    join(root, readdirSync(root).find((x) => x.endsWith('.sqlite'))!),
    'broken database test',
  )
  const repaired = new History(root, 'source')
  await repaired.sync(s.snap())
  assert.equal(repaired.search({ query: 'TypeError' }).length, 1)
  repaired.close()
  const fork = new History(root, 'child')
  await fork.sync(cut)
  assert.equal(fork.note('n3')?.version, 1)
  fork.close()
  const other = new History(root, 'other')
  await other.sync(log().snap())
  assert.equal(other.find('w1:t1'), undefined)
  other.close()
})
test('百万级历史和 20 次换窗后仍能按窗口找回记录', async (t) => {
  const d = new History(':memory:', 'stress')
  t.after(() => d.close())
  const s = log()
  for (let i = 1; i <= 20; i++) {
    for (let n = 0; n < 25; n++)
      s.tool('grep', 'event ' + i + '-' + n + ' ' + 'const value=31; '.repeat(1100))
    s.user('<tb-window base="4200">check', 'compact-checkpoint')
    await d.sync(s.snap())
  }
  assert.equal(d.win, 21)
  assert.equal(d.search({ window: 4, query: 'event 4-23 ' }).length, 1)
  assert.equal(d.search({ type: 'tool_result', limit: 2 }).length, 2)
  assert.equal(d.find('w1:t0')?.body.startsWith('event 1-0'), true)
})
