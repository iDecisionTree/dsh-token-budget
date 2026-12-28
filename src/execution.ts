import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { Item } from './store.ts'

export type Execution = { tool: string; id: string; status: 'ok' | 'error' }
export type Visibility = { selected: string[]; previews: string[]; references?: string[] }

/** Only use observed, paired results. Never copy tool arguments, bodies or model claims. */
export function executions(
  events: readonly SessionEvent[],
  since: number,
  lookup: (seq: number) => Item | undefined,
) {
  const result: Execution[] = []
  for (let i = events.length - 1; i > since && result.length < 16; i--) {
    const e = events[i]
    if (
      e.type === 'turn/start' ||
      e.type === 'turn/end' ||
      (e.type === 'user/message' && e.data.source.kind === 'user')
    )
      break
    if (e.type !== 'tool/result') continue
    const item = lookup(e.seq)
    if (item?.kind !== 'tool_result' || item.name === 'new_context' || !/^w\d+:t\d+$/.test(item.id))
      continue
    result.push({
      tool: /^[a-zA-Z0-9_.-]{1,48}$/.test(item.name) ? item.name : 'tool',
      id: item.id,
      status: e.data.message.isError ? 'error' : 'ok',
    })
  }
  return result.reverse()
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
    return [item.tool, item.status, text, item.id].join(' ')
  })
  return [
    '<tb-execution>',
    'Recent tool calls for this user request (tool, return status, result text here, read_history ID):',
    ...lines,
    ...(guide ? [continuity] : []),
    '</tb-execution>',
  ].join('\n')
}
