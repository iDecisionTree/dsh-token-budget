/** Replay exactly one choice after the archived forced handoff. Never execute model-proposed tools. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { bootFixture } from '../../scripts/harness.mjs'
import { audit, brief } from '../v2/repository.mjs'
import { read, log, live, measure } from './ledger.mjs'
import { getText } from '../v2/freeze.mjs'

const hash = (s) => createHash('sha256').update(s).digest('hex')
const prior = JSON.parse(readFileSync(new URL('../v2/results/evidence.json', import.meta.url)))
const known = prior.code.find((r) => r.arm === 'candidate')
const test = prior.manifest.stages[10]
const sid = process.env.DSH_BENCH_SESSION
const fixture = process.env.DSH_BENCH_FIXTURE
assert.match(sid, /^[a-f0-9-]{36}$/)
assert.match(fixture, /^test-\w{6}$/)
const offFetch = globalThis.fetch
if (!live)
  globalThis.fetch = async () => {
    throw Error('Offline verification')
  }
const { ctx, start } = await bootFixture({ fixture, live: true, contextWindow: 524288 })
const handle = await start('token-budget', 'deepseek-official', sid)
let release, position, seen
try {
  const session = handle.agent.session
  const rows = await session.readEvents()
  const users = rows.filter((r) => r.type === 'user/message' && r.data.source.kind === 'user')
  assert.equal(users.length, 1)
  assert.equal(hash(getText(users[0].data)), known.promptHash)
  const id = known.summary.find((r) => r.type === 'fallback').seq
  assert.equal(rows[id].type, 'compaction/summary')
  const before = rows.slice(0, id),
    after = rows.slice(id)
  const checkpoint = after.find(
    (e) => e.type === 'user/message' && e.data.source.kind === 'compact-checkpoint',
  ).data
  const request = after.find((e) => e.type === 'request/header')
  const { config, tools } = request.data.header
  assert.equal(config.provider, 'deepseek-official')
  assert.equal(config.model, 'deepseek-flash')
  assert.equal(config.maxTokens, 4096)
  const messages = rows.slice(id, request.seq).filter((e) => e.type === 'user/message')
  const system = rows.slice(0, request.seq).findLast((e) => e.type === 'system/message').data.message
  const history = ctx.tokenBudget.history(session)
  await history.sync(session)
  const readStart = before.findLast((e) => e.type === 'assistant/message')
  const previous = before.slice(0, readStart.seq).findLast((e) => e.type === 'tool/result')
  const briefItem = history.byEvent(previous.seq)
  assert.equal(briefItem.body, brief(test))
  const base = checkpoint.content[0].text
  assert.ok(!base.includes(test.answer) && !base.includes(test.question))
  const unread = before
    .slice(readStart.seq)
    .filter((e) => e.type === 'tool/result')
    .map((e) => history.byEvent(e.seq))
  assert.equal(unread.length, 6)
  assert.ok(unread.every((r) => r.name === 'read' && r.body.length > 3200))
  assert.ok(unread.some((r) => r.body.includes('fn ' + test.answer + '(')))
  const inst = base.split('\n')
  const idx = inst.findIndex((l) => l.startsWith('{"id":'))
  const records = inst.slice(idx, -1).map((s) => JSON.parse(s))
  assert.equal(records.filter((r) => r.preview).length, 6)
  const textFor = (arm) => {
    const full = arm === 'full' || arm === 'both'
    const prior = arm === 'brief' || arm === 'both'
    const copy = records.map((r) => {
      const src = unread.find((t) => t.id === r.id)
      return full && src ? { ...r, preview: false, body: src.body } : r
    })
    if (prior)
      copy.push({
        id: briefItem.id,
        kind: 'tool_result',
        name: briefItem.name,
        preview: false,
        body: briefItem.body,
      })
    const result = [...inst.slice(0, idx), ...copy.map((r) => JSON.stringify(r)), inst.at(-1)].join('\n')
    if (arm === 'preview') assert.equal(result, base)
    assert.equal(result.includes('fn ' + test.answer + '('), full)
    assert.equal(result.includes(test.question), prior)
    return result
  }
  const descriptor = {
    original: hash(base),
    toolCount: tools.length,
    chars: unread.map((r) => r.body.length),
    preview: records.filter((r) => r.preview).map((r) => r.body.length),
    input: config.model,
  }
  console.log(descriptor)
  if (live) {
    if (!read('snapshot.jsonl').length) log('snapshot.jsonl', descriptor)
    release = measure(ctx, () => position)
  } else
    globalThis.fetch = async (_, init) => {
      seen = JSON.parse(init.body)
      throw Error('Encoder check only')
    }
  const orders = [
    ['preview', 'full', 'both', 'brief'],
    ['full', 'brief', 'preview', 'both'],
    ['brief', 'both', 'full', 'preview'],
    ['both', 'preview', 'brief', 'full'],
  ]
  for (const [j, order] of orders.entries()) {
    for (const arm of order) {
      const stage = 'rep' + (j + 1)
      if (live && read('choices.jsonl').some((r) => r.arm === arm && r.stage === stage)) continue
      position = { experiment: 'unread', key: 'unit11', arm, stage }
      const text = textFor(arm)
      const opts = {
        ...config,
        tools,
        sessionId: session.id,
        signal: AbortSignal.timeout(100000),
        messages: [
          system,
          ...messages.map((e) =>
            e.data === checkpoint
              ? { ...checkpoint, content: [{ type: 'text', text }, ...checkpoint.content.slice(1)] }
              : e.data,
          ),
        ],
      }
      const blocks = []
      seen = null
      try {
        for await (const c of ctx.llm.stream(opts)) if (c.type === 'block-end') blocks.push(c.block)
      } catch (e) {
        if (live || !seen) throw e
      }
      if (!live) {
        assert.equal(seen.messages.length, 1)
        assert.ok(seen.messages[0].content.some((b) => b.text === text))
        assert.ok(seen.tools.some((t) => t.name === 'submit_review'))
        console.log(arm, Buffer.byteLength(text))
        continue
      }
      const calls = blocks.filter((b) => b.type === 'tool-call')
      const args = calls.map((c) => {
        try {
          return JSON.parse(c.arguments)
        } catch {
          return {}
        }
      })
      const valid = calls.findIndex((c, i) => c.name === 'submit_review' && args[i].section === 11)
      const correct =
        valid >= 0 && args[valid].symbol === audit[10][3] && args[valid].yes === audit[10][4]
      const r = {
        ...position,
        digest: hash(text),
        bytes: Buffer.byteLength(text),
        correct,
        submitted: valid >= 0,
        checksProgress: calls.some((c, i) => c.name === 'submit_review' && args[i].section === 0),
        reads: calls.filter((c) => c.name === 'read').length,
        history: calls.some((c) => ['read_history', 'search_history', 'read_notes'].includes(c.name)),
      }
      log('choices.jsonl', r)
      console.log(arm, r.correct, r.checksProgress, r.reads)
    }
    if (!live) break
  }
} finally {
  release?.()
  globalThis.fetch = offFetch
  await handle.dispose()
  await ctx.fiber.dispose()
}
