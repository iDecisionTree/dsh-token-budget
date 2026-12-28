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
    'Handoff requested at ' +
      units(at.context) +
      ' total or ' +
      units(at.window) +
      ' new, whichever comes first.',
    'The ' + units(b.initial_limit) + ' cap applies only to carried context.',
    '1K = ' + K + ' tokens. Check budget_status for live limits and remaining work.',
  ].join(' ')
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
  phase?: string
  task_ids?: string[]
  verified?: string[]
  pending_checks?: string[]
  practices?: string[]
}
export type Transfer = { handoff: Handoff; keep?: Keep[] }
export type Reason = 'manual' | 'model' | 'limit' | 'missed'
export const rank = { high: 3, medium: 2, low: 1 }

/** Older callers can put keep inside handoff. Never leave that copy in the summary. */
export function normalizeTransfer(value: Transfer): Transfer & { keep: Keep[] } {
  const { handoff, keep } = value
  if (
    !handoff ||
    typeof handoff.progress !== 'string' ||
    !handoff.progress.trim() ||
    typeof handoff.next_step !== 'string' ||
    !handoff.next_step.trim() ||
    (handoff.warnings !== undefined &&
      (!Array.isArray(handoff.warnings) || handoff.warnings.some((x) => typeof x !== 'string')))
  )
    throw new Error(
      'Provide progress and next_step as non-empty strings and warnings as a list of strings.',
    )
  const { progress, next_step, warnings } = handoff
  const summary: Handoff = { progress, next_step, ...(warnings === undefined ? {} : { warnings }) }
  // Optional claims from this handoff only. Task IDs are opaque labels, never
  // history lookups. Never copy a prior task's choices into a new transfer.
  if (handoff.phase !== undefined) {
    if (typeof handoff.phase !== 'string') throw new Error('phase must be a string.')
    if (handoff.phase.trim()) summary.phase = handoff.phase.trim()
  }
  for (const field of ['task_ids', 'verified', 'pending_checks', 'practices'] as const) {
    const list = handoff[field]
    if (list === undefined) continue
    if (!Array.isArray(list) || list.some((s) => typeof s !== 'string'))
      throw new Error(field + ' must be a list of strings.')
    const values = [...new Set(list.map((s) => s.trim()).filter(Boolean))]
    if (values.length) summary[field] = values
  }
  if (JSON.stringify(summary).length > 14000) throw new Error('Shorten the handoff to 14000 characters.')
  const chosen = new Map<string, Keep>()
  for (const list of [keep, (handoff as Handoff & { keep?: Keep[] }).keep]) {
    if (list === undefined) continue
    if (!Array.isArray(list) || list.length > 64)
      throw new Error('keep must be an array of up to 64 references.')
    for (const entry of list) {
      if (
        !entry ||
        typeof entry.id !== 'string' ||
        !entry.id.trim() ||
        typeof entry.priority !== 'string' ||
        !Object.hasOwn(rank, entry.priority) ||
        (entry.mode !== undefined && entry.mode !== 'full' && entry.mode !== 'auto')
      )
        throw new Error(
          'Invalid keep entry. Supply id, priority (high, medium or low) and optional mode (auto or full).',
        )
      const { id, priority, mode } = entry as Keep
      const prev = chosen.get(id)
      chosen.set(id, {
        id,
        priority: prev && rank[prev.priority] > rank[priority] ? prev.priority : priority,
        ...(mode === 'full' || prev?.mode === 'full' ? { mode: 'full' as const } : {}),
      })
    }
  }
  if (chosen.size > 64) throw new Error('Choose at most 64 distinct history references in total.')
  return { handoff: summary, keep: [...chosen.values()] }
}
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
