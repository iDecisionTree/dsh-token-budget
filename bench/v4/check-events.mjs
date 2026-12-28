import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { read, root } from './ledger.mjs'
import { getText } from '../v2/freeze.mjs'
import { scenario } from '../tasks.mjs'
import { bootFixture } from '../../scripts/harness.mjs'
globalThis.fetch = async () => {
  throw Error('Local event checks only')
}
const checks = []
for (const { arm, work, id, key = 'codex' } of read('sources.jsonl').filter((s) =>
  s.arm.startsWith('v013'),
)) {
  const { ctx, start } = await bootFixture({ fixture: work, contextWindow: 524288 })
  const h = await start('token-budget', 'deepseek-official', id)
  try {
    const events = await h.agent.session.readEvents()
    const inputs = events.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
    if (key === 'codex') {
      assert.equal(inputs.length, 1)
      assert.equal(
        createHash('sha256').update(getText(inputs[0].data)).digest('hex'),
        read('code.jsonl').find((c) => c.arm === arm).promptHash,
      )
    } else
      assert.deepEqual(
        inputs.map((u) => getText(u.data)),
        scenario(key).stages.map((s) => s.prompt),
      )
    const db = ctx.tokenBudget.history(h.agent.session)
    await db.sync(h.agent.session)
    for (const event of events.filter(
      (e) => e.type === 'compaction/summary' && e.data.provider === 'local',
    )) {
      const user = inputs.findLast((u) => u.seq < event.seq)
      const blocks = event.data.summary
      const status = blocks.filter((b) => b.type === 'text' && b.text.startsWith('<tb-execution>'))
      assert.ok(status.length <= 1)
      if (status.length) assert.equal(blocks.at(-1), status[0])
      const entries = blocks[0].text
        .split('\n')
        .filter((t) => t.startsWith('{"id":'))
        .map((t) => JSON.parse(t))
      const tokens = status[0]?.text.split('\n').slice(2, -2) ?? []
      const expected = events
        .slice(user.seq + 1, event.seq)
        .filter((e) => e.type === 'tool/result')
        .map((e) => db.byEvent(e.seq))
        .filter((r) => r.name !== 'new_context')
        .slice(-16)
      assert.deepEqual(
        tokens.map((l) => l.split(' ').at(-1)),
        expected.map((x) => x.id),
      )
      const counts = { full: 0, preview: 0, history_only: 0, errors: 0 }
      for (const token of tokens) {
        const [tool, result, coverage, ref] = token.split(' ')
        const r = db.find(ref)
        assert.ok(r && r.seq > user.seq && r.seq < event.seq && r.name === tool)
        const raw = events[r.seq]
        assert.equal(raw.type, 'tool/result')
        assert.equal(result, raw.data.message.isError ? 'error' : 'ok')
        if (result === 'error') counts.errors++
        const entry = entries.find((e) => e.id === ref)
        if (!entry || entry.body === '[read_history]') assert.equal(coverage, 'history_only')
        else if (entry.preview) assert.equal(coverage, 'preview')
        else {
          assert.equal(coverage, 'full')
          assert.ok(entry.body === r.body)
        }
        counts[coverage]++
      }
      checks.push({ arm, key, seq: event.seq, records: tokens.length, ...counts })
    }
  } finally {
    await h.dispose()
    await ctx.fiber.dispose()
  }
}
console.table(checks)
assert.ok(checks.length)
writeFileSync(join(root, 'checks.json'), JSON.stringify(checks, null, 2) + '\n')
