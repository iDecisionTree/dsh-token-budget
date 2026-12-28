/** Explicit opt-in. Run with synthetic content only, never ordinary user sessions. */
import { bootFixture } from './harness.mjs'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
if (!process.argv.includes('--use-api-credit'))
  throw Error('Requires --use-api-credit. This test consumes DeepSeek API credits.')
const counter = resolve('.scratch/live-count')
let attempts = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0
assert.ok(Number.isInteger(attempts) && attempts >= 0 && attempts < 12)
const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.origin !== 'https://api.deepseek.com' || !url.pathname.endsWith('/messages'))
    throw Error('Unexpected test endpoint')
  assert.ok(attempts < 12, 'Live test exhausted its 12-request allowance.')
  const body = JSON.parse(String(init?.body))
  assert.equal(body.model, 'deepseek-flash')
  assert.ok(body.max_tokens > 0 && body.max_tokens <= 4096)
  writeFileSync(counter, String(++attempts))
  console.log('Dispatch', attempts, 'deepseek-flash')
  return original(input, init)
}
const { ctx, start } = await bootFixture({
  live: true,
  settings: { total: 80, growth: 40, margin: 8, first: 75, second: 85 },
})
let handle, deadline
try {
  const info = await ctx.credentials.describe('DEEPSEEK_API_KEY')
  if (!info.configured) throw Error('DSH API route is not configured')
  const allowed = new Set([
    'write_note',
    'read_notes',
    'budget_status',
    'new_context',
    'search_history',
    'read_history',
  ])
  ctx.on(
    'tools/pre-execute',
    async (call, next) =>
      allowed.has(call.name)
        ? next()
        : { kind: 'deny', reason: 'Only memory tools are available in this synthetic test.' },
    { prepend: true },
  )
  let calls = 0
  const stats = []
  ctx.on(
    'llm/stream',
    async function* (opts, next) {
      if (
        ++calls > 12 ||
        opts.purpose ||
        opts.model !== 'deepseek-flash' ||
        opts.provider !== 'deepseek-official' ||
        opts.maxTokens > 4096
      )
        throw Error('Unexpected test request or exhausted budget')
      let usage, finish
      for await (const chunk of next()) {
        if (chunk.type === 'usage') usage = chunk.usage
        if (chunk.type === 'finish') finish = chunk.reason.kind
        yield chunk
      }
      stats.push({
        n: calls,
        hit: usage?.cacheReadTokens,
        miss: usage?.inputTokens,
        write: usage?.cacheWriteTokens,
        output: usage?.outputTokens,
        finish,
      })
      console.log(JSON.stringify(stats.at(-1)))
    },
    { prepend: true },
  )
  handle = await start('token-budget', 'deepseek-official')
  const { agent } = handle
  deadline = setTimeout(() => agent.cancel({ kind: 'user' }), 180000)
  const prompt = [
    '这是合成的记忆工具集成测试，不操作文件和网络。只执行以下步骤，每步单独调用工具，禁止任何其他工具。',
    '第一个窗口先用 write_note 创建一条高优先级笔记，标题为接口约束，正文包含校验码 ORCHID-392。然后调用 new_context 一次，把下一步写清楚。',
    '看到 tb-window 交接记录后已经在第二窗口。不要再写笔记或换窗。调用 read_notes 检查笔记，接着用 search_history 搜索第一个窗口的用户原文 ORCHID-392（type=user），用 read_history 读取该结果的精确 id。最后只回复 PASS ORCHID-392。',
  ].join('\n')
  agent.followup(
    createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] }),
  )
  await agent.whenIdle()
  const events = await agent.session.readEvents()
  const names = events.filter((e) => e.type === 'tool/call').map((e) => e.data.name)
  const results = events.filter((e) => e.type === 'tool/result')
  const end = events.findLast((e) => e.type === 'turn/end')?.data.reason
  const swaps = events.filter(
    (e) => e.type === 'compaction/summary' && e.data.provider === 'local',
  ).length
  const last = events
    .findLast((e) => e.type === 'assistant/message')
    ?.data.message.content.filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
  console.log(
    JSON.stringify({
      calls,
      attempts,
      names,
      swaps,
      errors: results.filter((e) => e.data.message.isError).length,
      ended: end?.kind,
      code: end?.error?.code,
      passed: last?.includes('PASS ORCHID-392'),
    }),
  )
  if (end?.kind !== 'completed') {
    const msg = end?.error?.message || ''
    console.log(
      'Failure classification:',
      msg.match(
        /HTTP \d+|TIMEOUT|timed out|ECONNRESET|fetch failed|unexpected test endpoint|network error|ERR_[A-Z_]+/gi,
      ),
    )
  }
  assert.equal(end?.kind, 'completed')
  assert.equal(swaps, 1)
  assert.ok(
    ['write_note', 'new_context', 'read_notes', 'search_history', 'read_history'].every((n) =>
      names.includes(n),
    ),
  )
  assert.ok(results.every((e) => !e.data.message.isError))
  assert.ok(
    results.at(-1).data.message.content.some((b) => b.type === 'text' && b.text.includes('ORCHID-392')),
  )
  assert.ok(last?.includes('PASS ORCHID-392'))
  console.log('Live test passed.')
} finally {
  if (deadline) clearTimeout(deadline)
  await handle?.dispose()
  await ctx.fiber.dispose()
  globalThis.fetch = original
}
