import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rebuild, type Request } from '../src/window.ts'
import { defaults } from '../src/policy.ts'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'

function fixture(body = 'CURRENT-73') {
  const previous = { type: 'image', fileId: 'previous' }
  const latest = { type: 'file', fileId: 'current' }
  const text = (text: string) => ({ type: 'text', text })
  const user = (...content: unknown[]) => ({
    type: 'user/message',
    data: { source: { kind: 'user' }, content },
  })
  const log = [
    { type: 'system/message', data: { message: { content: [text('SYSTEM')] } } },
    user(text('PAST-1'), previous),
    { type: 'assistant/message', data: { message: { content: [text('DONE')] } } },
    { type: 'turn/start', data: { turn: 2 } },
    user(text(body), latest, text('AFTER-FILE')),
  ]
  let blocks: ContentBlock[] = []
  const items = [
    { id: 'w1:e1', seq: 1, body: 'PAST-1' },
    { id: 'w1:e4', seq: 4, body },
  ]
  const request = {
    agent: {
      session: {
        seq: 5,
        readEvents: async () => log,
        requestHeader: () => undefined,
        requestContext: () => ({ contextWindow: 524288 }),
        append: (batch: [string, { summary?: ContentBlock[] }][]) => {
          blocks = batch[1][1].summary!
        },
      },
    },
    history: {
      turn: 2,
      win: 1,
      users: () => items,
      sync: async () => {},
      byEvent: () => undefined,
      notes: () => [],
      find: (id: string) => items.find((i) => i.id === id),
    },
    settings: defaults,
    signal: new AbortController().signal,
    continuing: true,
    transfer: {
      handoff: { progress: 'TOOL-EVIDENCE', next_step: 'review' },
      keep: [{ id: 'w1:e4', priority: 'high' }],
    },
    meter: {
      measure: () => ({
        nodes: [0, 1, 2, 4].map((seq) => ({ seq, tokens: 50 })),
        surfaceTokens: 200,
        totalTokens: 200,
      }),
      estimateMessage: () => 50,
    },
  } as unknown as Request
  return { request, read: () => blocks, latest, previous }
}
test('single active copy with original attachment order, even if explicitly selected', async () => {
  const a = fixture()
  await rebuild(a.request)
  const [summary, ...rest] = a.read()
  assert.ok(
    summary.type === 'text' && summary.text.includes('PAST-1') && summary.text.includes('TOOL-EVIDENCE'),
  )
  assert.ok(!summary.text.includes('CURRENT-73'))
  assert.deepEqual(rest, [
    a.previous,
    { type: 'text', text: 'CURRENT-73' },
    a.latest,
    { type: 'text', text: 'AFTER-FILE' },
  ])
})
test('pending newer input and idle maintenance cannot reopen an earlier request', async () => {
  for (const change of [{ continuing: false }, { command: 'manual' }]) {
    const a = fixture()
    await rebuild({ ...a.request, ...change } as Request)
    const [summary, ...rest] = a.read()
    assert.ok(summary.type === 'text' && summary.text.includes('CURRENT-73'))
    assert.deepEqual(rest, [a.previous, a.latest])
  }
})
test('oversized active input fails before any surface replacement', async () => {
  const a = fixture('中'.repeat(135000))
  await assert.rejects(rebuild(a.request), /已保留原会话/)
  assert.equal(a.read().length, 0)
})
