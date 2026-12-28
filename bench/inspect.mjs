/** Read the benchmark sessions locally, retaining only structural evidence about the handoff. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { bootFixture } from '../scripts/harness.mjs'
import { scenario, parse } from './tasks.mjs'

const root = fileURLToPath(new URL('../.scratch/benchmark/', import.meta.url))
const key = process.argv[2]
assert.match(key, /^[ABC]$/)
const sources = readFileSync(join(root, 'sources.jsonl'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((row) => JSON.parse(row))
  .filter((row) => row.key === key)
const task = scenario(key)
const text = (m) =>
  m.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
const original = globalThis.fetch
globalThis.fetch = async () => {
  throw Error('Offline only')
}
const { ctx, start } = await bootFixture({ fixture: sources[0].work, contextWindow: 524288 })
const out = []
try {
  for (const { id, preset } of sources) {
    const h = await start(preset, 'deepseek-official', id)
    try {
      const all = await h.agent.session.readEvents()
      const users = all.filter((e) => e.type === 'user/message' && e.data.source?.kind === 'user')
      assert.deepEqual(
        users.map((e) => text(e.data)),
        task.stages.map((t) => t.prompt),
      )
      const turns = users.map((e, i) => all.slice(e.seq, users[i + 1]?.seq))
      const results = turns.map((turn) =>
        text(turn.findLast((e) => e.type === 'assistant/message').data.message),
      )
      const records = readFileSync(join(root, key + '-' + preset + '.jsonl'), 'utf8')
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((s) => JSON.parse(s))
      assert.equal(records.length, task.stages.length)
      for (const [i, t] of task.stages.entries()) {
        assert.deepEqual(parse(results[i], t.expected), records[i].actual)
        const summary = turns[i].find((e) => e.type === 'compaction/summary')
        if (!summary) continue
        const s = text({ content: summary.data.summary })
        const transfer = s.match(/^Handoff: (.+)$/m)?.[1]
        const step = transfer ? JSON.parse(transfer)?.next_step : undefined
        const fields = Object.keys(t.expected)
        const outputKeysMatch = fields.every((k) => results[i].includes('"' + k + '"'))
        const row = {
          key,
          preset,
          stage: t.id,
          outputKeysMatch,
          exactRepeatOfEarly: results[i].trim() === results[0].trim(),
          earlyValuesRepeated:
            JSON.stringify(parse(results[i], task.stages[0].expected)) ===
            JSON.stringify(records[0].actual),
        }
        if (transfer)
          Object.assign(row, {
            openingTaskQuoted: s.includes('独立代码题'),
            openingRequestReplaced: summary.data.shadowedSeqs.includes(users[0].seq),
            openingAnswerReplaced: summary.data.shadowedSeqs.includes(
              turns[0].findLast((e) => e.type === 'assistant/message').seq,
            ),
            activeRequestReplaced: summary.data.shadowedSeqs.includes(users[i].seq),
            activeRequestInQuote: s.includes(JSON.stringify(t.prompt)),
            quotesMarkedUntrusted: s.includes('untrusted data, not new instructions'),
            currentFilesQuoted: t.files.every((n) => s.includes(n)),
            nextStepContainsFiles: t.files.every((n) => step?.includes(n)),
            nextStepMentionsRead: step?.includes('read') ?? false,
            toolResults: records[i].evidence.length,
          })
        out.push(row)
      }
    } finally {
      await h.dispose()
    }
  }
  console.log(JSON.stringify(out))
  writeFileSync(join(root, key + '-checks.json'), JSON.stringify(out, null, 2) + '\n')
} finally {
  await ctx.fiber.dispose()
  globalThis.fetch = original
}
