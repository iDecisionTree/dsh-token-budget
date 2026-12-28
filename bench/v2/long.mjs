import assert from 'node:assert/strict'
import { basename, resolve } from 'node:path'
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { bootFixture } from '../../scripts/harness.mjs'
import { scenario, grade, parse } from '../tasks.mjs'
import { getText } from './freeze.mjs'
import { retention, release, checkBuild, tag, statusSummary } from '../v4/arm.mjs'
const growthFlag = process.argv.find((s) => s.startsWith('--growth='))
if (release) assert.ok(growthFlag)
const growth = growthFlag ? Number(growthFlag.slice(9)) : 384
assert.ok([256, 320, 384].includes(growth))
const { read, log, measure, live, spend } = await import(
  retention
    ? '../v5/ledger.mjs'
    : release
      ? '../v4/ledger.mjs'
      : growthFlag
        ? '../v3/ledger.mjs'
        : './ledger.mjs'
)

const key = process.argv[2]
const attempt = Number(process.argv.slice(3).find((a) => !a.startsWith('--')) ?? 1)
assert.ok([1, 2].includes(attempt))
assert.match(key, /^[ABC]$/)
const task = scenario(key)
const experiment = 'regression'
const model = 'deepseek-flash',
  provider = 'deepseek-official'
const memory = new Set([
  'new_context',
  'budget_status',
  'search_history',
  'read_history',
  'read_notes',
  'write_note',
])
const config = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
const code = createHash('sha256')
  .update(readFileSync(new URL('../../lib/agent.js', import.meta.url)))
  .digest('hex')
if (release) checkBuild(code)
if (!live) {
  console.log(key, task.digest, task.stages.length, code)
  process.exit(0)
}
const { ctx, work, start } = await bootFixture({
  live,
  contextWindow: 524288,
  settings: growthFlag ? { growth } : undefined,
})
let handle,
  stage,
  turn,
  n,
  arm,
  actions,
  stopped = false
const files = new Set(Object.keys(task.files).map((f) => resolve(work, f)))
const releaseTransport = measure(ctx, (opts) => {
  if (
    stopped ||
    ++turn > 10 ||
    ++n > 42 ||
    opts.model !== model ||
    opts.provider !== provider ||
    (opts.purpose && opts.purpose !== 'compaction')
  )
    throw Error('Experiment boundary')
  return { experiment, key, arm, attempt, stage: stage.id, n, turn }
})
try {
  assert.equal((await ctx.llm.resolveModelInfo(provider, model)).context.contextWindow, 524288)
  const settings = ctx.tokenBudget.settings()
  assert.deepEqual([settings.total, settings.growth, settings.margin], [512, growth, 32])
  for (const [name, s] of Object.entries(task.files)) {
    assert.equal(name, basename(name))
    assert.ok(Buffer.byteLength(s) < 50000)
    writeFileSync(resolve(work, name), s)
  }
  ctx.on(
    'tools/pre-execute',
    async (call, next) => {
      const path = call.arguments?.file_path
      if (
        call.name === 'read' &&
        stage.files.length &&
        typeof path === 'string' &&
        files.has(resolve(work, path)) &&
        !call.host
      ) {
        actions.push(basename(path))
        return next()
      }
      if (memory.has(call.name)) {
        actions.push(call.name)
        return next()
      }
      actions.push('deny')
      return {
        kind: 'deny',
        reason: 'Only the benchmark files and current session memory are available.',
      }
    },
    { prepend: true },
  )
  for (arm of growthFlag
    ? [release ? tag(growth) : 'g' + growth]
    : key === 'B'
      ? ['candidate', 'standard']
      : ['standard', 'candidate']) {
    const preset = arm === 'standard' ? 'standard' : 'token-budget'
    const done = read('stages.jsonl').filter(
      (r) => r.key === key && r.arm === arm && (r.attempt ?? 1) === attempt,
    )
    if (
      read('stages.jsonl').some(
        (r) => r.key === key && r.arm === arm && r.stage === 'review' && r.ended === 'completed',
      )
    )
      continue
    assert.ok(
      !done.length &&
        !read('requests.jsonl').some(
          (r) => r.key === key && r.arm === arm && (r.attempt ?? 1) === attempt,
        ),
      'Existing partial run',
    )
    assert.ok(spend() < (release ? 9.1 : 17.25), 'Budget too low to start a run')
    n = 0
    handle = await start(preset, provider)
    const agent = handle.agent
    if (release) log('sources.jsonl', { key, arm, work: basename(work), id: agent.session.id })
    assert.equal(!!ctx.tools.get('new_context', agent), arm !== 'standard')
    log('setup.jsonl', {
      attempt,
      key,
      arm,
      preset,
      version: config.version,
      code,
      contextWindow: 524288,
      digest: task.digest,
      settings: arm !== 'standard' ? settings : null,
    })
    let offset = agent.session.seq
    for (stage of task.stages) {
      turn = 0
      actions = []
      const begin = performance.now()
      const timer = setTimeout(() => {
        stopped = true
        agent.cancel({ kind: 'user' })
      }, 660000)
      try {
        agent.followup(
          createUserMessage({
            source: { kind: 'user' },
            content: [{ type: 'text', text: stage.prompt }],
          }),
        )
        await agent.whenIdle()
      } finally {
        clearTimeout(timer)
      }
      const ms = Math.round(performance.now() - begin)
      const rows = await agent.session.readEvents(offset)
      offset = agent.session.seq
      const answer = rows.findLast((e) => e.type === 'assistant/message')?.data.message
      const text = answer ? getText(answer) : ''
      const actual = parse(text, stage.expected),
        scores = grade(key, stage, actual)
      const results = rows.filter((e) => e.type === 'tool/result').map((e) => e.data.message)
      const evidence = stage.files.filter((name) =>
        results.some((m) => getText(m).includes(task.targets[name])),
      )
      const rotations = rows
        .filter((e) => e.type === 'compaction/summary')
        .map((e) => {
          const summary = getText({ content: e.data.summary })
          const local = e.data.provider === 'local'
          return {
            kind: local ? (summary.includes('Handoff: null') ? 'fallback' : 'handoff') : 'native',
            ...(release ? statusSummary(e.data.summary) : {}),
            currentBlock:
              local && e.data.summary.some((b) => b.type === 'text' && b.text === stage.prompt),
            currentQuote: local && summary.includes(JSON.stringify(stage.prompt)),
            ...(growthFlag
              ? { completeTargets: stage.files.filter((f) => summary.includes(task.targets[f])).length }
              : {}),
            openingReplaced: local && summary.includes(JSON.stringify(task.stages[0].prompt)),
          }
        })
      const ended = rows.findLast((e) => e.type === 'turn/end')?.data.reason?.kind
      const cap = agent.session.requestContext()?.contextWindow
      const result = {
        attempt,
        key,
        arm,
        stage: stage.id,
        cap,
        actions,
        evidence,
        errors: results.filter((m) => m.isError).length,
        rotations,
        ms,
        requests: turn,
        actual,
        scores,
        ended,
      }
      if (ended === 'error')
        console.log('DSH error', rows.findLast((e) => e.type === 'turn/end')?.data.reason?.error?.code)
      log('stages.jsonl', result)
      console.log(JSON.stringify(result))
      assert.ok(ended === 'completed' || ended === 'max-tokens', 'Incomplete turn')
      assert.equal(cap, 524288)
      if (stage !== task.stages.at(-1)) await new Promise((res) => setTimeout(res, 2000))
    }
    await handle.dispose()
    handle = undefined
  }
} finally {
  releaseTransport()
  await handle?.dispose()
  await ctx.fiber.dispose()
}
