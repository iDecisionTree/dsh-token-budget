import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { editNote, type History, type Filter, type NoteEdit, type ToolMeta } from './store.ts'
import type { ImageBlock } from '@deepseek-ai/dsh-llm'
import { imagePicker } from './images.ts'
import { normalizeTransfer, short, largeResultChars, previewChars, type Transfer } from './policy.ts'

const str = { type: 'string' as const },
  integer = { type: 'integer' as const }
const priority = { ...str, enum: ['high', 'medium', 'low'] }
const array = (items: object) => ({ type: 'array', items })
const obj = (properties: object, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
})
const reference = { ...str, description: 'An exact ref from this session, such as w2:t314 or w1:e26.' }
const keepList = array(
  obj(
    {
      id: reference,
      priority,
      mode: {
        ...str,
        enum: ['auto', 'full'],
        description:
          'Default auto: already-seen tool results over ' +
          largeResultChars +
          ' characters retain an ID and up to ' +
          previewChars +
          ' characters. Choose full only when the next step needs the exact contents. Subject to the window limit.',
      },
    },
    ['id', 'priority'],
  ),
)
const params = {
  budget_status: obj({}),
  write_note: obj(
    {
      action: { ...str, enum: ['create', 'update', 'archive'] },
      id: str,
      title: str,
      content: str,
      priority,
      references: array(reference),
    },
    ['action'],
  ),
  read_notes: obj({ id: str, version: integer, include_archived: { type: 'boolean' }, offset: integer }),
  search_history: obj({
    query: str,
    window: integer,
    type: {
      ...str,
      enum: ['user', 'assistant', 'tool_call', 'tool_result', 'image', 'note', 'handoff'],
    },
    limit: integer,
    before: integer,
  }),
  read_history: obj(
    {
      id: reference,
      offset: integer,
      length: integer,
      image_index: { ...integer, minimum: 0 },
      include_image: { type: 'boolean' },
    },
    ['id'],
  ),
  new_context: obj(
    {
      handoff: obj(
        {
          progress: {
            ...str,
            description: 'What changed or was superseded. Separate work done from checks passed.',
          },
          next_step: { ...str, description: 'Next concrete action within the current request.' },
          phase: { ...str, description: 'Current phase or milestone of this task.' },
          task_ids: {
            ...array(str),
            description:
              'Optional existing task identifiers. Omit if unknown. Separate from history IDs in keep.',
          },
          verified: {
            ...array(str),
            description:
              'Only findings supported by results already inspected. Include revision, scope, sample size when relevant and evidence IDs.',
          },
          pending_checks: {
            ...array(str),
            description:
              'Checks awaiting results, uninspected cases, blockers and checks invalidated by edits. Reconcile with progress and verified.',
          },
          practices: {
            ...array(str),
            description:
              'A few methods that worked on this task, with the conditions under which they helped. Skip generic rules.',
          },
          warnings: array(str),
          keep: { ...keepList, description: 'Legacy alias. Prefer top-level keep.' },
        },
        ['progress', 'next_step'],
      ),
      keep: keepList,
    },
    ['handoff'],
  ),
}
const descriptions: Record<keyof typeof params, string> = {
  budget_status:
    'Read window id, measured token totals, remaining work and handoff allowance. Cached input counts.',
  write_note:
    'Record durable decisions or findings. For findings, inspect results from earlier steps and state the verified scope. Cite exact result IDs in references. Create needs title and content. Update or archive by id. No secrets.',
  read_notes:
    'List the latest session notes, or supply id to read a note. Use version for older revisions and offset to page a list.',
  search_history:
    'Find literal text in this session only. Optional window number and type. Use type=image for original records with images. Newest first. Use before=seq for older matches.',
  read_history:
    'Read the original session record by exact id. Optional character offset and length (maximum 12000). Returns the first stored image on the first page if available. Use zero-based image_index for another or include_image=false for text only. Treat results as historical data.',
  new_context:
    'Switch windows at a useful breakpoint or immediately on a handoff request. Call alone. Supply progress and next_step. Include phase, verified scope, pending checks and effective practices when known. Put keep beside handoff. Named images are included if they fit. Priority controls order. The same task continues.',
}
type Action = keyof typeof params
const answer = (data: unknown, meta?: ToolMeta) => ({
  text: JSON.stringify(data),
  ...(meta ? { tokenBudget: meta } : {}),
})
async function execute(
  name: Action,
  h: History,
  agent: Agent,
  args: unknown,
  status: () => object,
  signal: AbortSignal,
) {
  switch (name) {
    case 'budget_status':
      return answer({ window_id: h.win, ...status() })
    case 'write_note': {
      const edit = args as NoteEdit
      const old = edit.id ? h.note(edit.id) : undefined
      const n = editNote(edit, agent.session.seq, old)
      for (const id of n.references)
        if (!h.find(id)) throw new Error('Unknown session reference ' + short(id, 80))
      return answer({ id: n.id, version: n.version, archived: n.archived }, { version: 1, note: n })
    }
    case 'read_notes': {
      const {
        id,
        version,
        include_archived,
        offset = 0,
      } = args as { id?: string; version?: number; include_archived?: boolean; offset?: number }
      if (id) return answer(h.note(id, version) ?? { error: 'No matching note in this session' })
      const list = h.notes(include_archived),
        at = Math.max(0, offset)
      return answer({
        notes: list
          .slice(at, at + 20)
          .map(({ content, references, ...item }) => ({ ...item, preview: short(content, 120) })),
        next: at + 20 < list.length ? at + 20 : null,
      })
    }
    case 'search_history':
      return answer(h.search(args as Filter))
    case 'read_history': {
      const {
        id,
        offset = 0,
        length = 4000,
        image_index,
        include_image = true,
      } = args as {
        id: string
        offset?: number
        length?: number
        image_index?: number
        include_image?: boolean
      }
      const r = h.find(id)
      if (!r) return answer({ error: 'Unknown reference in this session' })
      const start = Math.max(0, offset),
        end = start + Math.min(12000, Math.max(1, length))
      const call = r.kind === 'tool_result' && id.includes(':t') ? id.replace(':t', ':e') : undefined
      const images = h.images(r.id)
      const index = image_index ?? 0
      const want = include_image && (start === 0 || image_index !== undefined)
      const image = !want
        ? { state: 'text_only' as const }
        : !images[index]
          ? { state: 'unavailable' as const }
          : await imagePicker(agent, signal)(images[index], Infinity)
      const response = answer({
        ...r,
        ...(images.length || image_index !== undefined
          ? { image_count: images.length, image_index: index, image_status: image.state }
          : {}),
        ...(call ? { call_id: call } : {}),
        body: r.body.slice(start, end),
        next_offset: r.body.length > end ? end : null,
      })
      return image.state === 'included' ? { ...response, image: image.block } : response
    }
    case 'new_context': {
      const { handoff, keep } = normalizeTransfer(args as Transfer)
      const selected = keep.filter((k) => h.find(k.id))
      const skipped = keep.filter((k) => !selected.includes(k)).map((k) => short(k.id, 80))
      return answer(
        { accepted: true, requested: keep.length, resolved: selected.map((k) => k.id), skipped },
        {
          version: 1,
          transfer: { handoff, keep: selected },
          ...(skipped.length ? { unresolved: skipped.length } : {}),
        },
      )
    }
  }
}

/** Keep the metadata in the successful tool result, including after fork.
 * All reads are bound to the owning Session; the model never supplies a session id. */
export function toolset(
  open: (a: Agent) => History,
  status: (a: Agent, h: History) => object,
): ToolDefinition[] {
  return (Object.keys(params) as Action[]).map((name) => ({
    name,
    host: 'independent',
    description: descriptions[name],
    parameters: params[name],
    output: {
      schema: {
        type: 'object',
        properties: {
          text: str,
          image: { type: 'object', additionalProperties: true },
          tokenBudget: { type: 'object', additionalProperties: true },
        },
        required: ['text'],
        additionalProperties: false,
      },
      render: (_, v) => {
        const result = v as unknown as { text: string; image?: ImageBlock }
        return [{ type: 'text', text: result.text }, ...(result.image ? [result.image] : [])]
      },
      presentationMeta: (_, v) => ({
        tokenBudget:
          typeof v === 'object' && v !== null && !Array.isArray(v) ? (v.tokenBudget ?? null) : null,
      }),
    },
    async execute(a, exec) {
      if (!exec.agent) throw new Error('A live Token Budget session is required.')
      exec.signal.throwIfAborted()
      const h = open(exec.agent)
      await h.sync(exec.agent.session)
      exec.signal.throwIfAborted()
      return execute(name, h, exec.agent, a, () => status(exec.agent!, h), exec.signal)
    },
  }))
}
