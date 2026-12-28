import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { read, root, price } from './ledger.mjs'
import { evaluate } from './score.mjs'

const collect = process.argv.includes('--collect'),
  partial = process.argv.includes('--partial')
const out = collect ? join(root, 'export') : fileURLToPath(new URL('./results/', import.meta.url))
const prior = JSON.parse(readFileSync(new URL('../v3/results/evidence.json', import.meta.url), 'utf8'))
const d =
  partial || collect
    ? Object.fromEntries(
        ['requests', 'actions', 'incomplete', 'stages', 'answers', 'setup', 'code'].map((k) => [
          k,
          read(k + '.jsonl'),
        ]),
      )
    : JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'))
if (collect) d.checks = JSON.parse(readFileSync(join(root, 'checks.json'), 'utf8'))
const stats = evaluate(d, prior)
console.log(JSON.stringify(stats, null, 2))
if (!partial) {
  const text = JSON.stringify(d)
  assert.ok(
    !/sk-[a-z0-9]{10}|api_key|[a-z]:[\\/]|\.scratch|sessionId|[a-z0-9]{8}-(?:[a-z0-9]{4}-){3}[a-z0-9]{12}/i.test(
      text,
    ),
  )
  mkdirSync(out, { recursive: true })
  const save = (name, s) => writeFileSync(join(out, name), s)
  if (collect) save('evidence.json', text + '\n')
  save('summary.json', JSON.stringify(stats, null, 2) + '\n')
  const csv = (name, rows) => {
    const columns = Object.keys(rows[0])
    const fmt = (s) => '"' + String(s ?? '').replaceAll('"', '""') + '"'
    save(
      name,
      [columns.join(','), ...rows.map((r) => columns.map((k) => fmt(r[k])).join(','))].join('\n') + '\n',
    )
  }
  csv(
    'requests.csv',
    [...d.requests, ...d.incomplete]
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((r) => ({
        experiment: r.experiment,
        key: r.key,
        arm: r.arm,
        stage: r.stage,
        n: r.n,
        at_utc: r.at,
        tariff: r.rate,
        purpose: r.purpose,
        input: r.input,
        hit: r.hit,
        miss: r.miss,
        output: r.output,
        cap: r.cap,
        hit_pct: r.input ? ((100 * r.hit) / r.input).toFixed(3) : null,
        estimated_cny: r.input ? price(r).toFixed(7) : null,
        tools: r.tools?.join('|'),
        checkpoint: r.checkpoint,
        status_block: r.statusBlock,
        first_ms: r.firstMs,
        ms: r.ms,
        status: r.status,
        finish: r.finish,
        retried: r.retried,
        network_code: r.networkCode,
      })),
  )
  csv(
    'actions.csv',
    d.actions.map((a) => ({
      experiment: a.experiment,
      key: a.key,
      arm: a.arm,
      stage: a.stage,
      retained: a.retained,
      action: a.tools.join('|'),
      reads: a.reads,
      direct: a.direct,
      exact_refresh: a.exactRefresh,
      actual: JSON.stringify(a.actual),
      source: a.source,
      note: a.note,
    })),
  )
  csv(
    'turns.csv',
    d.stages.map((r) => ({
      key: r.key,
      arm: r.arm,
      stage: r.stage,
      attempt: r.attempt,
      ended: r.ended,
      ms: r.ms,
      requests: r.requests,
      reads: r.actions.filter((a) => a.endsWith('.log')).length,
      evidence: r.evidence.length,
      tools: r.actions.join('|'),
      kind: r.rotations.map((w) => w.kind).join('|'),
      receipts: r.rotations.flatMap((w) => w.statusLines).join('|'),
      actual: JSON.stringify(r.actual),
      scores: JSON.stringify(r.scores),
    })),
  )
  const template = new URL('./trace.template.html', import.meta.url)
  if (existsSync(template)) {
    const body = JSON.stringify({
      single: stats.single,
      sessions: stats.sessions,
      turns: d.stages
        .filter((s) => s.key === 'A')
        .map((s) => ({
          arm: s.arm,
          id: s.stage,
          calls: s.requests,
          reads: s.actions.filter((a) => a.endsWith('.log')).length,
          rotations: s.rotations.map((w) => ({ kind: w.kind, lines: w.statusLines.length })),
          ms: s.ms,
        })),
    }).replaceAll('<', '\\u003c')
    save(
      'trace.html',
      readFileSync(template, 'utf8').replace('<!--DATA-->', () => body),
    )
  }
}
