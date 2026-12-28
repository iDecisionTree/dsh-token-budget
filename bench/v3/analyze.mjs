import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { read, root, price } from './ledger.mjs'
import { score } from './score.mjs'
const prior = JSON.parse(readFileSync(new URL('../v2/results/evidence.json', import.meta.url)))
const collect = process.argv.includes('--collect'),
  partial = process.argv.includes('--partial')
const out = collect ? join(root, 'export') : fileURLToPath(new URL('./results/', import.meta.url))
const data =
  collect || partial
    ? {
        ...Object.fromEntries(
          ['code', 'answers', 'requests', 'incomplete', 'choices', 'snapshot', 'setup', 'stages'].map(
            (k) => [k, read(k + '.jsonl')],
          ),
        ),
        boundary: JSON.parse(readFileSync(join(root, 'boundary.json'), 'utf8')),
      }
    : JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'))
const summary = score(data, prior)
console.log(JSON.stringify(summary, null, 2))
if (!partial) {
  const text = JSON.stringify(data)
  assert.ok(
    !/sk-[a-z0-9]{10}|api_key|[a-z]:[\\/]|\.scratch|sessionId|[a-z0-9]{8}-(?:[a-z0-9]{4}-){3}[a-z0-9]{12}/i.test(
      text,
    ),
  )
  mkdirSync(out, { recursive: true })
  const save = (name, s) => writeFileSync(join(out, name), s)
  if (collect) save('evidence.json', text + '\n')
  save('summary.json', JSON.stringify(summary, null, 2) + '\n')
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
    [...data.requests, ...data.incomplete]
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((r) => ({
        experiment: r.experiment,
        key: r.key,
        arm: r.arm,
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
        checkpoint: r.checkpoint,
        first_ms: r.firstMs,
        ms: r.ms,
        status: r.status,
        finish: r.finish,
        retried: r.retried,
        network_code: r.networkCode,
      })),
  )
  csv(
    'windows.csv',
    Object.entries(summary.repository).flatMap(([arm, m]) => m.windows.map((w) => ({ arm, ...w }))),
  )
  csv(
    'choices.csv',
    data.choices.map((c) => ({
      ...c,
      actions: data.requests
        .find((r) => r.experiment === 'unread' && r.arm === c.arm && r.stage === c.stage)
        ?.tools?.join('|'),
    })),
  )
  csv('answers.csv', data.answers)
  const template = new URL('./trace.template.html', import.meta.url)
  if (existsSync(template)) {
    const calls = data.requests
      .filter((r) => r.experiment === 'repository')
      .map((r) => [r.arm, r.n, r.stage, r.input, r.hit, r.output, r.ms])
    const body = JSON.stringify({ calls, stats: summary.repository }).replaceAll('<', '\\u003c')
    save(
      'trace.html',
      readFileSync(template, 'utf8').replace('<!--DATA-->', () => body),
    )
  }
}
