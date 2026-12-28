import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { kind, metrics, outcome, paths, verify } from './metrics.mjs'
import { scenario } from './tasks.mjs'
import { probe } from './probe.mjs'

const root = fileURLToPath(new URL('../.scratch/benchmark/', import.meta.url))
const published = fileURLToPath(new URL('./results/', import.meta.url))
const out = process.argv.includes('--collect') ? join(root, 'export') : published
const rows = (name) =>
  readFileSync(join(root, name + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
const presets = ['standard', 'token-budget']
const keys = ['A', 'B', 'C']
const modes = ['main', 'matched', 'probe0-12k', 'probe3-12k', 'probe5-12k']
function gather() {
  const requests = rows('requests')
  const runs = [],
    checks = []
  for (const key of keys) {
    checks.push(...JSON.parse(readFileSync(join(root, key + '-checks.json'), 'utf8')))
    for (const preset of presets) {
      for (const mode of ['main', 'recover', 'probe0', 'probe0-12k', 'probe3-12k', 'probe5-12k']) {
        const name = key + '-' + preset + (mode === 'main' ? '' : '-' + mode)
        if (!existsSync(join(root, name + '.jsonl'))) continue
        const [setup, ...stages] = rows(name)
        if (mode !== 'main' && !stages.length) continue
        runs.push({ ...setup, mode, stages })
      }
    }
  }
  const complete = requests.filter((r) =>
    runs.some((run) => run.key === r.key && run.mode === kind(r.stage) && run.preset === r.preset),
  )
  const result = { runs, requests: complete, checks }
  verify(result)
  if (!process.argv.includes('--partial')) assert.equal(complete.length, requests.length)
  return result
}
export function summarize(data, partial = false) {
  verify(data)
  const charts = {}
  const pairs = []
  for (const mode of modes) {
    if (partial && mode.startsWith('probe')) continue
    charts[mode] = {}
    for (const preset of presets) {
      const groups = keys.map((key) => paths(data, key, preset, mode))
      charts[mode][preset] = outcome(groups)
      for (const [i, g] of groups.entries()) {
        pairs.push({ mode, key: keys[i], preset, ...outcome([g]) })
      }
    }
  }
  const phases = {}
  for (const preset of presets) {
    const g = keys.map((key) => paths(data, key, preset))
    const reqs = g.map((u) => u.requests)
    const cut = reqs.map(
      (req) =>
        req.findIndex((r) => r.checkpoint || r.purpose === 'compaction') +
        (preset === 'standard' ? 1 : 0),
    )
    const phase = (i) => {
      const eventRows = reqs.flatMap((r, j) => (cut[j] > 0 && r[cut[j] + i] ? [r[cut[j] + i]] : []))
      return eventRows.length ? metrics(eventRows) : null
    }
    const review = metrics(reqs.flat().filter((r) => r.stage === 'review'))
    const matchedReview = metrics(
      keys.flatMap((key) =>
        paths(data, key, preset, 'matched').requests.filter((r) => r.stage.endsWith('review')),
      ),
    )
    phases[preset] = { transition: phase(-1), after: phase(0), review, matchedReview }
  }
  const budgets = Object.fromEntries(
    ['main', 'recover', 'probe'].map((m) => {
      const subset = data.requests.filter((r) => kind(r.stage).startsWith(m))
      return [m, subset.length ? metrics(subset) : null]
    }),
  )
  return { charts, pairs, phases, budgets, all: metrics(data.requests) }
}
const collect = process.argv.includes('--collect'),
  partial = process.argv.includes('--partial')
const data = collect || partial ? gather() : JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'))
const summary = summarize(data, partial)
console.log(
  JSON.stringify(
    { charts: summary.charts, phases: summary.phases, budgets: summary.budgets, all: summary.all },
    null,
    2,
  ),
)
if (!partial) {
  const text = JSON.stringify(data)
  assert.ok(
    !/sk-[a-z0-9]{10}|credentials|api_key|authorization|[a-z]:[\\/]|\.scratch|sessionId|[a-z0-9]{8}-(?:[a-z0-9]{4}-){3}[a-z0-9]{12}/i.test(
      text,
    ),
    'Unexpected identifier in evidence',
  )
  const save = (name, content) => writeFileSync(join(out, name), content)
  mkdirSync(out, { recursive: true })
  if (collect) save('evidence.json', text + '\n')
  save('summary.json', JSON.stringify(summary, null, 2) + '\n')
  const view = {
    day: new Date(Date.parse(data.requests[0].at) + 8 * 3600000)
      .toISOString()
      .slice(0, 10)
      .replaceAll('-', '.'),
  }
  for (const key of keys) {
    view[key] = { checks: data.checks.filter((r) => r.key === key) }
    for (const mode of ['main', 'matched']) {
      view[key][mode] = presets.map((preset) => {
        const path = paths(data, key, preset, mode)
        const { totalMs, files, picks, audit, input, hitPct, peakCny, output, miss } = outcome([path])
        const calls = path.requests.map((r) => ({
          id: r.stage,
          purpose: r.purpose,
          hit: r.hit,
          input: r.input,
          output: r.output,
          first: r.firstMs,
          ms: r.ms,
          tools: r.tools ?? [],
          cost: metrics([r]).peakCny,
        }))
        return { totalMs, files, picks, audit, input, hitPct, peakCny, output, miss, calls }
      })
    }
  }
  const template = readFileSync(new URL('./trace.template.html', import.meta.url), 'utf8')
  save('trace.html', template.replace('<!--PAYLOAD-->', JSON.stringify(view).replaceAll('<', '\\u003c')))
  const csv = (name, rs) => {
    const header = Object.keys(rs[0])
    const format = (value) => {
      const s = String(value ?? '')
      return /[,"\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s
    }
    save(
      name,
      [header.join(','), ...rs.map((r) => header.map((h) => format(r[h])).join(','))].join('\n') + '\n',
    )
  }
  csv(
    'requests.csv',
    data.requests.map((r) => ({
      case: r.key,
      preset: r.preset,
      run: kind(r.stage),
      request: r.n,
      stage: r.stage,
      purpose: r.purpose,
      time_utc: r.at,
      max_output: r.cap,
      input: r.input,
      cache_hit: r.hit,
      cache_miss: r.miss,
      cache_write: r.write,
      output: r.output,
      total: r.input + r.output,
      hit_pct: ((100 * r.hit) / r.input).toFixed(3),
      peak_cny: metrics([r]).peakCny,
      first_delta_ms: r.firstMs,
      elapsed_ms: r.ms,
      status: r.status,
      finish: r.finish,
      tools: (r.tools ?? []).join('|'),
      tb_checkpoint: r.checkpoint,
      visible_target_lines: r.visible.length,
    })),
  )
  csv(
    'stages.csv',
    data.runs.flatMap((run) =>
      run.stages.map((s) => {
        const task = scenario(run.key)
        const expected = run.mode.startsWith('probe')
          ? probe(run.key, run.cut).expected
          : task.stages.find((t) => t.id === s.id.replace('repeat-', '')).expected
        return {
          case: run.key,
          preset: run.preset,
          run: run.mode,
          stage: s.id,
          window: s.cap,
          ms: s.ms,
          requests: s.requests,
          tools: s.actions.join('|'),
          evidence: s.evidence.length,
          errors: s.errors,
          notices: s.notices.join('|'),
          rotation: s.rotations.map((r) => r.kind).join('|'),
          expected: JSON.stringify(expected),
          actual: JSON.stringify(s.actual),
          scores: JSON.stringify(s.scores),
        }
      }),
    ),
  )
}
