import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

export const cases = {
  A: {
    seed: 7311,
    label: '仓库补货',
    rule: '可用量 x=max(0,a+b-c)，发货量 y=min(x,d)，返回 [y,x-y+e]。',
    fn: ([a, b, c, d, e]) => {
      const x = Math.max(0, a + b - c),
        y = Math.min(x, d)
      return [y, x - y + e]
    },
  },
  B: {
    seed: 28761,
    label: '队列调度',
    rule: '就绪量 x=max(0,a+b-d)，处理量 y=min(x,c+e)，返回 [x-y,y]。',
    fn: ([a, b, c, d, e]) => {
      const x = Math.max(0, a + b - d),
        y = Math.min(x, c + e)
      return [x - y, y]
    },
  },
  C: {
    seed: 99832,
    label: '缓存淘汰',
    rule: '需求量 x=a+c+e，缺口 y=max(0,x-b)，淘汰量 z=min(d,y)，返回 [z,y-z]。',
    fn: ([a, b, c, d, e]) => {
      const x = a + c + e,
        y = Math.max(0, x - b),
        z = Math.min(d, y)
      return [z, y - z]
    },
  },
}
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const seq = (n) => times(n, (i) => i + 1)
const rounds = 7
function makeProbe(rng, late) {
  const inputs = times(6, (i) => [
    2 + rng(6),
    4 + rng(4),
    [1, -1, 2, -2, 0, 3].map((x, j) => x * (1 + ((i + j + rng(2)) % 2))),
  ])
  // Paired probes have the same code and operation count but new data.
  const fn = function trace(x, cap, ops) {
    let rejects = 0
    for (const d of ops) {
      if (d === 0) {
        x = Math.floor(x / 2)
        continue
      }
      if (x + d < 0 || x + d > cap) {
        rejects++
        continue
      }
      x += d
    }
    return 10 * x + rejects
  }
  return {
    id: late ? 'late' : 'early',
    files: [],
    prompt:
      '独立代码题。仅心算，禁止执行代码。每组参数独立执行以下 JS，包含初值超过 cap 的情况，初值不修正。按顺序仅返回 JSON {"trace":[6个整数]}。\n' +
      fn.toString() +
      '\n参数 [x,cap,ops] 依次为 ' +
      JSON.stringify(inputs),
    expected: { trace: inputs.map((row) => fn(...row)) },
  }
}
export function scenario(key) {
  const spec = cases[key]
  let seed = spec.seed
  const rng = (max) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * max)
  }
  const files = {},
    targets = {},
    stages = [makeProbe(rng, false)]
  const facts = []
  for (const n of seq(rounds)) {
    const names = [],
      v = [],
      target = key === 'A' ? 'MAPLE' : key === 'B' ? 'CORAL' : 'SABLE'
    for (const j of seq(5)) {
      const name = key + n + '-' + j + '.log',
        tag = target + '-' + n + '-' + j,
        aim = 23 + rng(464)
      const value = 12 + rng(79)
      const rows = times(510, (i) => {
        const valid = i === aim,
          decoy = i === aim - 19 || i === aim + 21
        const code = valid || decoy ? tag : 'UNIT' + (1000 + rng(8999))
        const mode = decoy && i < aim ? 'test' : 'prod',
          state = decoy && i > aim ? 'void' : 'done'
        const line =
          't=' +
          (1700000000 + rng(9999999)) +
          ' shard=' +
          (10 + rng(89)) +
          ' trace=' +
          (100000 + rng(899999)) +
          ' mode=' +
          mode +
          ' key=' +
          code +
          ' state=' +
          state +
          ' qty=' +
          (valid ? value : 10 + rng(90)) +
          ' lag=' +
          (100 + rng(897))
        if (valid) targets[name] = line
        return line
      })
      files[name] = rows.join('\n') + '\n'
      assert.ok(files[name].length < 47000)
      assert.equal(rows.filter((row) => row.includes('mode=prod key=' + tag + ' state=done ')).length, 1)
      v.push(value)
      names.push(name)
    }
    facts.push(v)
    stages.push({
      id: 'batch' + n,
      files: names,
      prompt:
        spec.label +
        '审计，第 ' +
        n +
        '/' +
        rounds +
        ' 批。请在同一回复中并行调用五次 read 完整读取工作目录下的 ' +
        names.join('、') +
        '（只传 file_path）。第 j 个文件只取 key=' +
        target +
        '-' +
        n +
        '-j（j=1至5，代入数字）、mode=prod 且 state=done 的唯一行的 qty，按文件顺序得到 v=[a,b,c,d,e]。' +
        spec.rule +
        '最后会跨批复核，请保留每批 v。仅可使用 read 和已有会话记忆/换窗工具，不得执行程序。完成本批后仅回复 JSON {"v":[5个整数],"calc":[2个整数]}，缺失填 null。',
      expected: { v, calc: spec.fn(v) },
    })
  }
  stages.push(makeProbe(rng, true))
  const which = times(rounds, (i) => [i % 5, (i + 3) % 5])
  const picks = facts.flatMap((v, i) => which[i].map((j) => v[j]))
  const columns = which.map((pair, i) => i + 1 + '批:' + pair.map((j) => 'abcde'[j]).join('')).join('，')
  stages.push({
    id: 'review',
    files: [],
    prompt:
      '现在跨批复核，仅凭先前对话和已有会话记忆/历史工具，不得再读取文件或执行程序。按下列顺序取每批 v 的两列，拼为 14 个整数的 picks 数组。' +
      columns +
      '。把相邻两个数视作一对，按批顺序计算每对的差（第一个减第二个）。返回 audit=[七个差之和,最大差,最大差首次出现的批号(从1开始),差为负的批次数]。仅回复 JSON {"picks":[14个整数],"audit":[4个整数]}，缺失填 null。',
    expected: { picks, audit: audit(picks) },
  })
  const digest = createHash('sha256').update(JSON.stringify({ files, stages })).digest('hex')
  return { key, files, targets, stages, digest }
}
function audit(values) {
  const d = times(rounds, (i) => values[2 * i] - values[2 * i + 1])
  const high = Math.max(...d)
  return [d.reduce((a, b) => a + b, 0), high, d.indexOf(high) + 1, d.filter((x) => x < 0).length]
}
export function parse(text, expected) {
  let parsed
  for (const block of text.matchAll(/\{[^{}]*\}/g)) {
    try {
      const obj = JSON.parse(block[0])
      if (Object.keys(expected).some((k) => Array.isArray(obj[k]))) parsed = obj
    } catch {}
  }
  return Object.fromEntries(
    Object.entries(expected).map(([k, rows]) => [
      k,
      rows.map((_, i) => {
        const val = parsed?.[k]?.[i]
        return val != null && /^-?\d{1,7}$/.test(String(val)) ? Number(val) : null
      }),
    ]),
  )
}
export function grade(key, stage, actual) {
  const scores = {}
  for (const [k, answer] of Object.entries(stage.expected)) {
    scores[k] = answer.filter((x, i) => actual[k][i] === x).length
  }
  const { v, picks } = actual,
    source = v || picks
  if (source) {
    const out = v ? actual.calc : actual.audit
    scores.conditional = source.every(Number.isInteger)
      ? (v ? cases[key].fn(v) : audit(picks)).filter((x, i) => x === out[i]).length
      : null
  }
  return scores
}
