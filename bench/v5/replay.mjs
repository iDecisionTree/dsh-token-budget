/** Freeze two actual 0.1.3 transfers. Change just the coverage of the five selected reads. */
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, basename } from 'node:path'
import assert from 'node:assert/strict'
import {
  createUserMessage,
  createAssistantMessage,
  createToolResultMessage,
} from '@deepseek-ai/dsh-llm/message'
import { bootFixture } from '../../scripts/harness.mjs'
import { scenario, parse, grade } from '../tasks.mjs'
import { getText } from '../v2/freeze.mjs'
import { History } from '../../src/store.ts'
import { toolset } from '../../src/tools.ts'
import { excerpt } from '../../src/policy.ts'
import { root, measure, live, read, log } from './ledger.mjs'

const sources = readFileSync(new URL('../../.scratch/v4/sources.jsonl', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((t) => JSON.parse(t))
const prior = JSON.parse(readFileSync(new URL('../v4/results/evidence.json', import.meta.url)))
const task = scenario('A')
const hash = (t) => createHash('sha256').update(t).digest('hex')
const plain = (text) => ({ type: 'text', text })
const original = globalThis.fetch
const orders = [
  ['full', 'preview', 'ref'],
  ['preview', 'ref', 'full'],
  ['ref', 'full', 'preview'],
]
for (const growth of [384, 256]) {
  const source = sources.find((s) => s.key === 'A' && s.arm === 'v013-' + growth)
  assert.match(source.work, /^test-\w{6}$/)
  assert.match(source.id, /^[a-f0-9-]{36}$/)
  globalThis.fetch = async () => {
    throw Error('Offline initialization')
  }
  const { ctx, start } = await bootFixture({ live: true, fixture: source.work, contextWindow: 524288 })
  const h = await start('token-budget', 'deepseek-official', source.id)
  const history = new History(':memory:', 'frozen')
  let position, release, wire
  try {
    const events = await h.agent.session.readEvents()
    const inputs = events.filter((e) => e.type === 'user/message' && e.data.source.kind === 'user')
    assert.deepEqual(
      inputs.map((e) => getText(e.data)),
      task.stages.map((s) => s.prompt),
    )
    const batch = growth === 384 ? 5 : 6,
      stage = task.stages[batch]
    const rows = events.slice(inputs[batch].seq, inputs[batch + 1].seq)
    const checkpoint = rows.find(
      (e) => e.type === 'user/message' && e.data.source.kind === 'compact-checkpoint',
    )
    const priorTool = events.slice(0, checkpoint.seq).findLast((e) => e.type === 'tool/result')
    const keep = priorTool.data.meta.tokenBudget.transfer.keep
    assert.equal(keep.length, 5)
    assert.ok(keep.every((k) => k.priority === 'high'))
    const originalText = checkpoint.data.content[0].text
    const entryLines = originalText.split('\n')
    const records = entryLines.filter((s) => s.startsWith('{"id":')).map((s) => JSON.parse(s))
    const reads = records.filter((r) => r.kind === 'tool_result' && r.name === 'read')
    assert.ok(
      reads.length === 5 &&
        reads.every((r) => !r.preview && r.body.length > 8192 && keep.some((k) => k.id === r.id)),
    )
    const old = growth === 384 ? 4 : 6
    const ids = task.stages[old].files.map((f) => reads.find((r) => r.body.includes(task.targets[f])).id)
    assert.equal(new Set(ids).size, 5)
    const snapshot = events.slice(0, checkpoint.seq - 2)
    const session = { seq: snapshot.length, readEvents: async (a, b) => snapshot.slice(a, b) }
    await history.sync(session)
    assert.ok(reads.every((r) => history.find(r.id)?.body === r.body))
    const iface = toolset(
      () => history,
      () => ({}),
    )
    const toolsAllowed = iface.filter((t) => t.name === 'read_history' || t.name === 'search_history')
    const head = rows.find((e) => e.type === 'request/header' && e.seq > checkpoint.seq)
    const { config, tools } = head.data.header
    const system = events.slice(0, head.seq).findLast((e) => e.type === 'system/message').data.message
    const context = events
      .slice(checkpoint.seq, head.seq)
      .filter((e) => e.type === 'user/message')
      .map((e) => e.data)
    const at = rows.filter((e) => e.type === 'assistant/message' && e.seq < checkpoint.seq).length
    const reference = prior.requests.filter(
      (r) =>
        r.experiment === 'regression' && r.arm === source.arm && r.key === 'A' && r.stage === stage.id,
    )[at]
    const facts = task.stages[old].files.map((f) => Number(task.targets[f].match(/lag=(\d+)/)[1]))
    const question =
      '暂停其他步骤。现在只复核第 ' +
      old +
      ' 批历史日志，不要重新读取磁盘或执行程序。对 j=1,2,3,4,5 分别取 mode=prod key=MAPLE-' +
      old +
      '-j state=done 的唯一有效记录的 lag 字段。仅可使用已有证据、search_history 和 read_history。按 j 的顺序只回复 JSON {"lags":[五个整数]}。'
    if (live) {
      globalThis.fetch = original
      release = measure(ctx, () => position)
    } else
      globalThis.fetch = async (_, init) => {
        wire = JSON.parse(init.body)
        throw Error('Encoder check')
      }
    const saved = read('replay.jsonl')
    for (let rep = 0; rep < (live ? 3 : 1); rep++)
      for (const questionType of ['resume', 'recall']) {
        for (const arm of orders[
          (rep + Number(questionType === 'recall') + Number(growth === 256)) % 3
        ]) {
          const key = growth + '-' + questionType,
            attempt = rep + 1
          if (live && saved.some((r) => r.key === key && r.arm === arm && r.attempt === attempt))
            continue
          const text = entryLines
            .map((line) => {
              if (!line.startsWith('{"id":') || arm === 'full') return line
              const r = JSON.parse(line)
              if (!ids.includes(r.id)) return line
              return JSON.stringify({
                ...r,
                preview: true,
                body: arm === 'preview' ? excerpt(r.body, 2400) : '[read_history]',
              })
            })
            .join('\n')
          const body = checkpoint.data.content.map((b, i) => {
            if (!i) return plain(text)
            if (b.type !== 'text' || !b.text.startsWith('<tb-execution>') || arm === 'full') return b
            return plain(
              b.text
                .split('\n')
                .map((l) =>
                  ids.some((id) => l.endsWith(' ' + id))
                    ? l.replace(' ok full ', arm === 'ref' ? ' ok history_only ' : ' ok preview ')
                    : l,
                )
                .join('\n'),
            )
          })
          const messages = [
            system,
            ...context.map((m) => (m === checkpoint.data ? { ...m, content: body } : m)),
          ]
          if (questionType === 'recall')
            messages.push(createUserMessage({ source: { kind: 'user' }, content: [plain(question)] }))
          const visible = task.stages[old].files.filter((f) => text.includes(task.targets[f])).length
          const actions = []
          let answer = '',
            step = 0,
            done = false
          const begin = performance.now()
          while (!done && step < 6) {
            step++
            position = { experiment: 'retention', key, arm, attempt, stage: questionType, n: step }
            const blocks = []
            wire = null
            const signal = AbortSignal.timeout(90000)
            try {
              for await (const c of ctx.llm.stream({
                ...config,
                tools,
                sessionId: h.agent.session.id,
                messages,
                signal,
              }))
                if (c.type === 'block-end') blocks.push(c.block)
            } catch (e) {
              if (live || !wire) throw e
            }
            if (!live) {
              assert.ok(wire.messages.flatMap((m) => m.content).some((b) => b.text === text))
              console.log(key, arm, visible, text.length, reference.input)
              break
            }
            const calls = blocks.filter((b) => b.type === 'tool-call')
            answer = getText({ content: blocks })
            if (questionType === 'resume' || !calls.length) {
              if (questionType === 'resume')
                for (const b of calls) {
                  let file
                  try {
                    file = basename(JSON.parse(b.arguments).file_path)
                  } catch {}
                  actions.push(b.name === 'read' && stage.files.includes(file) ? file : b.name)
                }
              done = true
              break
            }
            messages.push(
              createAssistantMessage({
                content: blocks,
                source: { provider: config.provider, model: config.model },
              }),
            )
            for (const call of calls) {
              const tool = toolsAllowed.find((t) => t.name === call.name)
              actions.push(call.name)
              let result = 'Use only the history of the current session.',
                isError = true
              if (tool && actions.length <= 36) {
                try {
                  const value = await tool.execute(JSON.parse(call.arguments), {
                    agent: { session },
                    signal,
                  })
                  result = value.text
                  isError = false
                } catch {}
              }
              messages.push(
                createToolResultMessage({ callId: call.id, isError, content: [plain(result)] }),
              )
            }
          }
          if (!live) continue
          const actual =
            questionType === 'recall' ? parse(answer, { lags: facts }) : parse(answer, stage.expected)
          const matched =
            questionType === 'recall' ? facts.filter((v, j) => actual.lags[j] === v).length : null
          const s = questionType === 'recall' ? null : grade('A', stage, actual)
          const success =
            questionType === 'recall'
              ? matched === 5
              : growth === 384
                ? actions.length === 5 && stage.files.every((f) => actions.includes(f))
                : s.v === 5 && s.calc === 2 && !actions.length
          const row = {
            key,
            arm,
            attempt,
            old,
            questionType,
            source: hash(originalText),
            digest: hash(text),
            reference: reference.input,
            visible,
            chars: text.length,
            step,
            done,
            actions,
            actual,
            matched,
            success,
            ms: Math.round(performance.now() - begin),
          }
          log('replay.jsonl', row)
          console.log(key, arm, attempt, step, matched, success)
        }
      }
  } finally {
    release?.()
    globalThis.fetch = original
    history.close()
    await h.dispose()
    await ctx.fiber.dispose()
  }
}
