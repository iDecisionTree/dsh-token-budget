/** Integration check for a mixed new_context.keep request. Only the two synthetic inputs can be read. */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { bootFixture } from '../../scripts/harness.mjs'
import { scenario, parse } from '../tasks.mjs'
import { getText } from '../v2/freeze.mjs'
import { log, read, live, measure, spend } from './ledger.mjs'
const code = createHash('sha256')
  .update(readFileSync(new URL('../../lib/agent.js', import.meta.url)))
  .digest('hex')
assert.ok(live && read('requests.jsonl').every((r) => r.experiment !== 'explicit'))
assert.ok(
  spend() + read('incomplete.jsonl').length * 0.541 < 9.18,
  'Leave a conservative margin for this check',
)
const { ctx, work, start } = await bootFixture({ live, contextWindow: 524288 })
const a = scenario('A'),
  files = a.stages[5].files.slice(0, 2)
const paths = files.map((f) => resolve(work, f))
files.forEach((name, i) => writeFileSync(paths[i], a.files[name]))
const prompt =
  '只做一次两份日志的交接测试。第一步并行 read 工作目录 A5-1.log、A5-2.log，只传 file_path。第二步单独调用一次 new_context，将两份读取结果的真实引用都放在 keep，priority 均为 high。第一份不填 mode，第二份必须明确 mode 为 full。交接中只说明步骤，禁止记录任何日志字段值。换窗后不要再次换窗，不要重新读文件。由第二份全文和第一份的历史检索（search_history 或 read_history）找出两份中 mode=prod 且 state=done 且 key 分别为 MAPLE-5-1 和 MAPLE-5-2 的 lag。仅回复 JSON {"lags":[第一个值,第二个值]}。'
let handle,
  n = 0,
  timer
const close = measure(ctx, (opts) => {
  assert.ok(
    ++n <= 8 &&
      !opts.purpose &&
      opts.model === 'deepseek-flash' &&
      opts.provider === 'deepseek-official',
  )
  return { experiment: 'explicit', key: 'mixed', arm: 'v014-384', n, stage: 'mixed' }
})
try {
  const used = new Set()
  ctx.on(
    'tools/pre-execute',
    async (call, next) => {
      if (call.name === 'read' && !call.host && typeof call.arguments?.file_path === 'string') {
        const file = resolve(work, call.arguments.file_path)
        if (paths.includes(file) && !used.has(file)) {
          used.add(file)
          return next()
        }
      }
      if (call.name === 'new_context' && !used.has('new_context')) {
        used.add('new_context')
        return next()
      }
      if (['read_history', 'search_history'].includes(call.name)) return next()
      return {
        kind: 'deny',
        reason: 'Only the two fixture reads, one transfer and history lookup are available.',
      }
    },
    { prepend: true },
  )
  handle = await start('token-budget', 'deepseek-official')
  const agent = handle.agent
  timer = setTimeout(() => agent.cancel({ kind: 'user' }), 180000)
  agent.followup(createUserMessage({ source: { kind: 'user' }, content: [plain(prompt)] }))
  await agent.whenIdle()
  const events = await agent.session.readEvents()
  const cp = events.find((e) => e.type === 'compaction/summary')
  const raw = events.find((e) => e.type === 'tool/result' && e.data.meta?.tokenBudget?.transfer)?.data
    .meta.tokenBudget.transfer
  const db = ctx.tokenBudget.history(agent.session)
  await db.sync(agent.session)
  const entries = (cp?.data.summary[0].text ?? '')
    .split('\n')
    .filter((s) => s.startsWith('{"id":'))
    .map((s) => JSON.parse(s))
  const detail = files.map((f) => {
    const k = raw?.keep.find((k) => db.find(k.id)?.body?.includes(a.targets[f]))
    const r = entries.find((r) => r.id === k?.id)
    return {
      mode: k?.mode ?? 'auto',
      priority: k?.priority,
      full: !!r && !r.preview,
      chars: r?.body.length ?? 0,
      visible: !!r?.body.includes(a.targets[f]),
    }
  })
  const actual = parse(getText(events.findLast((e) => e.type === 'assistant/message').data.message), {
    lags: [0, 0],
  }).lags
  const expected = files.map((f) => Number(a.targets[f].match(/lag=(\d+)/)[1]))
  const row = {
    code,
    n,
    detail,
    actual,
    expected,
    ended: events.findLast((e) => e.type === 'turn/end')?.data.reason.kind,
  }
  log('mixed.jsonl', row)
  console.log(JSON.stringify(row))
} finally {
  clearTimeout(timer)
  close()
  await handle?.dispose()
  await ctx.fiber.dispose()
}
function plain(text) {
  return { type: 'text', text }
}
