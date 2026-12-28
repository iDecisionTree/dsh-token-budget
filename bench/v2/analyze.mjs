import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { analyze } from './score.mjs'
import { read, root, price } from './ledger.mjs'
import { repository } from './repository.mjs'

const partial = process.argv.includes('--partial'),
  collect = process.argv.includes('--collect')
const out = collect ? join(root, 'export') : fileURLToPath(new URL('./results/', import.meta.url))
function load() {
  const records = Object.fromEntries(
    ['setup', 'stages', 'first', 'requests', 'incomplete', 'answers', 'code', 'verified'].map((k) => [
      k,
      read(k + '.jsonl'),
    ]),
  )
  if (!partial || records.code.length) {
    const { digest, revision, meta, stages } = repository()
    records.manifest = { digest, revision, meta, stages }
  }
  return records
}
const data = partial || collect ? load() : JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'))
const result = analyze(data, partial)
console.log(JSON.stringify(result, null, 2))
if (!partial) {
  const text = JSON.stringify(data)
  assert.ok(
    !/sk-[a-z0-9]{10}|api_key|[a-z]:[\\/]|\.scratch|sessionId|[a-z0-9]{8}-(?:[a-z0-9]{4}-){3}[a-z0-9]{12}/i.test(
      text,
    ),
    'Unexpected private identifier',
  )
  mkdirSync(out, { recursive: true })
  if (collect) writeFileSync(join(out, 'evidence.json'), text + '\n')
  writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 2) + '\n')
  const csv = (name, rows) => {
    const heads = Object.keys(rows[0])
    const fmt = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
    writeFileSync(
      join(out, name),
      [heads.join(','), ...rows.map((r) => heads.map((k) => fmt(r[k])).join(','))].join('\n') + '\n',
    )
  }
  csv(
    'requests.csv',
    [...data.requests, ...data.incomplete]
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((r) => ({
        experiment: r.experiment,
        key: r.key,
        arm: r.arm,
        attempt: r.attempt ?? 1,
        stage: r.stage,
        n: r.n,
        at_utc: r.at,
        purpose: r.purpose,
        input: r.input,
        hit: r.hit,
        miss: r.miss,
        output: r.output,
        cap: r.cap,
        hit_pct: r.input ? ((100 * r.hit) / r.input).toFixed(3) : null,
        peak_cny: r.input ? price(r).toFixed(7) : null,
        tools: r.tools?.join('|'),
        first_ms: r.firstMs,
        ms: r.ms,
        status: r.status,
        finish: r.finish,
        retried: r.retried,
        network_code: r.networkCode,
      })),
  )
  csv(
    'review.csv',
    data.answers.map((r) => {
      const t = data.manifest.stages[r.section - 1]
      return {
        ...r,
        topic: t.name,
        expected: t.answer,
        expectedYes: t.yes,
        final: data.code.find((a) => a.arm === r.arm).flags[r.section - 1],
      }
    }),
  )
  csv('factorial.csv', data.first)
}
