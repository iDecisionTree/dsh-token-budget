/** Replay the historical pre-compaction surface into an isolated in-memory checkpoint sink. */
import { Session } from '@deepseek-ai/dsh-session-store'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { History } from '../../src/store.ts'
import { rebuild } from '../../src/window.ts'
import { defaults } from '../../src/policy.ts'
import { bootFixture } from '../../scripts/harness.mjs'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { getText } from '../v2/freeze.mjs'
import { root } from './ledger.mjs'
const hash = (s) => createHash('sha256').update(s).digest('hex')
const evidence = JSON.parse(readFileSync(new URL('../v2/results/evidence.json', import.meta.url)))
const known = evidence.code.find((r) => r.arm === 'candidate')
const sid = process.env.DSH_BENCH_SESSION,
  fixture = process.env.DSH_BENCH_FIXTURE
assert.match(sid, /^[a-f0-9-]{36}$/)
assert.match(fixture, /^test-\w{6}$/)
globalThis.fetch = async () => {
  throw Error('Offline only')
}
const { ctx, start } = await bootFixture({ fixture, contextWindow: 524288 })
const handle = await start('token-budget', 'deepseek-official', sid)
try {
  const parent = handle.agent.session,
    original = await parent.readEvents()
  const at = known.summary.find((r) => r.type === 'fallback').seq
  const snapshot = original.slice(0, at - 1)
  const expected = original[at].data
  assert.equal(original[at - 1].type, 'compaction/start')
  assert.equal(snapshot.at(-1).type, 'step/end')
  const users = snapshot.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
  assert.equal(users.length, 1)
  assert.equal(hash(getText(users[0].data)), known.promptHash)
  const detached = Session.fromData(
    new ArraySessionData(
      { header: parent.header, events: [...snapshot], inheritedEventCount: 0 },
      ctx.sessionData,
    ),
    { mode: 'restore', projections: ctx.sessions.messageProjections },
  )
  const measured = ctx.tokenMeter.measure(detached)
  const result = []
  for (const growth of [384, 448, 480]) {
    const events = [...snapshot]
    const h = new History(':memory:', 'offline')
    try {
      const session = {
        get seq() {
          return events.length
        },
        readEvents: async (a, b) => events.slice(a, b),
        requestHeader: () => detached.requestHeader(),
        requestContext: () => ({ contextWindow: 524288 }),
        append(batch) {
          for (const [type, data] of batch) events.push({ type, data, seq: events.length })
        },
      }
      const meter = {
        measure: () => measured,
        estimateMessage: (m) => ctx.tokenMeter.estimateMessage(m),
      }
      const out = await rebuild({
        history: h,
        agent: { session },
        meter,
        settings: { ...defaults, growth },
        continuing: true,
        signal: new AbortController().signal,
      })
      const summary = events[at].data
      assert.deepEqual(summary.shadowedSeqs, expected.shadowedSeqs)
      assert.ok(out && out.initial <= (512 - growth) * 1024)
      const header = summary.summary[0].text
      const records = header
        .split('\n')
        .filter((s) => s.startsWith('{"id":'))
        .map((s) => JSON.parse(s))
      const reads = records.filter((r) => r.name === 'read' && r.kind === 'tool_result')
      assert.equal(reads.length, 6)
      assert.equal(new Set(reads.map((r) => r.id)).size, 6)
      for (const r of reads) {
        const source = h.find(r.id)
        assert.ok(source)
        if (!r.preview) assert.ok(source.body === r.body)
      }
      const covered = reads.filter((r) => !r.preview).length
      assert.ok(header.includes(evidence.manifest.stages[10].question))
      if (growth === 384) {
        assert.equal(covered, 6)
        assert.ok(header.includes('fn ' + evidence.manifest.stages[10].answer + '('))
      } else assert.ok(covered < 6)
      result.push({
        growth,
        limit: (512 - growth) * 1024,
        estimatedInput: out.initial,
        before: measured.totalTokens,
        complete: covered,
        preview: 6 - covered,
        verifiedRefs: 6,
        question: true,
        hash: hash(header),
        records: reads.map((r) => ({ id: r.id, preview: r.preview, chars: r.body.length })),
      })
    } finally {
      h.close()
    }
  }
  console.log(result.map(({ records, hash, ...s }) => s))
  writeFileSync(join(root, 'boundary.json'), JSON.stringify(result, null, 2) + '\n')
} finally {
  await handle.dispose()
  await ctx.fiber.dispose()
}
