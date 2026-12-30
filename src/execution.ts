import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { JobSettledData } from '@deepseek-ai/dsh-jobs/types'
import type { History, Item } from './store.ts'

export type Execution = { tool: string; id: string; status: 'ok' | 'error'; process?: string }
export type Visibility = { selected: string[]; previews: string[]; references?: string[] }

// A shell can return normally while its process exits nonzero. Never interpret
// stdout, a nested tool's output or an assistant's account as an exit code.
function processOutcome(job?: JobSettledData) {
  if (!job) return 'unknown'
  if (job.status === 'killed' || job.status === 'failed') return job.status
  if (job.status !== 'completed' || !job.producerReported) return 'unknown'
  const match = /^exit code: (-?\d{1,10})(?:;|$)/.exec(job.detail ?? '')
  return match ? 'exit=' + Number(match[1]) : 'unknown'
}

/** Only use observed, paired results. Never copy tool arguments, bodies or model claims. */
export function executions(
  events: readonly SessionEvent[],
  since: number,
  lookup: (seq: number) => Item | undefined,
) {
  const result: Execution[] = []
  const jobs = new Map<string, JobSettledData | null>()
  for (let i = since + 1; i < events.length; i++) {
    const e = events[i]
    if (e.type !== 'job/settled' || !e.data.toolCall) continue
    const { callId, rootCallId } = e.data.toolCall
    const key = JSON.stringify([rootCallId, callId])
    jobs.set(key, jobs.has(key) ? null : e.data)
  }
  for (let i = events.length - 1; i > since && result.length < 16; i--) {
    const e = events[i]
    if (
      e.type === 'turn/start' ||
      e.type === 'turn/end' ||
      (e.type === 'user/message' && e.data.source.kind === 'user')
    )
      break
    if (e.type !== 'tool/result' && e.type !== 'tool/ptc-dispatch') continue
    const item = lookup(e.seq)
    if (item?.kind !== 'tool_result' || item.name === 'new_context' || !/^w\d+:t\d+$/.test(item.id))
      continue
    const data = e.data
    const nested = 'subCallId' in data
    const callId = nested ? data.subCallId : data.message.toolCallId
    const job = jobs.get(JSON.stringify([nested ? data.rootCallId : callId, callId]))
    const shell = item.name === 'pwsh' || item.name === 'bash'
    result.push({
      tool: /^[a-zA-Z0-9_.-]{1,48}$/.test(item.name) ? item.name : 'tool',
      id: item.id,
      status: (nested ? data.isError : data.message.isError) ? 'error' : 'ok',
      ...(shell ? { process: processOutcome(job?.kind === item.name ? job : undefined) } : {}),
    })
  }
  return result.reverse()
}

const memoryTools = new Set([
  'budget_status',
  'read_history',
  'search_history',
  'write_note',
  'read_notes',
])

/** A receipt is a place to check, never an inference that verification passed.
 * Bound the scan and the prompt, and never replay commands, output or filenames. */
export async function recentEvidence(session: Session, history: History) {
  const end = session.seq
  const from = Math.max(0, history.lastCheckpoint + 1, end - 128)
  const events = await session.readEvents(from as Session['seq'], end)
  if (end !== session.seq) return ''
  const refs = executions(events, -1, (seq) => history.byEvent(seq))
    .filter((item) => !memoryTools.has(item.tool))
    .slice(-3)
    .map(({ id, tool, status, process }) =>
      [id, tool, status === 'error' ? 'error' : 'returned', process].filter(Boolean).join(' '),
    )
  return refs.length ? 'Inspect before citing: ' + refs.join(', ') : ''
}

export const continuity =
  'This is the same request in progress. Completed steps still count. Use the existing results or handoff if sufficient. Recheck if necessary, if data changed, or if the user asks for a fresh check. A tool result does not imply task completion.'
/** The last receipts win when space is scarce. This metadata is optional:
 * a receipt must never displace a complete unread result or block a handoff. */
export function fitExecution(
  items: Execution[],
  coverage: Visibility,
  room: number,
  cost: (value: string) => number,
) {
  for (let offset = 0; offset < items.length; offset++) {
    const text = executionText(items.slice(offset), coverage)
    const size = cost(text) + 8
    if (size <= room) return { text, size }
  }
  return { text: undefined, size: 0 }
}

export function executionText(items: Execution[], coverage: Visibility, guide = true) {
  if (!items.length) return ''
  const lines = items.map((item) => {
    const text =
      coverage.references?.includes(item.id) || !coverage.selected.includes(item.id)
        ? 'history_only'
        : coverage.previews.includes(item.id)
          ? 'preview'
          : 'full'
    const state =
      item.process === undefined
        ? item.status
        : (item.status === 'ok' ? 'returned' : 'error') + ' ' + item.process
    return [item.tool, state, text, item.id].join(' ')
  })
  return [
    '<tb-execution>',
    'Recent tools: tool, return status, shell outcome if applicable, text coverage, history ID. A returned tool does not imply exit=0.',
    ...lines,
    ...(guide ? [continuity] : []),
    '</tb-execution>',
  ].join('\n')
}
