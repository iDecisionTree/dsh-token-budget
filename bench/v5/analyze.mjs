import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { read, root, price } from './ledger.mjs'
import { evaluate } from './score.mjs'

const collect = process.argv.includes('--collect')
const out = collect ? join(root, 'export') : fileURLToPath(new URL('./results/', import.meta.url))
const d = collect
  ? Object.fromEntries(
      ['requests', 'replay', 'incomplete', 'stages', 'answers', 'setup', 'code', 'mixed'].map((k) => [
        k,
        read(k + '.jsonl'),
      ]),
    )
  : JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'))
if (collect) d.checks = JSON.parse(readFileSync(join(root, 'checks.json'), 'utf8'))
const stats = evaluate(d)
console.log(
  stats.costs.known.calls,
  'receipts, estimated CNY',
  stats.costs.known.cny,
  'including provision',
  stats.costs.withReserve,
)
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
      attempt: r.attempt,
      n: r.n,
      at_utc: r.at,
      tariff: r.rate,
      purpose: r.purpose,
      input: r.input,
      hit: r.hit,
      miss: r.miss,
      write: r.write,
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
  'replay.csv',
  d.replay.map((r) => ({
    key: r.key,
    arm: r.arm,
    attempt: r.attempt,
    old_batch: r.old,
    visible: r.visible,
    first_input: d.requests.find(
      (t) => t.key === r.key && t.arm === r.arm && t.attempt === r.attempt && t.n === 1,
    ).input,
    calls: r.step,
    tools: r.actions.join('|'),
    ms: r.ms,
    matched: r.matched,
    success: r.success,
    actual: JSON.stringify(r.actual),
    source: r.source,
    digest: r.digest,
  })),
)
csv(
  'selection.csv',
  d.checks.map((r) => ({
    key: r.key,
    arm: r.arm,
    seq: r.seq,
    kind: r.kind,
    next: r.next,
    input: r.input,
    miss: r.miss,
    kept: r.kept,
    results: r.results
      .map((t) => [t.id, t.priority, t.mode, t.state, t.kept, t.size].join('/'))
      .join('|'),
    unread: r.unread.length,
    unread_full: r.unread.filter((t) => t.full).length,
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
