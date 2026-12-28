import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { bootFixture } from '../scripts/harness.mjs'
import { scenario, parse, grade } from './tasks.mjs'
import { Offline } from './offline.mjs'
import { makeFork, probe } from './probe.mjs'

const plan = {
  A: ['standard', 'token-budget'],
  B: ['token-budget', 'standard'],
  C: ['standard', 'token-budget'],
}
const live = process.argv.includes('--use-api-credit')
const keys = process.argv[2] ?? 'A'
assert.match(keys, /^A?B?C?$/)
assert.ok(keys)
const root = fileURLToPath(new URL('../.scratch/benchmark/', import.meta.url))
mkdirSync(root, { recursive: true })
const ledger = join(root, 'requests.jsonl')
const readRows = (path) =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((s) => JSON.parse(s))
    : []
const append = (file, row) => {
  if (live) appendFileSync(file, JSON.stringify(row) + '\n')
}
const spent = () => readRows(ledger).reduce((x, r) => x + r.micro, 0) / 1e6
const contextWindow = 512 * 1024
const memory = new Set([
  'new_context',
  'budget_status',
  'read_history',
  'search_history',
  'write_note',
  'read_notes',
])
const original = globalThis.fetch
let task,
  stage,
  turn,
  request,
  calls,
  handle,
  preset,
  log,
  allowed,
  actions,
  stop = false
const seen = () => ({ stage, turn })
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (
    !live ||
    !request ||
    request.sent ||
    url.origin !== 'https://api.deepseek.com' ||
    !url.pathname.endsWith('/messages')
  )
    throw Error('Unexpected transport')
  const body = JSON.parse(String(init?.body))
  assert.equal(body.model, 'deepseek-flash')
  assert.ok(
    body.max_tokens > 0 &&
      body.max_tokens <= (request.purpose === 'compaction' ? 65536 : mode === 'probe' ? 12288 : 4096),
  )
  if (mode === 'probe') assert.equal(body.max_tokens, 12288)
  request.cap = body.max_tokens
  request.thinking = body.thinking?.type ?? 'default'
  request.effort = body.output_config?.effort ?? 'default'
  request.sent = true
  // Only record IDs of synthetic facts that actually reached this request intact.
  request.visible = Object.keys(task.targets).filter((k) => init.body.includes(task.targets[k]))
  request.checkpoint = init.body.includes('<tb-window')
  const response = await original(input, init)
  request.status = response.status
  return response
}
const mode = process.argv.includes('--probes')
  ? 'probe'
  : process.argv.includes('--recover')
    ? 'recover'
    : 'main'
const forked = mode !== 'main'
if (forked)
  assert.ok(
    live && keys.length === 1,
    'Fork one completed benchmark pair per invocation with --use-api-credit',
  )
const sources = forked ? readRows(join(root, 'sources.jsonl')).filter((r) => r.key === keys) : []
if (forked) assert.ok(sources.length === 2 && sources[0].work === sources[1].work)
const { ctx, start, work } = await bootFixture({ live, contextWindow, fixture: sources[0]?.work })
function jobs(key, task) {
  const pairs = plan[key]
  if (mode === 'probe')
    return [0, 3, 5].flatMap((cut) =>
      pairs.map((preset) => ({
        cut,
        preset,
        stages: [{ ...probe(key, cut), id: 'probe' + cut + '-12k' }],
        suffix: '-probe' + cut + '-12k',
      })),
    )
  if (mode === 'recover')
    return pairs.flatMap((preset) => {
      const main = readRows(join(root, key + '-' + preset + '.jsonl'))
      assert.equal(main.at(-1)?.id, 'review')
      const misses = main.filter((r) => r.id?.startsWith('batch') && r.evidence.length < 5)
      if (!misses.length) return []
      const cut = Number(misses[0].id.slice(5))
      const stages = task.stages.slice(cut).map((s) => ({ ...s, id: 'repeat-' + s.id }))
      return [{ cut, preset, stages, suffix: '-recover' }]
    })
  return pairs.map((preset) => ({
    preset,
    stages: live ? task.stages : task.stages.slice(0, 2),
    suffix: '',
  }))
}
const provider = live ? 'deepseek-official' : 'tb-fixture'
const model = 'deepseek-flash'
const elapsed = (start) => Math.round(performance.now() - start)
const getText = (m) =>
  m?.content
    ?.filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('') || ''
try {
  if (live) assert.ok((await ctx.credentials.describe('DEEPSEEK_API_KEY')).configured)
  else ctx.llm.registerAdapter([provider], new Offline(seen))
  const info = await ctx.llm.resolveModelInfo(provider, model)
  assert.equal(info.context.contextWindow, contextWindow)
  const policy = ctx.tokenBudget.settings()
  assert.deepEqual([policy.total, policy.growth, policy.margin], [512, 384, 32])
  ctx.on(
    'tools/pre-execute',
    async (call, next) => {
      const path = call.arguments?.file_path
      if (
        call.name === 'read' &&
        stage.files.length &&
        typeof path === 'string' &&
        allowed.has(resolve(work, path)) &&
        !call.host
      ) {
        actions.push(basename(path))
        return next()
      }
      if (memory.has(call.name)) {
        actions.push(call.name)
        return next()
      }
      actions.push('denied')
      return {
        kind: 'deny',
        reason:
          'Only the synthetic logs during batch tasks and existing session memory tools are allowed.',
      }
    },
    { prepend: true },
  )
  ctx.on(
    'llm/stream',
    async function* (opts, next) {
      const purpose = opts.purpose ?? 'main'
      if (
        stop ||
        ++turn > 10 ||
        ++calls > 44 ||
        !['main', 'compaction'].includes(purpose) ||
        opts.model !== model ||
        opts.provider !== provider ||
        (live && spent() >= 20)
      ) {
        stop = true
        throw Error('Outside experiment limits')
      }
      const startTime = performance.now()
      const record = (request = {
        key: task.key,
        preset,
        n: calls,
        stage: stage.id,
        turn,
        purpose,
        at: new Date().toISOString(),
      })
      let usage
      try {
        for await (const chunk of next()) {
          if (chunk.type === 'usage') usage = chunk.usage
          if (chunk.type === 'finish') record.finish = chunk.reason.kind
          if (chunk.type.endsWith('-delta')) record.firstMs ??= elapsed(startTime)
          if (chunk.type === 'reasoning-delta') record.reasoned = true
          if (chunk.type === 'block-end' && chunk.block.type === 'tool-call')
            (record.tools ??= []).push(chunk.block.name)
          yield chunk
        }
      } finally {
        request = null
        record.ms = elapsed(startTime)
        const {
          inputTokens: miss,
          cacheReadTokens: hit = 0,
          cacheWriteTokens: write = 0,
          outputTokens: output,
        } = usage ?? {}
        const input = miss + hit + write
        const micro = Math.round(2 * (miss + write) + 0.04 * hit + 8 * output)
        if (!Number.isFinite(micro) || input <= 0) {
          stop = true
          record.incomplete = true
        }
        Object.assign(record, { input, hit, miss, write, output, micro })
        append(ledger, record)
        console.log(
          [
            record.key,
            preset,
            calls,
            stage.id,
            purpose,
            input,
            hit,
            output,
            record.ms,
            record.finish,
            record.tools?.join('+'),
            live ? spent().toFixed(4) : 'offline',
          ].join(' '),
        )
      }
    },
    { prepend: true },
  )
  for (const key of keys) {
    task = scenario(key)
    allowed = new Set(Object.keys(task.files).map((name) => join(work, name)))
    for (const [name, body] of Object.entries(task.files)) {
      if (forked) assert.equal(readFileSync(join(work, name), 'utf8') === body, true, 'Mismatched input')
      else writeFileSync(join(work, name), body)
    }
    for (const job of jobs(key, task)) {
      preset = job.preset
      calls = 0
      log = join(root, key + '-' + preset + job.suffix + '.jsonl')
      if (live) {
        assert.ok(!existsSync(log), 'Refusing to overwrite or repeat an existing run')
        assert.ok(spent() < 20)
      }
      handle = forked
        ? await makeFork({
            ctx,
            start,
            work,
            provider,
            model,
            source: sources.find((r) => r.preset === preset),
            task,
            cut: job.cut,
            maxTokens: mode === 'probe' ? 12288 : 4096,
          })
        : await start(preset, provider)
      const { agent } = handle
      if (live && !forked)
        append(join(root, 'sources.jsonl'), { key, preset, work: basename(work), id: agent.session.id })
      assert.equal(Boolean(ctx.tools.get('new_context', agent)), preset === 'token-budget')
      append(log, {
        type: 'setup',
        key,
        preset,
        digest: task.digest,
        cut: job.cut,
        probeDigest: job.stages[0]?.digest,
        contextWindow,
        model,
        provider,
        policy: preset === 'token-budget' ? policy : null,
      })
      let offset = agent.session.seq
      for (stage of job.stages) {
        if (stop) throw Error('Experiment guard')
        turn = 0
        actions = []
        const t = performance.now()
        const timer = setTimeout(() => {
          stop = true
          agent.cancel({ kind: 'user' })
        }, 720000)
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
        const ms = elapsed(t)
        const all = await agent.session.readEvents()
        const rows = all.slice(offset)
        offset = all.length
        const end = rows.findLast((e) => e.type === 'turn/end')?.data.reason
        const results = rows.filter((e) => e.type === 'tool/result').map((e) => e.data.message)
        const errors = results.filter((m) => m.isError)
        const last = rows.findLast((e) => e.type === 'assistant/message')?.data.message
        const actual = parse(getText(last), stage.expected)
        const scores = grade(key, stage, actual)
        const evidence = stage.files.filter((name) =>
          results.some((m) => getText(m).includes(task.targets[name])),
        )
        const rotations = rows
          .filter((e) => e.type === 'compaction/summary')
          .map((e) => {
            const text = getText({ content: e.data.summary })
            return {
              kind:
                e.data.provider === 'local'
                  ? text.includes('Handoff: null')
                    ? 'fallback'
                    : 'handoff'
                  : 'native',
              shadowed: e.data.shadowedTokenCount,
            }
          })
        const notices = rows
          .filter((e) => e.type === 'user/message' && e.data.source?.kind === 'token-budget')
          .map((e) => getText(e.data).match(/^\[Budget:(\w+)\]/)?.[1])
          .filter(Boolean)
        const cap = agent.session.requestContext()?.contextWindow
        const record = {
          type: 'stage',
          id: stage.id,
          cap,
          ms,
          requests: turn,
          actions,
          evidence,
          errors: errors.length,
          rotations,
          notices,
          ended: end?.kind,
          actual,
          scores,
        }
        append(log, record)
        console.log(JSON.stringify(record))
        if (!live) {
          if (errors.length) console.log(getText(errors[0]).slice(0, 260))
          assert.equal(evidence.length, stage.files.length)
          assert.deepEqual(actual, stage.expected)
        }
        if (end?.kind !== 'completed' && !(mode === 'probe' && end?.kind === 'max-tokens')) {
          console.log(
            'Failure class',
            end?.error?.code,
            end?.error?.message?.match(
              /HTTP \d+|TIMEOUT|timed out|ECONNRESET|fetch failed|network error|ERR_[A-Z_]+|threshold|budget|limit|capacity|context/gi,
            ),
          )
          if (!live) console.log(end?.error?.message?.slice(0, 400))
          throw Error('Aborted stage ' + stage.id)
        }
        assert.equal(cap, contextWindow)
        if (live && !stage.id.endsWith('review')) await new Promise((r) => setTimeout(r, 2000))
      }
      await handle.dispose()
      handle = undefined
    }
  }
} finally {
  await handle?.dispose()
  await ctx.fiber.dispose()
  globalThis.fetch = original
}
