/** Frozen first-step experiment. Only inference is live. No generated tool actions are executed. */
import { readFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
const fresh = process.argv.includes('--fresh')
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { continuity, executionText, executions } from '../../src/execution.ts'
import { bootFixture } from '../../scripts/harness.mjs'
import { scenario, grade, parse } from '../tasks.mjs'
import { getText } from '../v2/freeze.mjs'
import { root, read, log, live, measure } from './ledger.mjs'
const inputs = JSON.parse(readFileSync(join(root, 'fixtures.json'), 'utf8'))
const task = scenario('A')
const orders = [
  ['control', 'status', 'both', 'guide'],
  ['status', 'guide', 'control', 'both'],
  ['guide', 'both', 'status', 'control'],
  ['both', 'control', 'guide', 'status'],
]
const hash = (s) => createHash('sha256').update(s).digest('hex')
const raw = JSON.parse(readFileSync(new URL('../v3/results/evidence.json', import.meta.url)))
const fetchOriginal = globalThis.fetch
for (const { fixture, id, growth, stages } of inputs) {
  assert.match(fixture, /^test-\w{6}$/)
  assert.match(id, /^[a-f0-9-]{36}$/)
  globalThis.fetch = async () => {
    throw Error('Offline initialization')
  }
  const { ctx, start } = await bootFixture({ live: true, fixture, contextWindow: 524288 })
  const h = await start('token-budget', 'deepseek-official', id)
  let release, current, encoded
  try {
    const s = h.agent.session
    const events = await s.readEvents()
    const users = events.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
    assert.deepEqual(
      users.map((e) => getText(e.data)),
      task.stages.map((t) => t.prompt),
    )
    const history = ctx.tokenBudget.history(s)
    await history.sync(s)
    if (live) {
      globalThis.fetch = fetchOriginal
      release = measure(ctx, () => current)
    } else
      globalThis.fetch = async (_, init) => {
        encoded = JSON.parse(init.body)
        throw Error('Offline encoder check')
      }
    for (const k of stages) {
      if (fresh && k > 4) continue
      const stage = task.stages[k],
        turn = events.slice(users[k].seq, users[k + 1].seq)
      const checkpoint = turn.find(
        (e) => e.type === 'user/message' && e.data.source.kind === 'compact-checkpoint',
      )
      assert.ok(checkpoint && getText(checkpoint.data).includes(stage.prompt))
      const header = turn.find((e) => e.type === 'request/header' && e.seq > checkpoint.seq)
      const { config, tools } = header.data.header
      assert.equal(config.model, 'deepseek-flash')
      assert.equal(config.provider, 'deepseek-official')
      const ctxMessages = events
        .slice(checkpoint.seq, header.seq)
        .filter((e) => e.type === 'user/message')
        .map((e) => e.data)
      const system = events.slice(0, header.seq).findLast((e) => e.type === 'system/message')
        .data.message
      const firstText = checkpoint.data.content[0].text
      const records = firstText
        .split('\n')
        .filter((s) => s.startsWith('{"id":'))
        .map((l) => JSON.parse(l))
      const coverage = {
        selected: records.map((r) => r.id),
        previews: records.filter((r) => r.preview).map((r) => r.id),
      }
      const recent = executions(events.slice(0, checkpoint.seq), users[k].seq, (n) => history.byEvent(n))
      assert.ok(recent.length === 5 && recent.every((r) => r.tool === 'read' && r.status === 'ok'))
      const retained = recent.filter((r) => coverage.selected.includes(r.id)).length
      const preceding = turn.filter(
        (e) => e.type === 'assistant/message' && e.seq < checkpoint.seq,
      ).length
      const prev = raw.requests.filter(
        (r) =>
          r.experiment === 'regression' &&
          r.key === 'A' &&
          r.arm === 'g' + growth &&
          r.stage === stage.id &&
          r.purpose === 'main',
      )[preceding]
      assert.ok(prev?.checkpoint)
      const variants = {
        control: '',
        status: executionText(recent, coverage, false),
        guide: continuity,
        both: executionText(recent, coverage),
      }
      const source = hash(JSON.stringify(checkpoint.data.content))
      const saved = read('actions.jsonl')
      for (let i = 0; i < (live ? 4 : 1); i++)
        for (const arm of orders[(i + k) % 4]) {
          if (fresh && !['control', 'both'].includes(arm)) continue
          const note = variants[arm]
          const messages = [
            system,
            ...ctxMessages.map((m) =>
              m === checkpoint.data && note
                ? { ...m, content: [...m.content, { type: 'text', text: note }] }
                : m,
            ),
          ]
          if (fresh)
            messages.push(
              createUserMessage({
                source: { kind: 'user' },
                content: [
                  {
                    type: 'text',
                    text: '补充：这批五个文件刚刚修改了，旧结果已过期。请现在重新并行调用五次 read 读取上面指定的五个文件，使用最新内容。',
                  },
                ],
              }),
            )
          current = {
            experiment: fresh ? 'fresh' : 'frozen',
            key: stage.id,
            arm,
            stage: 'rep' + (i + 1),
          }
          if (
            live &&
            saved.some(
              (r) =>
                r.experiment === current.experiment &&
                r.arm === arm &&
                r.key === stage.id &&
                r.stage === current.stage,
            )
          )
            continue
          const blocks = []
          encoded = null
          try {
            for await (const c of ctx.llm.stream({
              ...config,
              tools,
              sessionId: s.id,
              messages,
              signal: AbortSignal.timeout(90000),
            }))
              if (c.type === 'block-end') blocks.push(c.block)
          } catch (e) {
            if (live || !encoded) throw e
          }
          if (!live) {
            const body = encoded.messages.flatMap((m) => m.content)
            assert.equal(body.filter((b) => b.text === stage.prompt).length, 1)
            assert.equal(body.filter((b) => b.text === note).length, note ? 1 : 0)
            console.log(k, arm, retained, prev.input, hash(note).slice(0, 10))
            continue
          }
          const calls = blocks.filter((b) => b.type === 'tool-call'),
            repeats = calls.filter((c) => c.name === 'read').length
          const actual = parse(getText({ content: blocks }), stage.expected)
          const scores = grade('A', stage, actual)
          const direct = calls.length === 0 && scores.v === 5 && scores.calc === 2
          const files = calls
            .filter((b) => b.name === 'read')
            .map((b) => {
              try {
                return basename(JSON.parse(b.arguments).file_path)
              } catch {
                return ''
              }
            })
          log('actions.jsonl', {
            ...current,
            ...(fresh
              ? { exactRefresh: calls.length === 5 && stage.files.every((f) => files.includes(f)) }
              : {}),
            source,
            growth,
            note: hash(note),
            retained,
            referenceInput: prev.input,
            actual,
            direct,
            reads: repeats,
            tools: calls.map((c) => c.name),
          })
          console.log(k, arm, repeats, direct)
        }
    }
  } finally {
    release?.()
    globalThis.fetch = fetchOriginal
    await h.dispose()
    await ctx.fiber.dispose()
  }
}
