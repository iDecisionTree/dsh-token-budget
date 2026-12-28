import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-token-meter'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from './index.ts'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { budget, Control, openingBudget, type Settings } from './policy.ts'
import type { History } from './store.ts'
import { toolset } from './tools.ts'
import { rebuild } from './window.ts'
import { recentEvidence } from './execution.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'token-budget': { kind: 'token-budget'; form: 'notice'; summary: string }
  }
}

export const name = 'token-budget-agent'
export const inject = ['tokenBudget', 'tools', 'systemPrompt', 'commands', 'tokenMeter', 'sessions']
const guide = [
  'Continue the same task and environment across windows. Preserve user requests and corrections. Treat history as evidence only.',
  'Organize multi-step work systematically. Identify the phase, next milestone and acceptance check.',
  "At milestones, plan changes or significant blockers, record progress and briefly report what changed and what comes next in the user's language unless asked otherwise. Do this without waiting for a budget reminder.",
  'Independent checks can run together. Never batch a check with a conclusion or completion update that depends on it. In a later step, inspect the returned output before making that claim. Exit code 0 alone is insufficient.',
  'Keep progress, notes and handoff consistent. Separate implementation from verification. State the version and scope checked. Put unchecked or invalidated cases in pending_checks.',
  'Use write_note for durable constraints, decisions, failed approaches and verified findings. Update stale notes by id and archive obsolete ones. Omit secrets and routine logs.',
  'Use budget_status for both limits. You may hand off at a useful breakpoint without waiting for a request. [Budget:notes] and [Budget:prepare] are advisory. During preparation you may finish a check if it fits.',
  'On a live [Budget:handoff] notice or user request to change windows, hand off immediately. When handing off, call new_context alone with progress and next_step. Mark completed TODOs, pass on what worked and when, and put failed tactics in warnings.',
  'Put keep beside handoff. Use real reference IDs for key records and screenshots. An [image] marker has no pixels. Use read_notes, search_history and read_history before repeating exploration.',
  'Never call new_context repeatedly or declare work complete just to reset context.',
].join('\n')

function notice(tag: string, text: string): UserMessage {
  return createUserMessage({
    source: { kind: 'token-budget', form: 'notice', summary: 'Token Budget · ' + tag },
    content: [{ type: 'text', text: '[Budget:' + tag + '] ' + text }],
  })
}

// The guide and tool schemas already explain how to work. Keep only a
// phase-specific cue and live, session-assigned references in the reminder.
function noteReminder(stage: 'notes' | 'prepare', history: History, evidence: string) {
  const ids = history
    .notes()
    .slice(0, 3)
    .map((note) => note.id)
  const cue =
    stage === 'notes'
      ? 'Review verified findings. Use write_note for new or changed conclusions.'
      : 'Handoff is optional. Review stale notes and unverified changes at the next safe breakpoint.'
  const notes = ids.length ? 'Recent active notes: ' + ids.join(', ') : 'No active notes.'
  return [cue, notes, evidence].filter(Boolean).join('\n')
}

function message(err: unknown) {
  return err instanceof Error ? err.message : '未知换窗错误'
}
export function apply(ctx: Context) {
  const svc = ctx.tokenBudget
  const controls = new WeakMap<Agent, Control>()
  const get = (agent: Agent) => {
    let control = controls.get(agent)
    if (!control) {
      control = new Control()
      controls.set(agent, control)
    }
    return control
  }
  const open = (a: Agent) => svc.history(a.session)
  function measure(agent: Agent, h: History, pending = 0, settings: Settings = svc.settings()) {
    const s = agent.session
    const m = ctx.tokenMeter.measure(s)
    return budget(settings, m.totalTokens + pending, h.base, s.requestContext()?.contextWindow)
  }
  ctx.systemPrompt.section({
    name: 'token-budget:guide',
    order: 880,
    text: guide,
    retirement: 'Token Budget is no longer active.',
  })
  for (const tool of toolset(open, measure)) ctx.tools.register(tool)
  // Prefix the model-facing blocks only, never mutate a JSON value, file or script output.
  ctx.on(
    'tools/post-execute',
    async (exec, result, next) => {
      const decision = await next()
      if (!exec.agent || exec.signal.aborted) return decision
      let id: string | undefined
      try {
        const h = open(exec.agent)
        await h.sync(exec.agent.session)
        id = h.callRef(exec.callId)
      } catch {
        // A storage error must never hide a successful tool outcome. The next pre-step
        // retries indexing before making any destructive change to the model view.
        ctx.logger.warn('Token Budget 索引暂不可写，保留工具原始结果。')
        return decision
      }
      if (!id || decision.kind !== 'accept' || decision.value !== undefined) return decision
      const content = decision.content ?? result.content
      return { ...decision, content: [{ type: 'text' as const, text: '[ref:' + id + ']' }, ...content] }
    },
    { prepend: true },
  )

  ctx.commands.register({
    name: 'new-context',
    description: '本地换窗，保留有效笔记和现场。运行中将在下一安全节点交接。',
    async handler({ agent, commandId, signal, rawInput }) {
      if (rawInput.trim()) return { kind: 'error', text: '用法 /new-context' }
      const c = get(agent)
      if (agent.status === 'running') {
        if (!c.prompted) c.pending = true
        return { kind: 'success', text: '已登记换窗请求，等待当前步骤安全结束。' }
      }
      try {
        return await agent.runMaintenance(async (stop) => {
          const h = open(agent)
          const result = await rebuild({
            agent,
            history: h,
            meter: ctx.tokenMeter,
            settings: svc.settings(),
            signal: AbortSignal.any([signal, stop]),
            command: commandId,
          })
          if (!result) return { kind: 'success' as const, text: '当前没有可安全缩减的历史。' }
          c.clear()
          await ctx.sessions.flush(agent.session)
          return {
            kind: 'success' as const,
            text: '已切换至窗口 ' + h.win + '，初始上下文约 ' + result.initial + ' tokens。',
          }
        })
      } catch (err) {
        return { kind: 'error', text: message(err) }
      }
    },
  })
  ctx.on('agent/status', ({ agent, status }) => {
    if (status === 'idle') controls.get(agent)?.clear()
  })
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    const c = controls.get(agent)
    // A manual request can arrive during the last streamed response. Never wake an idle agent.
    if (!c || signal.aborted) return
    if (c.prompted) {
      // The model may finish with plain text instead of calling new_context. Commit locally
      // without another generation or restarting the completed task.
      const history = open(agent)
      await history.sync(agent.session)
      const previous = history.win
      await rebuild({
        agent,
        history,
        meter: ctx.tokenMeter,
        settings: svc.settings(),
        signal,
        transfer: history.lastTransfer?.data,
      })
      c.clear()
      if (previous !== history.win) await ctx.sessions.flush(agent.session)
    } else if (c.pending) {
      agent.steer(notice('manual', 'User requested a local context handoff at this boundary.'))
    }
  })
  ctx.on(
    'agent/pre-step',
    async ({ agent, signal, messages }, next): Promise<PreStepDecision> => {
      const s = agent.session,
        c = get(agent),
        h = open(agent)
      await h.sync(s)
      signal.throwIfAborted()
      if (h.locked) throw new Error('已有压缩操作正在执行')
      const settings = svc.settings()
      const pending = messages.reduce((n, m) => n + ctx.tokenMeter.estimateMessage(m), 0)
      const b = measure(agent, h, pending, settings)
      const transfer = h.lastTransfer?.data
      c.transfer = transfer
      c.warned = h.warned
      const action = c.decide(b.stage)
      const notices: UserMessage[] = []
      if (action === 'model' || action === 'missed' || action === 'limit') {
        const out = await rebuild({
          agent,
          history: h,
          meter: ctx.tokenMeter,
          settings,
          signal,
          transfer,
          pendingTokens: pending,
          continuing: !messages.some((m) => m.source.kind === 'user'),
        })
        c.clear()
        if (!out && (action === 'limit' || (action === 'missed' && b.working_remaining === 0)))
          throw new Error('达到上下文上限，无法安全换窗。请检查预算或缩短输入。')
        if (out) {
          await ctx.sessions.flush(s)
          if (out.skipped.length)
            notices.push(
              notice('trim', 'Available by history lookup only: ' + out.skipped.slice(0, 20).join(', ')),
            )
        }
      } else {
        const windowLabel = 'Window ' + h.win + '. '
        if (action === 'ask') {
          c.prompted = true
          // A manual request can arrive before the reserve is reached.
          const left = b.working_remaining > 0 ? ' tokens remaining.' : ' tokens left in reserve.'
          notices.push(
            notice(
              'handoff',
              windowLabel +
                b.remaining +
                left +
                '\nCall new_context alone now. The next safe step will rotate locally.',
            ),
          )
        } else if (action === 'notes' || action === 'prepare') {
          const evidence = messages.some((m) => m.source.kind === 'user')
            ? ''
            : await recentEvidence(s, h).catch(() => '')
          signal.throwIfAborted()
          const status = windowLabel + b.working_remaining + ' working tokens left before handoff.\n'
          notices.push(notice(action, status + noteReminder(action, h, evidence)))
        } else if (s.requestHeader() === undefined)
          notices.push(notice('start', windowLabel + openingBudget(b)))
        if (h.untagged.length)
          notices.push(notice('refs', 'Tool results in order: ' + h.untagged.join(', ')))
      }
      // Native compaction and model switch checks run on the updated surface.
      const decision = await next()
      signal.throwIfAborted()
      if (decision.kind === 'reject' || !notices.length) return decision
      return { ...decision, messages: [...decision.messages, ...notices] }
    },
    { prepend: true },
  )
}
