import { createHash } from 'node:crypto'
import { basename, resolve } from 'node:path'
import { writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { bootFixture } from '../../scripts/harness.mjs'
import { getText } from './freeze.mjs'
import { repository, brief } from './repository.mjs'
import { retention, release, checkBuild, tag, statusSummary } from '../v4/arm.mjs'
const trial = process.argv.find((s) => s.startsWith('--trial='))?.slice(8)
if (trial) assert.ok(['standard', 'v011', 'g256', 'g320', 'g384'].includes(trial))
if (release) assert.equal(trial, 'g384')
const growth = trial?.startsWith('g') ? Number(trial.slice(1)) : 384
const { measure, live, log, read } = await import(
  retention
    ? '../v5/ledger.mjs'
    : release
      ? '../v4/ledger.mjs'
      : trial
        ? '../v3/ledger.mjs'
        : './ledger.mjs'
)
import { parse } from '../tasks.mjs'
const task = repository()
const { files, stages } = task
const code = createHash('sha256')
  .update(readFileSync(new URL('../../lib/agent.js', import.meta.url)))
  .digest('hex')
const prior = JSON.parse(readFileSync(new URL('./results/evidence.json', import.meta.url)))
if (release) checkBuild(code)
if (trial) {
  assert.equal(task.digest, prior.manifest.digest)
  if (trial === 'v011') assert.equal(code, prior.code[0].code)
  if (trial.startsWith('g')) assert.notEqual(code, prior.code[0].code)
}
const { ctx, start, work } = await bootFixture({
  live,
  contextWindow: 524288,
  settings: trial ? { growth } : undefined,
})
const provider = 'deepseek-official',
  model = 'deepseek-flash'
const allowed = new Set(Object.keys(files).map((n) => resolve(work, n)))
const memory = new Set([
  'new_context',
  'read_history',
  'read_notes',
  'budget_status',
  'search_history',
  'write_note',
])
const string = { type: 'string' }
const prompt = task.prompt + ' 首先用 submit_review(section=0) 取得第一个模块的清单。'
let arm, n, rows, actions, handle, releaseTransport, deadline
function submit({ section, symbol, yes }) {
  const i = rows.length
  if (i < stages.length && section === i + 1 && typeof symbol === 'string' && typeof yes === 'boolean') {
    const current = stages[i]
    const name = /^[a-zA-Z0-9_:]{1,140}$/.test(symbol) ? symbol.split('::').at(-1) : ''
    const row = {
      arm,
      section,
      symbol: name,
      yes,
      n,
      symbolOk: name === current.answer,
      yesOk: yes === current.yes,
      reads: current.files.filter((f) => actions.includes(f)).length,
    }
    rows.push(row)
    if (live) log('answers.jsonl', row)
    console.log('Recorded', arm, section, row.symbolOk, row.yesOk, row.reads)
  }
  return { text: brief(stages[rows.length]) }
}
try {
  if (live) {
    assert.equal((await ctx.llm.resolveModelInfo(provider, model)).context.contextWindow, 524288)
    assert.deepEqual(ctx.tokenBudget.settings(), {
      total: 512,
      growth,
      margin: 32,
      first: 75,
      second: 85,
    })
  }
  for (const [name, body] of Object.entries(files)) {
    assert.ok(Buffer.byteLength(body) < 50000 && basename(name) === name)
    writeFileSync(resolve(work, name), body)
  }
  ctx.tools.register({
    name: 'submit_review',
    host: 'independent',
    description:
      'Record one module answer and return the next brief. Pass section=0 with no other fields to retrieve current progress. No solutions are revealed.',
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'integer', minimum: 0, maximum: 12 },
        symbol: string,
        yes: { type: 'boolean' },
      },
      required: ['section'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { text: string },
        required: ['text'],
        additionalProperties: false,
      },
      render: (_, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args) {
      return submit(args)
    },
  })
  ctx.on(
    'tools/pre-execute',
    async (call, next) => {
      const p = call.arguments?.file_path
      if (
        call.name === 'read' &&
        typeof p === 'string' &&
        allowed.has(resolve(work, p)) &&
        !call.host &&
        rows.length < stages.length
      ) {
        actions.push(basename(p))
        return next()
      }
      if (call.name === 'submit_review' || memory.has(call.name)) {
        actions.push(call.name)
        return next()
      }
      actions.push('deny')
      return {
        kind: 'deny',
        reason: 'Only the source volumes, submit_review, and session memory tools are available.',
      }
    },
    { prepend: true },
  )
  if (live) {
    releaseTransport = measure(ctx, (opts) => {
      assert.ok(
        ++n <= 65 &&
          opts.model === model &&
          opts.provider === provider &&
          (!opts.purpose || opts.purpose === 'compaction'),
      )
      return {
        experiment: 'repository',
        key: 'codex',
        arm,
        n,
        stage: rows.length < 12 ? 'unit' + (rows.length + 1) : 'final',
      }
    })
  } else {
    globalThis.fetch = async () => {
      throw Error('Offline preflight')
    }
    const { Offline } = await import('../offline.mjs')
    ctx.llm.registerAdapter(
      ['tb-fixture'],
      new Offline(() => ({ stage: { files: [], expected: {} }, turn: 1 })),
    )
    ctx.on(
      'llm/stream',
      async function* () {
        const i = ++n
        let blocks =
          i === 1
            ? [{ name: 'submit_review', args: { section: 0 } }]
            : i === 2
              ? stages[0].files.map((file_path) => ({ name: 'read', args: { file_path } }))
              : i === 3
                ? [
                    {
                      name: 'submit_review',
                      args: { section: 1, symbol: stages[0].answer, yes: stages[0].yes },
                    },
                  ]
                : [{}]
        for (const [index, b] of blocks.entries()) {
          const block = b.name
            ? {
                type: 'tool-call',
                name: b.name,
                id: 'chk_' + i + '_' + index,
                arguments: JSON.stringify(b.args),
              }
            : { type: 'text', text: 'DONE' }
          yield { type: 'block-start', index, blockType: block.type }
          yield b.name
            ? {
                type: 'tool-call-delta',
                index,
                id: block.id,
                name: b.name,
                argumentsDelta: block.arguments,
              }
            : { type: 'text-delta', index, text: 'DONE' }
          yield { type: 'block-end', index, block }
        }
        yield { type: 'usage', usage: { inputTokens: 20000, outputTokens: 200, cacheReadTokens: 5000 } }
        yield { type: 'finish', reason: { kind: i === 4 ? 'stop' : 'tool-calls' } }
      },
      { prepend: true },
    )
  }
  for (arm of trial ? [release ? tag(growth) : trial] : ['candidate', 'standard']) {
    if (live && read('code.jsonl').some((r) => r.arm === arm)) continue
    assert.ok(!live || !read('requests.jsonl').some((r) => r.key === 'codex' && r.arm === arm))
    n = 0
    rows = []
    actions = []
    handle = await start(
      arm === 'standard' ? 'standard' : 'token-budget',
      live ? provider : 'tb-fixture',
    )
    const agent = handle.agent
    assert.ok(ctx.tools.get('submit_review', agent))
    assert.equal(Boolean(ctx.tools.get('new_context', agent)), arm !== 'standard')
    const startTime = performance.now()
    deadline = setTimeout(() => agent.cancel({ kind: 'user' }), 1000000)
    agent.followup(
      createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] }),
    )
    await agent.whenIdle()
    clearTimeout(deadline)
    const ms = Math.round(performance.now() - startTime)
    const events = await agent.session.readEvents()
    const results = events.filter((e) => e.type === 'tool/result').map((e) => e.data.message)
    const texts = results.filter((m) => !m.isError).map(getText)
    const complete = Object.keys(files).filter((f) => {
      const lines = files[f].trimEnd().split('\n')
      const end =
        lines
          .slice()
          .reverse()
          .find((s) => s.length > 12) || lines.at(-1)
      return texts.some((s) => s.includes(lines[0]) && s.includes(end) && s.length >= files[f].length)
    })
    const summary = events
      .filter((e) => e.type === 'compaction/summary')
      .map((e) => ({
        type:
          e.data.provider === 'local'
            ? getText({ content: e.data.summary }).includes('Handoff: null')
              ? 'fallback'
              : 'handoff'
            : 'native',
        seq: e.seq,
        ...(release ? statusSummary(e.data.summary) : {}),
        ...(trial
          ? {
              results: getText({ content: e.data.summary })
                .split('\n')
                .filter((line) => line.startsWith('{"id":'))
                .flatMap((line) => {
                  try {
                    const o = JSON.parse(line)
                    return o.kind === 'tool_result'
                      ? [{ id: o.id, name: o.name, preview: o.preview, chars: o.body.length }]
                      : []
                  } catch {
                    return []
                  }
                }),
            }
          : {}),
        active: e.data.summary.some((b) => b.type === 'text' && b.text === prompt),
      }))
    const turn = events.findLast((e) => e.type === 'turn/end')?.data.reason
    const response = events.findLast((e) => e.type === 'assistant/message')?.data.message
    const text = response ? getText(response) : ''
    const flags = parse(text, { flags: Array(12).fill(0) }).flags
    const count = Number(text.match(/"count"\s*:\s*(\d+)/)?.[1])
    const r = {
      arm,
      ...(trial
        ? {
            growth: arm === 'standard' ? null : growth,
            initial: arm === 'standard' ? null : 512 - growth,
          }
        : {}),
      code,
      digest: task.digest,
      promptHash: createHash('sha256').update(prompt).digest('hex'),
      ms,
      requests: n,
      actions,
      complete,
      errors: results.filter((m) => m.isError).length,
      turns: events.filter((e) => e.type === 'turn/start').length,
      ended: turn?.kind,
      cap: agent.session.requestContext()?.contextWindow,
      summary,
      flags,
      count: Number.isInteger(count) ? count : null,
      observed: rows.length,
    }
    console.log('End', JSON.stringify({ ...r, actions: actions.length, complete: complete.length }))
    if (live) {
      log('code.jsonl', r)
      if (trial) log('sources.jsonl', { arm, work: basename(work), id: agent.session.id })
      assert.equal(r.cap, 524288)
      assert.ok(['completed', 'max-tokens'].includes(r.ended), 'Repo run interrupted')
    } else {
      assert.equal(complete.length, stages[0].files.length)
      assert.equal(r.errors, 0)
      assert.equal(r.observed, 1)
      assert.ok(texts.some((t) => t.includes(stages[1].question)))
    }
    await handle.dispose()
    handle = null
  }
} finally {
  clearTimeout(deadline)
  releaseTransport?.()
  await handle?.dispose()
  await ctx.fiber.dispose()
}
