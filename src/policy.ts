export const K = 1024
export const defaults = { total: 512, growth: 384, margin: 32, first: 75, second: 85 }
export type Settings = typeof defaults

export function invalid(s: Settings): string | undefined {
  const { total, growth, margin, first, second } = s
  if (![total, growth, margin, first, second].every((n) => Number.isSafeInteger(n) && n > 0))
    return '请填写正整数。'
  if (total > 1024) return '总预算不能超过 1,024K。'
  if (growth >= total) return '单窗口新增预算须小于上下文总预算。'
  if (margin >= growth) return '交接缓冲区须小于单窗口新增预算。'
  if (first >= second || second >= 100) return '提醒比例应满足 0 < 第一次 < 第二次 < 100。'
}

export type Stage = 'normal' | 'notes' | 'prepare' | 'handoff' | 'force'
export const stages: Stage[] = ['normal', 'notes', 'prepare', 'handoff', 'force']

/** Pressure is the size of ONE request. Cached input occupies the same space. */
export function budget(s: Settings, used: number, base: number, capacity = Infinity) {
  const problem = invalid(s)
  if (problem) throw new Error(problem)
  const total = Math.min(s.total * K, capacity)
  const delta = Math.max(0, used - base),
    growth = s.growth * K
  const margin = s.margin * K
  const remaining = Math.max(0, Math.min(total - used, growth - delta))
  const pressure = Math.max(used / total, delta / growth) * 100
  const stage: Stage =
    remaining <= 0
      ? 'force'
      : remaining <= margin
        ? 'handoff'
        : pressure >= s.second
          ? 'prepare'
          : pressure >= s.first
            ? 'notes'
            : 'normal'
  return {
    context: { used, limit: total },
    window: { used: delta, limit: growth },
    initial_limit: Math.min((s.total - s.growth) * K, Math.max(0, total - margin)),
    remaining,
    working_remaining: Math.max(0, remaining - margin),
    handoff_buffer: margin,
    stage,
  }
}

export type Priority = 'high' | 'medium' | 'low'
// Priority orders admission. Full text is an independent, best-effort request.
export type Keep = { id: string; priority: Priority; mode?: 'auto' | 'full' }
export const largeResultChars = 8192
export const previewChars = 2400
export interface Handoff {
  progress: string
  next_step: string
  warnings?: string[]
}
export type Transfer = { handoff: Handoff; keep?: Keep[] }
export type Reason = 'manual' | 'model' | 'limit' | 'missed'
export const rank = { high: 3, medium: 2, low: 1 }
export const short = (text: string, n: number) => (text.length <= n ? text : text.slice(0, n) + '…')
export function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text
  const half = Math.max(0, Math.floor((limit - 5) / 2))
  return text.slice(0, half) + ' […] ' + (half ? text.slice(-half) : '')
}

/** Manage competing user, tool and limit requests at one step boundary. */
export class Control {
  warned = 0
  pending = false
  prompted = false
  transfer?: Transfer
  clear() {
    this.prompted = this.pending = false
    this.transfer = undefined
  }
  decide(stage: Stage, blocked = false): Reason | 'ask' | 'notes' | 'prepare' | 'none' {
    if (blocked) return 'none'
    if (stage === 'force') return 'limit'
    if (this.transfer) return 'model'
    if (this.prompted) return 'missed'
    if (stage === 'handoff' || this.pending) return 'ask'
    if ((stage === 'notes' || stage === 'prepare') && stages.indexOf(stage) > this.warned) return stage
    return 'none'
  }
}
