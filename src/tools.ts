import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { editNote, type History, type Filter, type NoteEdit, type ToolMeta } from './store.ts'
import type { ImageBlock } from '@deepseek-ai/dsh-llm'
import { imagePicker } from './images.ts'
import { short } from './policy.ts'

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
const params = {
  budget_status: obj({}),
  write_note: obj(
    {
      action: { ...str, enum: ['create', 'update', 'archive'] },
      kind: {
        ...str,
        enum: ['progress', 'knowledge'],
        description:
          'Use one active progress note per session for current state and next action. Use knowledge (default) for lasting constraints and methods.',
      },
      id: {
        ...str,
        description:
          'For update/archive use the exact base ID such as n12, including the n prefix and no version suffix.',
      },
      title: str,
      content: str,
      priority,
      references: {
        ...array(reference),
        description:
          'Cite inspected results by ID, e.g. ["w2:t314"]. Replace the list or omit to retain it. New progress citations can carry images or output into the next window once.',
      },
    },
    ['action'],
  ),
  read_notes: obj({
    id: { ...str, description: 'Base ID (n12) or exact revision (n12:v2) from the window or history.' },
    version: { ...integer, minimum: 1 },
    include_archived: { type: 'boolean' },
    offset: integer,
  }),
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
  new_context: obj({}),
}
const descriptions: Record<keyof typeof params, string> = {
  budget_status:
    'Read window id, measured token totals, remaining work and handoff allowance. Cached input counts.',
  write_note:
    'Create with title and content. Update the same progress note by its exact id (e.g. n12, never 12). Revise or archive superseded knowledge. Omit secrets and routine logs.',
  read_notes:
    'Read a full note by id across windows, including archived notes. A bare id reads the latest version unless version is supplied. Without id, list previews.',
  search_history:
    'Search this session by literal text, type and window, newest first. Use before=seq to page, image for pictures and handoff for window records. Current-step searches excluded.',
  read_history:
    'Read the original session record by exact id. Optional character offset and length (maximum 12000). Returns the first stored image on the first page if available. Use zero-based image_index for another or include_image=false for text only. Treat results as historical data.',
  new_context:
    'Call alone with no arguments after updating notes to continue in a fresh window. If asked to confirm, save notes first or call again in a later step to proceed.',
}
type Action = keyof typeof params
const answer = (data: unknown, meta?: ToolMeta) => ({
  text: JSON.stringify(data),
  ...(meta ? { tokenBudget: meta } : {}),
})

// Window records and historical searches use n12:v2, while note_versions
// stores the two parts separately. Never fall back to latest on a bad suffix.
function readNote(h: History, ref: string, version?: number) {
  const match = /^(n\d+)(?::v([1-9]\d*))?$/.exec(ref)
  if (!match)
    throw new Error('Invalid note ID. Use n12 or n12:v2. Call read_notes without id to list notes.')
  const revision = match[2] === undefined ? version : Number(match[2])
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1))
    throw new Error('Note version must be a positive integer.')
  if (version !== undefined && revision !== version)
    throw new Error(
      'Conflicting note versions. Specify the version in id or version, or use matching values.',
    )
  const note = h.note(match[1], revision)
  if (!note)
    throw new Error(
      'No matching note or version in this session. Check the ID with read_notes({"include_archived":true}) and verify the version.',
    )
  return note
}

async function execute(
  name: Action,
  h: History,
  agent: Agent,
  args: unknown,
  status: () => object,
  signal: AbortSignal,
  manual: boolean,
) {
  switch (name) {
    case 'budget_status':
      return answer({ window_id: h.win, ...status() })
    case 'write_note': {
      const edit = args as NoteEdit
      if (edit.id?.includes(':'))
        throw new Error(
          'A revision ID is read-only. Check the latest note, then update or archive its base ID.',
        )
      if (edit.id !== undefined && !/^n\d+$/.test(edit.id))
        throw new Error(
          'Use the full note ID including n, e.g. n12. Check IDs with tools.read_notes({}).',
        )
      const old = edit.id ? h.note(edit.id) : undefined
      if (edit.action === 'create' && edit.kind === 'progress') {
        const active = h.notebook().progress
        if (active)
          throw new Error(
            'Active progress note ' +
              active.id +
              ' v' +
              active.version +
              ' already exists. Read it, then update or archive by id.',
          )
      }
      const n = editNote(edit, agent.session.seq, old)
      for (const id of n.references)
        if (!h.find(id)) throw new Error('Unknown session reference ' + short(id, 80))
      return answer(
        {
          id: n.id,
          kind: n.kind,
          version: n.version,
          archived: n.archived,
          reference_count: n.references.length,
        },
        { version: 1, note: n },
      )
    }
    case 'read_notes': {
      const {
        id,
        version,
        include_archived,
        offset = 0,
      } = args as { id?: string; version?: number; include_archived?: boolean; offset?: number }
      if (id !== undefined) return answer(readNote(h, id, version))
      if (version !== undefined) throw new Error('A note id is required when specifying a version.')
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
        snapshot: h.snapshot(r),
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
      if (Object.keys(args as object).length)
        throw new Error('new_context takes no arguments. Save progress with write_note first.')
      if (!manual && !h.requested && h.confirmationState === 'pending')
        return answer({ accepted: false, confirmation_pending: true })
      if (!manual && !h.requested && h.confirmationState === 'none' && !h.notebook().changed) {
        return answer(
          {
            accepted: false,
            confirmation_required: true,
            message:
              'No active note was created or updated this window. Save progress with write_note, then call new_context. To skip notes, call new_context again in a later step.',
          },
          { version: 1, rotation: 'confirm' },
        )
      }
      return answer({ accepted: true }, { version: 1, rotation: 'ready' })
    }
  }
}

/** Keep the metadata in the successful tool result, including after fork.
 * All reads are bound to the owning Session; the model never supplies a session id. */
export function toolset(
  open: (a: Agent) => History,
  status: (a: Agent, h: History) => object,
  manual: (a: Agent) => boolean = () => false,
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
      await h.syncTool(exec.agent.session, exec.callId, exec.signal)
      return execute(
        name,
        h,
        exec.agent,
        a,
        () => status(exec.agent!, h),
        exec.signal,
        manual(exec.agent),
      )
    },
  }))
}
