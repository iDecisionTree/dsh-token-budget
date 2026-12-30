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
  'Continue the same task across windows. Preserve user requests and corrections. Treat history as evidence only.',
  "Organize multi-step work systematically. At the first working result, a verified fix, a plan change or a blocker, save progress before moving on. Briefly report changes and next steps in the user's language unless asked otherwise. Do not wait for budget reminders.",
  'Independent checks may run together. Inspect actual results in a later step before claiming success. Exit code 0 alone is insufficient. Distinguish samples from full coverage and recheck affected cases after edits.',
  'Use write_note with kind=progress for changing values, verified scope, pending checks and next action. Update the same note by id. Keep stable constraints and reusable methods in knowledge notes. Correct or archive stale ones.',
  'Put key inspected result IDs in references, especially tests and screenshots needed next. Recover details with read_notes or read_history before repeating work. An image marker has no pixels.',
  'Use run_code for all tools. Budget tools return JSON in .text. Example: inspect((await tools.read_notes({})).text). For a recovered image also inspect the returned .image. [ref:] identifies the program output, [tools:] its individual results.',
  'Switch at a useful breakpoint with a separate program: inspect((await tools.new_context({})).text). Notes and reminders are advisory. In the reserve, finish saving notes before switching. Never rotate in a loop or declare work complete to reset context.',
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
  const cue =
    stage === 'notes'
      ? 'Save changed findings and cite key results in references.'
      : 'Check pending work, outdated notes and evidence before switching.'
  return [cue, noteStatus(history), evidence].filter(Boolean).join('\n')
}

function noteStatus(history: History) {
  const { progress, notes } = history.notebook()
  const other = notes
    .filter((n) => n !== progress)
    .slice(0, progress ? 2 : 3)
    .map((n) => n.id)
  const state = progress
    ? `Progress: ${progress.id} v${progress.version}, refs=${progress.references.length}.`
    : 'No progress note.'
  return other.length ? state + ' Other notes: ' + other.join(', ') : state
}

const manualText =
  'User requested a new window. You have one response to save notes. The switch is automatic.'
function isManualNotice(m: UserMessage) {
  return m.source.kind === 'token-budget' && m.source.summary === 'Token Budget · manual'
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
  for (const tool of toolset(open, measure, (a) => get(a).manual !== 'none')) ctx.tools.register(tool)
  // Prefix the model-facing blocks only, never mutate a JSON value, file or script output.
  ctx.on(
    'tools/post-execute',
    async (exec, result, next) => {
      const decision = await next()
      if (!exec.agent || exec.parent || exec.signal.aborted) return decision
      let label: string | undefined
      try {
        const h = open(exec.agent)
        await h.sync(exec.agent.session)
        label = h.resultLabel(exec.callId)
      } catch {
        // A storage error must never hide a successful tool outcome. The next pre-step
        // retries indexing before making any destructive change to the model view.
        ctx.logger.warn('Token Budget 索引暂不可写，保留工具原始结果。')
        return decision
      }
      if (!label || decision.kind !== 'accept' || decision.value !== undefined) return decision
      const content = decision.content ?? result.content
      return { ...decision, content: [{ type: 'text' as const, text: label }, ...content] }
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
        if (c.manual === 'none') c.manual = 'pending'
        return { kind: 'success', text: '已登记换窗请求。当前步骤结束后，模型有一次整理笔记的机会。' }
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
          c.manual = 'none'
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
    if (status === 'idle') controls.delete(agent)
  })
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    const c = controls.get(agent)
    if (!c || signal.aborted) return
    const history = open(agent)
    await history.sync(agent.session)
    const due = history.requested || measure(agent, history).stage === 'force'
    if (!due && c.manual === 'none') return
    if (!due && c.manual === 'pending') {
      // The user requested a switch during the final streamed response.
      agent.steer(notice('manual', manualText))
      return
    }
    // A plain-text response can consume the single manual opportunity.
    const out = await rebuild({
      agent,
      history,
      meter: ctx.tokenMeter,
      settings: svc.settings(),
      signal,
      requested: true,
    })
    c.manual = 'none'
    if (out) await ctx.sessions.flush(agent.session)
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
      const action = c.decide(b.stage, h.warned, h.requested)
      const notices: UserMessage[] = []
      if (action === 'rotate' || action === 'limit') {
        const out = await rebuild({
          agent,
          history: h,
          meter: ctx.tokenMeter,
          settings,
          signal,
          requested: true,
          pendingTokens: pending,
          continuing: !messages.some((m) => m.source.kind === 'user'),
        })
        c.manual = 'none'
        if (!out && action === 'limit')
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
        if (action === 'manual') {
          if (!messages.some(isManualNotice))
            notices.push(notice('manual', manualText + ' ' + noteStatus(h)))
        } else if (action === 'handoff') {
          notices.push(
            notice(
              'handoff',
              windowLabel +
                b.remaining +
                ' reserve tokens left. Save notes within this reserve, then call tools.new_context({}) alone via run_code. At the limit the window switches automatically. ' +
                noteStatus(h),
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
      if (decision.kind !== 'reject' && action === 'manual') c.manual = 'offered'
      if (decision.kind === 'reject' || !notices.length) return decision
      return { ...decision, messages: [...decision.messages, ...notices] }
    },
    { prepend: true },
  )
}
