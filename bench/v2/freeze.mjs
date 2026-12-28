/** Derive the first post-handoff inference input from a verified prior benchmark, without dispatch. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bootFixture } from '../../scripts/harness.mjs'
import { makeFork } from '../probe.mjs'
import { scenario } from '../tasks.mjs'

const roots = fileURLToPath(new URL('../../.scratch/benchmark/sources.jsonl', import.meta.url))
const provider = 'deepseek-official',
  model = 'deepseek-flash'
export const getText = (m) =>
  m.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
function* fake(b) {
  yield { type: 'block-start', index: 0, blockType: b.type }
  if (b.type === 'tool-call')
    yield { type: 'tool-call-delta', index: 0, id: b.id, name: b.name, argumentsDelta: b.arguments }
  else yield { type: 'text-delta', index: 0, text: b.text }
  yield { type: 'block-end', index: 0, block: b }
  yield { type: 'usage', usage: { inputTokens: 370000, outputTokens: 500, cacheReadTokens: 1000 } }
  yield { type: 'finish', reason: { kind: b.type === 'text' ? 'stop' : 'tool-calls' } }
}
export async function freeze(key, cb) {
  const source = readFileSync(roots, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s))
    .find((s) => s.key === key && s.preset === 'token-budget')
  assert.ok(source)
  const task = scenario(key),
    stage = task.stages[5]
  const fixture = await bootFixture({ live: true, fixture: source.work, contextWindow: 524288 })
  const { ctx, start } = fixture
  let parent, child
  try {
    const info = await ctx.llm.resolveModelInfo(provider, model)
    assert.equal(info.context.contextWindow, 524288)
    parent = await start(source.preset, provider, source.id)
    const log = await parent.agent.session.readEvents()
    const user = log.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
    assert.deepEqual(
      user.map((e) => getText(e.data)),
      task.stages.map((s) => s.prompt),
    )
    const events = log.slice(user[5].seq, user[6].seq)
    const transfer = events
      .find((e) => e.type === 'assistant/message')
      .data.message.content.find((b) => b.type === 'tool-call' && b.name === 'new_context')
    assert.ok(transfer)
    const original = getText({
      content: events.find((e) => e.type === 'compaction/summary').data.summary,
    })
    const intro = getText(user[0].data)
    const oldAnswer = getText(
      log.slice(user[0].seq, user[1].seq).findLast((e) => e.type === 'assistant/message').data.message,
    )
    await parent.dispose()
    parent = null
    child = await makeFork({ ...fixture, provider, model, source, task, cut: 4 })
    let capture,
      step = 0
    ctx.on(
      'tools/pre-execute',
      async (call, next) =>
        call.name === 'new_context' ? next() : { kind: 'deny', reason: 'First-action experiment only' },
      { prepend: true },
    )
    const off = ctx.on(
      'llm/stream',
      async function* (options) {
        if (++step === 1)
          yield* fake({
            type: 'tool-call',
            id: 'bench_transfer',
            name: 'new_context',
            arguments: transfer.arguments,
          })
        else {
          assert.equal(step, 2)
          capture = { ...options }
          yield* fake({ type: 'text', text: 'end of offline capture' })
        }
      },
      { prepend: true },
    )
    const { agent } = child
    agent.followup(user[5].data)
    await agent.whenIdle()
    off()
    assert.equal(step, 2)
    const msgs = capture.messages
    const checkpoint = msgs.find((m) => m.source?.kind === 'compact-checkpoint')
    assert.ok(checkpoint)
    const normalize = (s) => s.replace(/base="\d+"/, 'base="N"').replaceAll(/w1:e\d+/g, 'w1:eN')
    // 0.1.1 now produces the combined treatment. Check its source blocks,
    // then restore the archived 0.1.0 checkpoint and opening for the four arms.
    if (msgs.some((m) => m.source.kind === 'user')) {
      assert.ok(normalize(getText(checkpoint)) === normalize(original), 'Mismatch in frozen handoff')
    } else {
      assert.ok(checkpoint.content.some((b) => b.type === 'text' && b.text === stage.prompt))
      assert.ok(getText(checkpoint).includes(JSON.stringify(intro)))
      assert.ok(getText(checkpoint).includes(original.match(/^Handoff: .+$/m)[0]))
    }
    capture.messages = msgs
      .filter((m) => m.source.kind !== 'user')
      .flatMap((m) =>
        m === checkpoint ? [user[0].data, { ...m, content: [{ type: 'text', text: original }] }] : [m],
      )
    delete capture.signal
    return await cb({
      ctx,
      capture,
      stage,
      task,
      oldAnswer,
      intro,
      openingId: 'w1:e' + user[0].seq,
      key,
      original,
    })
  } finally {
    await parent?.dispose()
    await child?.dispose()
    await ctx.fiber.dispose()
  }
}
