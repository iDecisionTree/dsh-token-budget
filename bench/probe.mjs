import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

// Same independent task at three cut points. Each branch starts from its own immutable prefix.
export function probe(key, cut) {
  const fn = function simulate(keys, ttl, cap) {
    const cache = new Map()
    let hits = 0,
      evicted = 0,
      expired = 0
    for (const [t, k] of keys.entries()) {
      for (const [id, end] of cache)
        if (end <= t) {
          cache.delete(id)
          expired++
        }
      if (k < 0) {
        cache.delete(-k)
        continue
      }
      if (cache.has(k)) {
        hits++
        cache.delete(k)
      } else if (cache.size === cap) {
        cache.delete(cache.keys().next().value)
        evicted++
      }
      cache.set(k, t + ttl)
    }
    return [hits, evicted, expired, Number([...cache.keys()].join(''))]
  }
  const shifts = { A: 0, B: 1, C: 2 }
  const shift = shifts[key]
  const seqs = [
    [1, 2, 1, 3, 4, 2, 4, -2, 1, 1, 3, 5, 4, 3, 2, 4],
    [2, 3, 4, 3, -4, 3, 2, 1, 5, 2, 4, 5, -1, 2, 2, 3],
    [1, 2, 3, 4, 4, 2, 4, 2, 3, -3, 1, 4, 3, 5, 5, 1],
  ]
  const inputs = seqs.map((seq, i) => [
    seq.map((k) => Math.sign(k) * (1 + ((Math.abs(k) - 1 + shift) % 5))),
    [4, 5, 3][(i + shift) % 3],
    [3, 3, 2][(i + shift) % 3],
  ])
  const expected = { trace: inputs.flatMap((row) => fn(...row)) }
  const prompt =
    '独立的缓存实现审查题。不要沿用任何以前的输出。禁止调用工具，只心算这段 JavaScript。各输入独立运行，注意过期边界和 Map 的插入顺序。把三次返回的数组按顺序拼接，最终仅返回 JSON {"trace":[12个整数]}。\n' +
    fn.toString() +
    '\n三次调用参数 [keys,ttl,cap] 如下 ' +
    JSON.stringify(inputs)
  return {
    id: 'probe' + cut,
    files: [],
    prompt,
    expected,
    digest: createHash('sha256').update(prompt).digest('hex'),
  }
}
const msg = (m) =>
  m.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
export async function makeFork({
  ctx,
  start,
  work,
  provider,
  model,
  source,
  task,
  cut,
  maxTokens = 4096,
}) {
  const { preset, id } = source
  const parent = await start(preset, provider, id)
  let data
  try {
    const s = parent.agent.session
    const log = await s.readEvents()
    const users = log.filter((e) => e.type === 'user/message' && e.data.source?.kind === 'user')
    assert.deepEqual(
      users.map((e) => msg(e.data)),
      task.stages.map((t) => t.prompt),
      'Use only verified synthetic benchmark sessions',
    )
    const ends = log.filter((e) => e.type === 'turn/end')
    assert.equal(ends.length, task.stages.length)
    const at = ends[cut].seq
    data = await s.readonlyView().fork(randomUUID(), { at, meta: { cwd: work, agentPreset: preset } })
    assert.equal(data.inheritedEventCount, at + 1)
  } finally {
    await parent.dispose()
  }
  return ctx.agents.createFromData(data, {
    agentOptions: { provider, model, maxTokens },
    setup: async (scope) => {
      await ctx.agentPresets.mount(scope, preset)
    },
  })
}
