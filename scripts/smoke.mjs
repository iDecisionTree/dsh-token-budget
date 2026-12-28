import { bootFixture } from './harness.mjs'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
let i = 0
const calls = []
const usage = []
const reply = (text) => ({ type: 'text', text })
const tool = (name, data) => ({
  type: 'tool-call',
  name,
  id: 'tool_' + ++i,
  arguments: JSON.stringify(data),
})
const queue = [
  tool('write_note', {
    action: 'create',
    title: 'constraint',
    content: 'Use protocol CELADON-28',
    priority: 'high',
  }),
  tool('budget_status', {}),
  tool('new_context', { handoff: { progress: 'Finished analysis', next_step: 'Check the constraint' } }),
  tool('search_history', { query: 'CELADON-28', type: 'note' }),
  tool('read_notes', {}),
  reply('DONE'),
]
class LocalAdapter extends LlmAdapter {
  async resolveModel(provider, id) {
    return { provider, id, name: id, context: { contextWindow: 1048576 }, defaultMaxTokens: 4096 }
  }
  async *stream(options) {
    calls.push(options)
    const item = options.purpose === 'compaction' ? reply('Synthetic summary') : queue.shift()
    const block = typeof item === 'function' ? await item() : item
    if (!block) throw Error('Unexpected model call')
    for (const [index, b] of [block].flat().entries()) {
      yield { type: 'block-start', index, blockType: b.type }
      if (b.type === 'text') yield { type: 'text-delta', index, text: b.text }
      else yield { type: 'tool-call-delta', index, id: b.id, name: b.name, argumentsDelta: b.arguments }
      yield { type: 'block-end', index, block: b }
    }
    yield {
      type: 'usage',
      usage: { inputTokens: usage.shift() ?? 12000, outputTokens: 45, cacheReadTokens: 3000 },
    }
    yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } }
  }
}
const prompt = (text) => createUserMessage({ content: [reply(text)], source: { kind: 'user' } })
const { ctx, start } = await bootFixture()
let handle
try {
  ctx.llm.registerAdapter(['tb-fixture'], new LocalAdapter())
  assert.equal(ctx.tokenBudget.settings().growth, 384)
  handle = await start('standard')
  assert.equal(ctx.tools.get('new_context', handle.agent), undefined)
  assert.ok(ctx.commands.view(handle.agent).get('compact'))
  await handle.dispose()
  handle = await start()
  const agent = handle.agent
  for (const n of [
    'budget_status',
    'read_history',
    'search_history',
    'new_context',
    'write_note',
    'read_notes',
  ])
    assert.ok(ctx.tools.get(n, agent), n)
  console.log('Both presets loaded. Standard remains isolated.')
  const send = async (a, q) => {
    a.followup(prompt(q))
    await a.whenIdle()
    const events = await a.session.readEvents()
    const errors = events.filter((e) => e.type === 'tool/result' && e.data.message.isError)
    const done = events.findLast((e) => e.type === 'turn/end')
    if (errors.length || done?.data.reason.kind !== 'completed')
      console.log(
        'terminal',
        JSON.stringify(done?.data).slice(0, 800),
        errors.slice(0, 3).map((e) => e.data.message.content[0].text.slice(0, 500)),
      )
    assert.equal(errors.length, 0)
    assert.equal(done?.data.reason.kind, 'completed')
    return events
  }
  const log = await send(agent, 'Inspect the synthetic project. Remember protocol CELADON-28.')
  assert.equal(queue.length, 0)
  assert.ok(calls[3].messages.some((m) => JSON.stringify(m.content).includes('<tb-window')))
  assert.equal(calls.length, 6)
  assert.equal(log.filter((e) => e.type === 'compaction/end').length, 1)
  assert.ok(
    log
      .filter((e) => e.type === 'tool/result')
      .every((e) => e.data.message.content[0].text.startsWith('[ref:')),
  )
  console.log('Six-step turn, note, references, local handoff and search passed.')
  const sid = agent.session.id
  await handle.dispose()
  handle = await start('token-budget', 'tb-fixture', sid)
  const resumed = handle.agent
  const history = ctx.tokenBudget.history(resumed.session)
  await history.sync(resumed.session)
  assert.equal(history.win, 2)
  assert.equal(history.notes()[0].title, 'constraint')
  const command = (line) => ctx.commands.execute(resumed, line, [], AbortSignal.timeout(12000))
  queue.push(reply('payload '.repeat(450)))
  await send(resumed, 'Create enough ordinary history for idle maintenance')
  const local = await command('/new-context')
  assert.equal(local.result.kind, 'success', JSON.stringify(local))
  assert.equal(history.win, 3)
  const idleLog = await resumed.session.readEvents()
  const idleSummary = idleLog.findLast((e) => e.type === 'compaction/summary').data.summary
  assert.equal(idleSummary.length, 1)
  assert.ok(idleSummary[0].text.includes('Create enough ordinary history for idle maintenance'))
  queue.push(reply('second '.repeat(420)))
  await send(resumed, 'Check native compression')
  const native = await command('/compact')
  assert.equal(native.result.kind, 'success', JSON.stringify(native))
  assert.equal(calls.at(-1).purpose, 'compaction')
  console.log('Resume, idle /new-context and native /compact passed.')
  await history.sync(resumed.session)
  const before = history.win
  queue.push(
    async () => {
      const c = await command('/new-context')
      assert.equal(c.result.kind, 'success')
      assert.equal((await command('/new-context')).result.kind, 'success')
      return tool('budget_status', {})
    },
    tool('new_context', { handoff: { progress: 'manual request', next_step: 'finish' } }),
    reply('manual done'),
  )
  await send(resumed, 'Handle requested handoff at the safe step')
  assert.equal(history.win, before + 1)
  assert.ok(JSON.stringify(calls.at(-2).messages).includes('[Budget:handoff]'))
  assert.equal(queue.length, 0)
  console.log('Concurrent /new-context requests while running coalesced.')
  queue.push(
    async () => {
      await command('/new-context')
      return tool('budget_status', {})
    },
    tool('budget_status', {}),
    reply('fallback done'),
  )
  await send(resumed, 'Ignore the final handoff instruction for this recovery fixture')
  assert.equal(history.win, before + 2)
  assert.equal(calls.filter((c) => c.purpose === 'compaction').length, 1)
  console.log('Missed handoff recovered without a separate summary.')
  const newWin = history.win
  queue.push(async () => {
    await command('/new-context')
    return reply('final text during manual handoff '.repeat(400))
  }, reply('No transfer submitted'))
  await send(resumed, 'Test a running command during the final model response')
  assert.equal(history.win, newWin + 1)
  console.log('Final response during manual handoff: no extra task continuation.')
  await handle.dispose()
  handle = await start()
  const bulk = handle.agent
  const beforeCalls = calls.length
  usage.push(304 * 1024, 315 * 1024, 342 * 1024, 371 * 1024, 400 * 1024)
  queue.push(...Array.from({ length: 5 }, () => tool('budget_status', {})), reply('No repeat'))
  const stress = await send(bulk, 'Test the warning boundaries using simulated server usage only')
  const notices = stress
    .filter((e) => e.type === 'user/message' && e.data.source.kind === 'token-budget')
    .map((e) => e.data.content[0].text.split(']')[0].slice(8))
  assert.deepEqual(notices, ['start', 'notes', 'prepare', 'handoff'])
  assert.equal(stress.filter((e) => e.type === 'compaction/end').length, 1)
  assert.equal(calls.length - beforeCalls, 6)
  assert.ok(JSON.stringify(calls.at(-1).messages).includes('<tb-window'))
  console.log('Synthetic 400K pressure: both reminders, reserve and local forced reset passed.')
  const next = await ctx.agents.createFromData(
    await bulk.session.readonlyView().fork('tb-test-child', {
      at: bulk.session.seq - 1,
      meta: { cwd: process.cwd(), agentPreset: 'token-budget' },
    }),
    {
      agentOptions: { provider: 'tb-fixture', model: 'deepseek-flash' },
      setup: async (scope) => {
        await ctx.agentPresets.mount(scope, 'token-budget')
      },
    },
  )
  try {
    const branch = ctx.tokenBudget.history(next.agent.session)
    await branch.sync(next.agent.session)
    assert.equal(branch.win, 2)
    queue.push(
      tool('write_note', { action: 'create', title: 'fork', content: 'child only' }),
      reply('done'),
    )
    await send(next.agent, 'Update this branch only')
    await branch.sync(next.agent.session)
    assert.equal(branch.notes()[0].content, 'child only')
    assert.equal(ctx.tokenBudget.history(bulk.session).notes().length, 0)
    console.log('Real SessionData fork inherited window history, subsequent notes isolated.')
  } finally {
    await next.dispose()
  }
  const h = ctx.tokenBudget.history(bulk.session)
  queue.push(
    [tool('budget_status', {}), tool('read_notes', {}), tool('search_history', { query: 'warning' })],
    reply('batch done'),
  )
  const multi = await send(bulk, 'Inspect three in one step')
  await h.sync(bulk.session)
  const last = multi.filter((e) => e.type === 'tool/result').slice(-3)
  for (const e of last) {
    const key = e.data.message.content[0].text.match(/^\[ref:(w\d+:t\d+)\]/)[1]
    assert.equal(h.find(key).seq, e.seq)
  }
  assert.equal(new Set(last.map((e) => e.data.message.content[0].text)).size, 3)
  const startWindow = h.win
  queue.push(async () => {
    const result = await ctx.commands.execute(bulk, '/new-context', [], AbortSignal.timeout(10000))
    assert.equal(result.result.kind, 'success')
    bulk.cancel({ kind: 'user' })
    return reply('cancelled')
  })
  bulk.followup(prompt('Abort the pending handoff.'))
  await bulk.whenIdle()
  assert.equal(
    (await bulk.session.readEvents()).findLast((e) => e.type === 'turn/end').data.reason.kind,
    'aborted',
  )
  queue.push(reply('recovery'))
  await send(bulk, 'Resume after cancellation.')
  await h.sync(bulk.session)
  assert.equal(h.win, startWindow)
  assert.equal(queue.length, 0)
  console.log('Batch references and cancellation recovery passed.')
  // Run the actual dsh agent loop repeatedly. The new_context result is committed
  // before the swap; later windows must carry the original note and real reference.
  const anchor = h.search({ query: 'warning boundaries', type: 'user', limit: 1 })[0].id
  queue.push(
    tool('write_note', {
      action: 'create',
      title: 'Invariant',
      content: 'Boundary witness 1787',
      priority: 'high',
    }),
  )
  for (let j = 0; j < 12; j++) {
    queue.push(
      tool('new_context', {
        handoff: { progress: 'step ' + j, next_step: 'verify invariant' },
        keep: [{ id: anchor, priority: 'high' }],
      }),
    )
    queue.push(tool('read_history', { id: anchor }))
  }
  queue.push(reply('all windows checked'))
  const checkpointCount = h.win
  const log2 = await send(bulk, 'Do a dozen short context handoffs with a fixed user instruction')
  await h.sync(bulk.session)
  assert.equal(h.win - checkpointCount, 12)
  const checkpoints = log2.filter((e) => e.type === 'compaction/summary').slice(-12)
  assert.ok(checkpoints.every((e) => e.data.summary[0].text.includes('Boundary witness 1787')))
  assert.ok(checkpoints.every((e) => e.data.summary[0].text.length < 12000))
  assert.equal(h.find(anchor).kind, 'user')
  for (const e of checkpoints) {
    assert.equal(e.data.summary.length, 3)
    const receipts = e.data.summary[2].text
    assert.ok(receipts.startsWith('<tb-execution>'))
    assert.ok(/write_note ok history_only w\d+:t\d+/.test(receipts))
    assert.ok(!receipts.includes('new_context'))
    assert.ok(!receipts.includes('Boundary witness 1787'))
    assert.equal(
      e.data.summary[1].text,
      'Do a dozen short context handoffs with a fixed user instruction',
    )
    assert.ok(!e.data.summary[0].text.includes(e.data.summary[1].text))
    assert.ok(e.data.summary[0].text.includes('warning boundaries'))
  }
  assert.equal(queue.length, 0)
  console.log('12 consecutive dsh handoffs retained one note and the original request.')
  queue.push(
    tool('new_context', {
      handoff: { progress: 'prior work', next_step: 'follow the corrected user request' },
    }),
    reply('OK'),
  )
  const corrected = await send(bulk, 'Check only revised marker ICE-92')
  const lastWindow = corrected.findLast((e) => e.type === 'compaction/summary').data.summary
  assert.equal(lastWindow.at(-1).text, 'Check only revised marker ICE-92')
  assert.ok(lastWindow[0].text.includes('Do a dozen short context handoffs'))
  assert.ok(!lastWindow[0].text.includes('ICE-92'))
  assert.ok(!calls.at(-1).messages.some((m) => m.source.kind === 'user'))
  assert.equal(
    corrected.filter(
      (e) =>
        e.type === 'user/message' &&
        e.data.source.kind === 'user' &&
        e.data.content[0].text.includes('ICE-92'),
    ).length,
    1,
  )
  console.log('Opening question archived, latest instruction delivered exactly once.')
  // Use the native reader, actual tool schema and per-session history IDs.
  const files = ['sample-auto.log', 'sample-full.log']
  for (const [i, file] of files.entries())
    writeFileSync(
      file,
      'part-'.repeat(50).concat('\n').repeat(28) +
        'MIDDLE-' +
        i +
        '\n' +
        'tail-'.repeat(50).concat('\n').repeat(28),
    )
  let ids = []
  queue.push(
    files.map((file_path) => tool('read', { file_path })),
    async () => {
      await h.sync(bulk.session)
      const results = (await bulk.session.readEvents()).filter((e) => e.type === 'tool/result').slice(-2)
      ids = results.map((e) => h.byEvent(e.seq).id)
      return tool('new_context', {
        handoff: { progress: 'read two records', next_step: 'look up the first record' },
        keep: [
          { id: ids[0], priority: 'high' },
          { id: ids[1], priority: 'high', mode: 'full' },
        ],
      })
    },
    async () => {
      const doc = calls.at(-1).messages.find((m) => m.source.kind === 'compact-checkpoint')
      const records = doc.content[0].text
        .split('\n')
        .filter((line) => line.startsWith('{"id":'))
        .map((l) => JSON.parse(l))
      const [a, b] = ids.map((id) => records.find((r) => r.id === id))
      assert.ok(a.preview && !a.body.includes('MIDDLE-0'))
      assert.ok(!b.preview && b.body === h.find(b.id).body && b.body.includes('MIDDLE-1'))
      assert.ok(doc.content.at(-1).text.includes('read ok preview ' + a.id))
      assert.ok(doc.content.at(-1).text.includes('read ok full ' + b.id))
      const offset = h.find(a.id).body.indexOf('MIDDLE-0')
      assert.ok(offset > 0)
      return tool('read_history', { id: a.id, offset, length: 8 })
    },
    reply('checked'),
  )
  const resultLog = await send(bulk, 'Compare automatic and explicit retention for these two files.')
  const result = resultLog.findLast((e) => e.type === 'tool/result').data.message
  assert.ok(result.content.some((b) => b.type === 'text' && b.text.includes('MIDDLE-0')))
  assert.equal(queue.length, 0)
  console.log('Native reader, automatic preview, explicit full and exact history lookup passed.')
} finally {
  await handle?.dispose()
  await ctx.fiber.dispose()
}
