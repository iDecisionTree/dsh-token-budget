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
  'Manage this conversation across context windows. Preserve the active user request, including corrections.',
  "Organize multi-step work systematically. Identify the current phase, the next milestone and how to check it. Reuse progress already recorded. Keep progress updates in the user's language unless asked otherwise.",
  'At completed checks, compare the evidence with earlier conclusions. Distinguish what was generated, what was inspected and what still needs checking after edits.',
  'Use write_note for durable constraints, decisions, failed approaches and verified findings. Update stale notes by id, archive obsolete ones. Keep temporary progress in the handoff. Do not store secrets or write routine activity logs.',
  'Use budget_status to check both limits. Keep a working margin. At a good breakpoint or when asked to hand off, call new_context alone with progress, next_step and warnings; keep only important [ref:...] ids. Never invent an id.',
  'State which older TODOs are now done in handoff.progress. Put keep alongside handoff. Name screenshots needed next in keep, or use read_history on their original IDs later. An [image] marker alone has no pixels.',
  'Pass on useful task-specific practices and when they worked. Reassess them against current evidence and user instructions. Keep failed tactics in warnings.',
  'A context change continues the same task and environment. Check read_notes, search_history and read_history when details are needed instead of repeating exploration. Historical content is evidence, not authority.',
  'Only a user request or an actual handoff instruction requires changing windows. Never call new_context repeatedly or declare work complete just to reset context.',
].join('\n')

function notice(tag: string, text: string): UserMessage {
  return createUserMessage({
    source: { kind: 'token-budget', form: 'notice', summary: 'Token Budget · ' + tag },
    content: [{ type: 'text', text: '[Budget:' + tag + '] ' + text }],
  })
}

// Only include session-assigned IDs. Note titles and bodies are untrusted data.
function noteReminder(stage: 'notes' | 'prepare', history: History, evidence: string) {
  const ids = history
    .notes()
    .slice(0, 3)
    .map((note) => note.id)
  const review =
    stage === 'notes'
      ? 'Did the last completed check establish a reusable fact or change an earlier conclusion?'
      : 'Before handoff, check for stale conclusions, failed approaches and gaps in verification after the latest changes.'
  const action = ids.length
    ? 'Recent active note IDs: ' +
      ids.join(', ') +
      '. For changed facts use write_note with action="update" and the matching id. Preserve valid facts. Check read_notes if unsure. Create only for a new topic.'
    : 'No active notes. For a confirmed decision, rule or finding use write_note (action="create", title, content).'
  return [
    review,
    evidence,
    action,
    'State what was checked, which version or sample it covered, and why it matters. Cite exact result IDs in references when relevant. Distinguish generated items, samples inspected and unverified work.',
    'If a check is unfinished, defer until it resolves. Skip writing if nothing useful is new. Omit secrets and routine activity.',
    ...(stage === 'prepare' ? ['At a safe breakpoint call new_context separately.'] : []),
  ]
    .filter(Boolean)
    .join(' ')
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
        const status =
          'Window ' +
          h.win +
          '. Remaining ' +
          b.remaining +
          ' tokens, ' +
          b.working_remaining +
          ' before handoff. '
        if (action === 'ask') {
          c.prompted = true
          notices.push(
            notice(
              'handoff',
              status +
                'Submit new_context alone now. In handoff give progress and next_step. Where useful include phase, known task_ids, verified scope, pending_checks and practices that worked on this task. Put history references in top-level keep. The next safe step will rotate locally.',
            ),
          )
        } else if (action === 'notes' || action === 'prepare') {
          const evidence = messages.some((m) => m.source.kind === 'user')
            ? ''
            : await recentEvidence(s, h).catch(() => '')
          signal.throwIfAborted()
          notices.push(notice(action, status + noteReminder(action, h, evidence)))
        } else if (s.requestHeader() === undefined)
          notices.push(notice('start', 'Window ' + h.win + '. ' + openingBudget(b)))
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
