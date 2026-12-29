export const K = 1024
export const defaults = { total: 512, growth: 384, margin: 64, first: 75, second: 85 }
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

/** The reminder percentages apply to work only. Return exact whole-token thresholds. */
export function workLimits(s: Settings, capacity = Infinity) {
  const total = Math.min(s.total * K, capacity)
  const growth = s.growth * K
  const margin = s.margin * K
  const at = (pct: number) => ({
    context: Math.ceil((Math.max(0, total - margin) * pct) / 100),
    window: Math.ceil(((growth - margin) * pct) / 100),
  })
  return { first: at(s.first), second: at(s.second), handoff: at(100) }
}

/** Pressure is the size of ONE request. Cached input occupies the same space. */
export function budget(s: Settings, used: number, base: number, capacity = Infinity) {
  const problem = invalid(s)
  if (problem) throw new Error(problem)
  const total = Math.min(s.total * K, capacity)
  const delta = Math.max(0, used - base),
    growth = s.growth * K
  const margin = s.margin * K
  const remaining = Math.max(0, Math.min(total - used, growth - delta))
  const thresholds = workLimits(s, capacity)
  const reached = (t: typeof thresholds.first) => used >= t.context || delta >= t.window
  const stage: Stage =
    remaining <= 0
      ? 'force'
      : remaining <= margin
        ? 'handoff'
        : reached(thresholds.second)
          ? 'prepare'
          : reached(thresholds.first)
            ? 'notes'
            : 'normal'
  return {
    context: { used, limit: total },
    window: { used: delta, limit: growth },
    initial_limit: Math.min((s.total - s.growth) * K, Math.max(0, total - margin)),
    remaining,
    working_remaining: Math.max(0, remaining - margin),
    handoff_buffer: margin,
    thresholds,
    stage,
  }
}

/** Fixed at the window boundary. Live usage and later configuration changes belong to budget_status. */
export function openingBudget(b: ReturnType<typeof budget>) {
  const units = (n: number) => (n % K === 0 ? n / K + 'K' : n + ' tokens')
  const at = b.thresholds.handoff
  return [
    'At window start, total limit ' +
      units(b.context.limit) +
      ', new tokens ' +
      units(b.window.limit) +
      ', including one shared ' +
      units(b.handoff_buffer) +
      ' handoff reserve.',
    'Note preparation starts at ' +
      units(at.context) +
      ' total or ' +
      units(at.window) +
      ' new, whichever comes first.',
    'The ' + units(b.initial_limit) + ' cap applies only to carried context.',
    '1K = ' + K + ' tokens. Check budget_status for live limits and remaining work.',
  ].join(' ')
}

export type Priority = 'high' | 'medium' | 'low'
export const largeResultChars = 8192
export const previewChars = 2400
export const rank = { high: 3, medium: 2, low: 1 }
export const short = (text: string, n: number) => (text.length <= n ? text : text.slice(0, n) + '…')
export function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text
  const half = Math.max(0, Math.floor((limit - 5) / 2))
  return text.slice(0, half) + ' […] ' + (half ? text.slice(-half) : '')
}

/** Manual requests get one response. Budget preparation can span several steps. */
export class Control {
  manual: 'none' | 'pending' | 'offered' = 'none'

  decide(stage: Stage, warned: number, requested: boolean) {
    if (stage === 'force') return 'limit'
    if (requested || this.manual === 'offered') return 'rotate'
    if (this.manual === 'pending') return 'manual'
    if (stage !== 'normal' && stages.indexOf(stage) > warned) return stage
    return 'none'
  }
}
