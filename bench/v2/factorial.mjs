import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { freeze, getText } from './freeze.mjs'
import { read, log, measure, live } from './ledger.mjs'
const orders = [
  ['base', 'fold', 'both', 'tail'],
  ['fold', 'tail', 'base', 'both'],
  ['tail', 'both', 'fold', 'base'],
  ['both', 'base', 'tail', 'fold'],
]
const hash = (t) => createHash('sha256').update(t).digest('hex')
function variant({ capture, original, stage, intro, openingId }, arm) {
  const fold = arm === 'fold' || arm === 'both',
    tail = arm === 'tail' || arm === 'both'
  const users = JSON.parse(original.match(/^User requests: (.+)$/m)[1])
  if (fold) users.unshift({ id: openingId, text: intro })
  if (tail) assert.equal(users.pop().text, stage.prompt)
  const text = original.replace(/^User requests: .+$/m, () => 'User requests: ' + JSON.stringify(users))
  if (arm === 'base') assert.equal(text, original)
  const blocks = [{ type: 'text', text }]
  if (tail) blocks.push({ type: 'text', text: stage.prompt })
  const messages = capture.messages
    .filter((m) => !(fold && m.source.kind === 'user'))
    .map((m) => (m.source.kind === 'compact-checkpoint' ? { ...m, content: blocks } : m))
  assert.equal(messages.filter((m) => m.source.kind === 'user').length, fold ? 0 : 1)
  return { ...capture, messages }
}
for (const key of 'ABC') {
  await freeze(key, async (f) => {
    if (!live) {
      const before = globalThis.fetch
      try {
        for (const arm of orders[0]) {
          let wire
          globalThis.fetch = async (_, init) => {
            wire = JSON.parse(init.body)
            throw Error('Offline encoder test')
          }
          try {
            for await (const _ of f.ctx.llm.stream(variant(f, arm))) {
            }
          } catch (e) {
            if (!wire) throw e
          }
          assert.equal(wire.messages.length, 1)
          assert.equal(wire.messages[0].role, 'user')
          const blocks = wire.messages[0].content.map((b) => b.text)
          const intro = blocks.filter((b) => b === f.intro).length,
            active = blocks.filter((b) => b === f.stage.prompt).length
          const document = blocks.find((s) => s.startsWith('<tb-window'))
          const users = JSON.parse(document.match(/^User requests: (.+)$/m)[1])
          assert.equal(intro, ['base', 'tail'].includes(arm) ? 1 : 0)
          assert.equal(active, ['both', 'tail'].includes(arm) ? 1 : 0)
          assert.equal(intro + users.filter((u) => u.text === f.intro).length, 1)
          assert.equal(active + users.filter((u) => u.text === f.stage.prompt).length, 1)
          assert.ok(!active || blocks.indexOf(f.stage.prompt) === blocks.indexOf(document) + 1)
          console.log(key, arm, 'standalone opening', intro, 'standalone active', active)
          if (
            process.argv.includes('--verify-wire') &&
            !read('verified.jsonl').some((r) => r.key === key && r.arm === arm)
          )
            log('verified.jsonl', { key, arm, digest: hash(f.original), intro, active })
        }
      } finally {
        globalThis.fetch = before
      }
      return
    }
    let current
    const release = measure(f.ctx, () => current)
    try {
      const saved = read('first.jsonl')
      for (let i = 0; i < 4; i++)
        for (const arm of orders[(i + 'ABC'.indexOf(key)) % 4]) {
          const stage = 'rep' + (i + 1)
          const opts = variant(f, arm)
          const digest = hash(f.original)
          current = { experiment: 'factorial', key, arm, stage }
          if (!live || saved.some((r) => r.key === key && r.arm === arm && r.stage === stage)) continue
          const blocks = []
          for await (const c of f.ctx.llm.stream({ ...opts, signal: AbortSignal.timeout(120000) }))
            if (c.type === 'block-end') blocks.push(c.block)
          const calls = blocks.filter((b) => b.type === 'tool-call')
          const files = calls
            .filter((b) => b.name === 'read')
            .map((b) => {
              try {
                return basename(JSON.parse(b.arguments).file_path)
              } catch {
                return ''
              }
            })
          const hits = f.stage.files.filter((n) => files.includes(n)).length
          const answer = getText({ content: blocks }).trim()
          const result = {
            ...current,
            digest,
            hits,
            exact: hits === 5 && calls.length === 5,
            old: answer === f.oldAnswer.trim(),
            toolCount: calls.length,
          }
          log('first.jsonl', result)
          console.log(key, stage, arm, hits, result.old)
        }
      console.log('All conditions checked', key)
    } finally {
      release()
    }
  })
}
