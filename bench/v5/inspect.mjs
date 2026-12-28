/** Recover keep decisions from the successful tool metadata, never from model prose. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { bootFixture } from '../../scripts/harness.mjs'
import { scenario } from '../tasks.mjs'
import { getText } from '../v2/freeze.mjs'
import { root, read } from './ledger.mjs'
const hash = (s) => createHash('sha256').update(s).digest('hex')
globalThis.fetch = async () => {
  throw Error('Offline only')
}
const checks = []
const requests = read('requests.jsonl')
for (const { arm, key = 'codex', id, work } of read('sources.jsonl')) {
  if (
    key === 'codex'
      ? !read('code.jsonl').some((r) => r.arm === arm)
      : !read('stages.jsonl').some(
          (r) => r.arm === arm && r.key === key && r.stage === 'review' && r.ended === 'completed',
        )
  )
    continue
  const { ctx, start } = await bootFixture({ fixture: work, contextWindow: 524288 })
  const h = await start('token-budget', 'deepseek-official', id)
  try {
    const session = h.agent.session,
      events = await session.readEvents()
    const users = events.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
    if (key === 'codex') {
      assert.equal(users.length, 1)
      assert.equal(
        hash(getText(users[0].data)),
        read('code.jsonl').find((r) => r.arm === arm).promptHash,
      )
    } else
      assert.deepEqual(
        users.map((e) => getText(e.data)),
        scenario(key).stages.map((t) => t.prompt),
      )
    const db = ctx.tokenBudget.history(session)
    await db.sync(session)
    const calls = requests.filter((r) => r.arm === arm && r.key === key && r.purpose === 'main')
    assert.equal(calls.length, events.filter((e) => e.type === 'assistant/message').length)
    for (const e of events.filter(
      (e) => e.type === 'compaction/summary' && e.data.provider === 'local',
    )) {
      const before = events.slice(0, e.seq)
      const header = e.data.summary[0].text
      const entries = header
        .split('\n')
        .filter((t) => t.startsWith('{"id":'))
        .map((s) => JSON.parse(s))
      const prior = before.findLast((t) => t.type === 'tool/result')
      const handoff = !header.includes('Handoff: null')
      const raw = handoff ? prior?.data.meta?.tokenBudget?.transfer : undefined
      assert.equal(Boolean(raw), handoff)
      const assistant = before.findLast((t) => t.type === 'assistant/message')
      const unseen = before
        .slice(assistant.seq)
        .filter((t) => t.type === 'tool/result')
        .map((t) => db.byEvent(t.seq))
        .filter((t) => t && t.name !== 'new_context')
      const results = []
      for (const k of raw?.keep ?? []) {
        const original = db.find(k.id)
        if (!original || original.kind !== 'tool_result') continue
        const r = entries.find((x) => x.id === original.id)
        const size = original.body.length
        const state = !r
          ? 'skipped'
          : !r.preview
            ? 'full'
            : r.body === '[read_history]'
              ? 'ref'
              : 'preview'
        const unread = unseen.some((t) => t.id === k.id)
        if (state === 'full') assert.ok(r.body === original.body)
        if (size > 8192 && arm.startsWith('v014') && k.mode !== 'full' && !unread)
          assert.notEqual(state, 'full')
        results.push({
          id: k.id,
          priority: k.priority,
          mode: k.mode ?? 'auto',
          unread,
          size,
          state,
          kept: r?.body.length ?? 0,
        })
      }
      const next = calls[before.filter((t) => t.type === 'assistant/message').length]
      assert.ok(next?.checkpoint)
      const row = {
        arm,
        key,
        seq: e.seq,
        kind: handoff ? 'model' : 'fallback',
        next: next.n,
        input: next.input,
        miss: next.miss,
        kept: raw?.keep?.length ?? 0,
        results,
        unread: unseen.map((t) => ({
          id: t.id,
          size: t.body.length,
          full: entries.some((c) => c.id === t.id && c.body === t.body),
        })),
      }
      console.log(
        arm,
        key,
        row.kind,
        row.input,
        row.miss,
        row.kept,
        results
          .filter((t) => t.size > 8192)
          .map((t) => t.mode + '/' + t.state)
          .join(','),
        row.unread.length,
      )
      checks.push(row)
    }
  } finally {
    await h.dispose()
    await ctx.fiber.dispose()
  }
}
writeFileSync(join(root, 'checks.json'), JSON.stringify(checks, null, 2) + '\n')
