import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-app-boot'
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
export const inject = ['dshHomePath']
export function apply(ctx: Context, c: ReturnType<typeof Config>) {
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
}
