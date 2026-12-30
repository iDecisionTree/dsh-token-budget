import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-app-boot'
import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { join } from 'node:path'
import { defaults, invalid, type Settings } from './policy.ts'
import { History } from './store.ts'

export const name = 'token-budget'
const field = (n: number, max = 1024) => z.number().step(1).min(1).max(max).default(n).volatile()
export const Config = z.object({
  total: field(defaults.total),
  growth: field(defaults.growth),
  margin: field(defaults.margin),
  first: field(defaults.first, 99),
  second: field(defaults.second, 99),
})
export type Service = {
  settings: () => Settings
  history: (session: Session) => History
  release: (session: Session) => void
}
declare module '@deepseek-ai/cordis' {
  interface Context {
    tokenBudget: Service
  }
}
// Read the host's composed declaration, including profile overrides. Keep Cordis
// expressions intact for evaluation in the new preset's own isolated scope.
function agentPreset(ctx: Context): PresetDefinition {
  const source = [...ctx.loader.entries()].find(
    ({ options: row }) =>
      row.name === '@deepseek-ai/dsh-agent-preset' && row.config?.id === 'ptc' && !row.disabled,
  )
  const plugins = structuredClone(source?.options.config?.plugins) as
    | PresetDefinition['plugins']
    | undefined
  if (
    !Array.isArray(plugins) ||
    !plugins.some((row) => row.name === '@deepseek-ai/dsh-tool-registry-ptc' && row.disabled !== true)
  )
    throw new Error('Token Budget 需要宿主提供可用的智能体模式（ptc）。')
  const group = plugins.find((row) => row.id === 'compaction' && row.group && row.disabled !== true)
  if (!Array.isArray(group?.config))
    throw new Error('智能体模式缺少独立的压缩组，无法安全启用 Token Budget。')
  group.config.unshift({ id: 'token-budget-agent', name: 'dsh-token-budget/agent' })
  return {
    id: 'token-budget',
    name: 'Token Budget',
    description: '继承智能体模式，支持双重预算、跨窗笔记和历史回读。',
    order: 12,
    plugins,
  }
}

export const inject = ['dshHomePath', 'agentPresets', 'loader']
export async function apply(ctx: Context, c: ReturnType<typeof Config>) {
  const sessions = new Map<Session, History>()
  const folder = ctx.dshHomePath!('state', 'dsh-token-budget')
  const service: Service = {
    settings() {
      const s = {
        total: c.total.get(),
        growth: c.growth.get(),
        margin: c.margin.get(),
        first: c.first.get(),
        second: c.second.get(),
      }
      const error = invalid(s)
      if (error) throw new Error(error)
      return s
    },
    history(session) {
      const existing = sessions.get(session)
      if (existing) return existing
      const db = new History(join(folder, 'sessions'), session.id)
      sessions.set(session, db)
      return db
    },
    release(s) {
      sessions.get(s)?.close()
      sessions.delete(s)
    },
  }
  service.settings()
  ctx.provide('tokenBudget', service)
  ctx.on('agent/disposed', ({ agent }: { agent: Agent }) => service.release(agent.session))
  ctx.effect(() => () => {
    for (const db of sessions.values()) db.close()
    sessions.clear()
  })
  return ctx.agentPresets.register(agentPreset(ctx))
}
