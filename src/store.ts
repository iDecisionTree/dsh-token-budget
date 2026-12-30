import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-registry-ptc/types'
import type { ContentBlock, ImageBlock } from '@deepseek-ai/dsh-llm'
import { short, rank, type Priority } from './policy.ts'

type NoteKind = 'knowledge' | 'progress'
export type Note = {
  kind?: NoteKind // Unmarked notes in older sessions are knowledge notes.
  id: string
  version: number
  title: string
  content: string
  priority: Priority
  references: string[]
  archived: boolean
}
export type RecordKind = 'user' | 'assistant' | 'tool_call' | 'tool_result' | 'note' | 'handoff'
export interface Item {
  id: string
  win: number
  seq: number
  kind: RecordKind
  body: string
  name: string
}
export interface Filter {
  query?: string
  window?: number
  type?: RecordKind | 'image'
  limit?: number
  before?: number
}
export type NoteEdit = {
  kind?: NoteKind
  action: 'create' | 'update' | 'archive'
  id?: string
  title?: string
  content?: string
  priority?: Priority
  references?: string[]
}
export interface ToolMeta {
  version: 1
  note?: Note
  rotation?: 'confirm' | 'ready'
}
export const ref = (win: number, seq: number, tool = false) => 'w' + win + ':' + (tool ? 't' : 'e') + seq

export function plain(blocks: readonly ContentBlock[]) {
  return blocks
    .map((b) => {
      if (b.type === 'text') return b.text
      if (b.type === 'tool-call') return b.name + ' ' + b.arguments
      if (b.type === 'image' || b.type === 'file') return '[' + b.type + ']'
      return ''
    })
    .filter(Boolean)
    .join('\n')
}
export function validNote(x: unknown): x is Note {
  if (!x || typeof x !== 'object') return false
  const n = x as Note
  return (
    (n.kind === undefined || n.kind === 'knowledge' || n.kind === 'progress') &&
    typeof n.id === 'string' &&
    /^n\d+$/.test(n.id) &&
    Number.isSafeInteger(n.version) &&
    n.version > 0 &&
    typeof n.title === 'string' &&
    typeof n.content === 'string' &&
    typeof n.archived === 'boolean' &&
    Object.hasOwn(rank, n.priority) &&
    Array.isArray(n.references) &&
    n.references.every((r) => typeof r === 'string')
  )
}
export function toolMeta(event: SessionEvent): ToolMeta | undefined {
  if (event.type !== 'tool/result' && event.type !== 'tool/ptc-dispatch') return
  if (event.type === 'tool/result' ? event.data.message.isError : event.data.isError) return
  const m = event.data.meta as { tokenBudget?: ToolMeta } | undefined
  if (m?.tokenBudget?.version === 1) return m.tokenBudget
}

type PendingCall = { seq: number; name: string; root?: string; children?: string[] }

// Programs consume the original structured values. Only the outer result
// carries an index of the independently readable dispatches.
function label(id: string, call?: PendingCall) {
  const children = call?.children
  return '[ref:' + id + ']' + (children?.length ? '\n[tools: ' + children.join(', ') + ']' : '')
}
export function editNote(edit: NoteEdit, seq: number, old?: Note): Note {
  if (edit.action !== 'create' && !old) throw new Error('Unknown note id. Call read_notes first.')
  if (edit.action === 'create' && edit.id) throw new Error('create assigns its own id')
  if (old?.archived) throw new Error('This note is archived. Create a new note instead.')
  if (old && edit.kind && edit.kind !== (old.kind ?? 'knowledge'))
    throw new Error('Note type cannot change.')
  const n: Note = {
    kind: old?.kind ?? edit.kind ?? 'knowledge',
    id: old?.id ?? 'n' + seq,
    version: (old?.version ?? 0) + 1,
    title: edit.title?.trim() ?? old?.title ?? '',
    content: edit.content?.trim() ?? old?.content ?? '',
    priority: edit.priority ?? old?.priority ?? 'medium',
    archived: edit.action === 'archive',
    references: [...new Set(edit.references ?? old?.references ?? [])],
  }
  if (
    !validNote(n) ||
    !n.title ||
    !n.content ||
    n.title.length > 180 ||
    n.content.length > 12000 ||
    n.references.length > 32
  )
    throw new Error('Require title (1–180 chars), content (1–12000 chars) and up to 32 references.')
  return n
}

function database(file: string) {
  const db = new DatabaseSync(file)
  try {
    db.exec(
      'PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA temp_store=MEMORY;',
    )
    db.exec(
      'CREATE TABLE IF NOT EXISTS events(rowid INTEGER PRIMARY KEY, id TEXT UNIQUE, win INTEGER, seq INTEGER, kind TEXT, name TEXT, body TEXT);' +
        'CREATE INDEX IF NOT EXISTS history_window ON events(win,seq);CREATE INDEX IF NOT EXISTS event_seq ON events(seq);' +
        "CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(body, content='events',content_rowid='rowid',tokenize='trigram');" +
        'CREATE TABLE IF NOT EXISTS note_versions(id TEXT, version INTEGER, seq INTEGER, note TEXT, PRIMARY KEY(id,version));' +
        'CREATE TABLE IF NOT EXISTS windows(win INTEGER PRIMARY KEY,seq INTEGER,base INTEGER,origin TEXT);' +
        'CREATE TABLE IF NOT EXISTS refs(id TEXT,version INTEGER,related TEXT,PRIMARY KEY(id,version,related));' +
        'CREATE TABLE IF NOT EXISTS window_progress(win INTEGER PRIMARY KEY, snapshot TEXT NOT NULL);' +
        'CREATE TEMP TABLE session_images(id TEXT PRIMARY KEY, blocks TEXT NOT NULL);',
    )
    return db
  } catch (err) {
    db.close()
    throw err
  }
}

/** One file per session. A fork replays only the inherited log prefix, never a parent's current state.
 * Authoritative note changes are mirrored in successful write_note result metadata for crash recovery.
 * The query index and derived windows can be rebuilt without modifying the DSH log.
 */
export class History {
  private db: DatabaseSync
  private position = 0
  private initialized = false
  private busy: Promise<unknown> = Promise.resolve()
  private pending = new Map<string, PendingCall>()
  private closed = false
  win = 1
  base = 0
  private openingTools = 0
  private openingSystem = 0
  private firstRequestDone = false
  warned = 0
  turn: number | null = null
  untagged: string[] = []
  locked = false
  lastCheckpoint = -1
  private step?: { seq: number; withoutSearch?: string }
  private confirmation = -1
  private checkpoint?: { owner: string; snapshot: string }
  requested = false

  // The confirmation must be visible to a later model response. A sibling
  // tool call in the same batch cannot have seen it.
  get confirmationState() {
    if (this.confirmation < 0) return 'none'
    return (this.step?.seq ?? -1) > this.confirmation ? 'seen' : 'pending'
  }
  private resetRequests() {
    this.step = undefined
    this.requested = false
    this.confirmation = -1
  }
  constructor(root: string, sid: string) {
    const file =
      root === ':memory:' ? root : join(root, createHash('sha256').update(sid).digest('hex') + '.sqlite')
    if (root !== ':memory:') mkdirSync(root, { recursive: true, mode: 0o700 })
    try {
      this.db = database(file)
    } catch (e) {
      if (root === ':memory:' || !(e instanceof Error) || !/not a database|malformed/i.test(e.message))
        throw e
      const suffix = '.damaged-' + randomUUID()
      for (const ext of ['', '-wal', '-shm']) {
        try {
          renameSync(file + ext, file + ext + suffix)
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
      }
      this.db = database(file)
    }
  }
  close() {
    if (!this.closed) {
      this.closed = true
      this.db.close()
    }
  }
  sync(s: Pick<Session, 'readEvents' | 'seq'>) {
    const work = this.busy.then(async () => {
      if (this.closed) throw new Error('Session store closed')
      const end = s.seq
      if (this.initialized && end === this.position) return
      const batch = await s.readEvents(this.position as Session['seq'], end)
      if (batch.length !== end - this.position) throw new Error('Incomplete history snapshot')
      this.ingest(batch)
    })
    this.busy = work.catch(() => {})
    return work
  }
  // PTC resolves the JS promise before the optional log writer appends the
  // dispatch. Wait for earlier mutations in this program, never for our own
  // result or a later sibling. Don't act on stale state if logging stalls.
  async syncTool(session: Session, callId: string, signal: AbortSignal) {
    for (let wait = 4; ; wait *= 2) {
      await this.sync(session)
      signal.throwIfAborted()
      const current = this.pending.get(callId)
      if (
        !current?.root ||
        !Array.from(this.pending.values()).some(
          (p) =>
            p.root === current.root &&
            p.seq < current.seq &&
            (p.name === 'write_note' || p.name === 'new_context'),
        )
      )
        return
      if (wait > 2048)
        throw new Error('Earlier note or window request still being recorded. Retry in a later step.')
      await delay(wait, undefined, { signal })
    }
  }
  private ingest(batch: readonly SessionEvent[]) {
    const db = this.db
    if (
      this.initialized &&
      batch.every(
        (e) =>
          ![
            'step/end',
            'request/header',
            'system/message',
            'tool/call',
            'tool/result',
            'tool/ptc-dispatch-start',
            'tool/ptc-dispatch',
            'user/message',
            'assistant/message',
            'turn/start',
            'turn/end',
            'session/end-seed',
            'compaction/start',
            'compaction/end',
          ].includes(e.type),
      )
    ) {
      this.position += batch.length
      return
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      // Reconstruct on first open, including after interrupted writes and fork/rewind.
      if (!this.initialized) {
        db.exec(
          "INSERT INTO history_fts(history_fts) VALUES('delete-all'); DELETE FROM events; DELETE FROM windows; DELETE FROM window_progress; DELETE FROM note_versions; DELETE FROM refs; DELETE FROM session_images;",
        )
        this.win = 1
        this.base = 0
        this.openingTools = this.openingSystem = 0
        this.firstRequestDone = false
        this.turn = null
        this.warned = 0
        this.locked = false
        this.checkpoint = undefined
        this.resetRequests()
        this.lastCheckpoint = -1
        this.untagged = []
        this.pending.clear()
      }
      const insert = db.prepare('INSERT INTO events(id,win,seq,kind,name,body) VALUES(?,?,?,?,?,?)')
      const index = db.prepare('INSERT INTO history_fts(rowid,body) VALUES(?,?)')
      const media = db.prepare('INSERT INTO session_images VALUES(?,?)')
      // Only index handles from original messages in this session, never paths in model input.
      const images = (id: string, content: readonly ContentBlock[]) => {
        const refs = content.filter((b) => b.type === 'image' && b.attachment?.attachmentId)
        if (refs.length) media.run(id, JSON.stringify(refs))
      }
      const add = (id: string, seq: number, kind: RecordKind, body: string, name = '') => {
        const row = insert.run(id, this.win, seq, kind, name, body)
        index.run(row.lastInsertRowid, body)
      }
      for (const e of batch) {
        const seq = e.seq,
          eid = ref(this.win, seq)
        switch (e.type) {
          case 'request/header':
            if (!this.firstRequestDone && this.win === 1) {
              const tools = e.data.header.tools
              this.openingTools = tools?.length ? Math.ceil(JSON.stringify(tools).length / 4) + 4 : 0
              this.base = this.openingSystem + this.openingTools
            }
            break
          case 'system/message':
            if (!this.firstRequestDone && this.win === 1) {
              this.openingSystem += Math.ceil(plain(e.data.message.content).length / 4)
              this.base = this.openingSystem + this.openingTools
            }
            break
          case 'step/end':
            this.step = undefined
            break
          case 'turn/start':
            this.turn = e.data.turn
            this.resetRequests()
            break
          case 'turn/end':
            this.turn = null
            this.resetRequests()
            break
          case 'session/end-seed':
            this.locked = false
            this.resetRequests()
            break
          case 'compaction/start':
            this.checkpoint = undefined
            this.locked = true
            break
          case 'compaction/end':
            if (!e.data.error && this.checkpoint?.owner === e.data.compactionId)
              db.prepare('INSERT INTO window_progress VALUES(?,?)').run(
                this.win,
                this.checkpoint.snapshot,
              )
            this.checkpoint = undefined
            this.locked = false
            break
          case 'user/message': {
            const m = e.data,
              body = plain(m.content)
            if (m.source.kind === 'compact-checkpoint') {
              // Derive the cursor from the replacement itself, never from a speculative summary.
              if (this.locked && body.startsWith('<tb-window ')) {
                const { progress, added } = this.notebook()
                // Freeze the outgoing version before advancing the window. No
                // copied note text and no dependence on the current live note.
                this.checkpoint = {
                  owner: m.source.compactionId,
                  snapshot: JSON.stringify({
                    from: this.win,
                    progress: progress
                      ? {
                          id: progress.id,
                          version: progress.version,
                          updated: progress.seq > this.lastCheckpoint,
                          references: added,
                        }
                      : null,
                  }),
                }
              }
              this.untagged = []
              this.win++
              this.warned = 0
              this.resetRequests()
              this.lastCheckpoint = seq
              const header = /^<tb-window base="(\d+)">/.exec(body)
              this.base = header
                ? Number(header[1])
                : this.openingSystem + this.openingTools + Math.ceil(body.length / 4)
              db.prepare('INSERT INTO windows VALUES(?,?,?,?)').run(
                this.win,
                seq,
                this.base,
                header ? 'local' : 'compact',
              )
              add(ref(this.win, seq), seq, 'handoff', body)
            } else if (m.source.kind === 'user') {
              add(eid, seq, 'user', body)
              images(eid, m.content)
            } else if (m.source.kind === 'token-budget') {
              if (body.startsWith('[Budget:handoff]')) this.warned = 3
              if (body.startsWith('[Budget:prepare]')) this.warned = Math.max(this.warned, 2)
              if (body.startsWith('[Budget:notes]')) this.warned = Math.max(this.warned, 1)
            }
            break
          }
          case 'assistant/message': {
            this.firstRequestDone = true
            this.untagged = []
            const blocks = e.data.message.content
            const body = plain(blocks)
            // The current program contains the literal search query. Its
            // individual non-search dispatches are indexed separately.
            const visible = blocks.filter(
              (b) => b.type !== 'tool-call' || (b.name !== 'search_history' && b.name !== 'run_code'),
            )
            this.step = {
              seq,
              withoutSearch: visible.length === blocks.length ? undefined : plain(visible),
            }
            if (body) add(eid, seq, 'assistant', body)
            break
          }
          case 'tool/call':
          case 'tool/ptc-dispatch-start': {
            const d = e.data
            this.step ??= { seq }
            const nested = 'subCallId' in d
            this.pending.set(nested ? d.subCallId : d.callId, {
              seq,
              name: d.name,
              root: nested ? d.rootCallId : undefined,
            })
            add(
              eid,
              seq,
              'tool_call',
              d.name + ' ' + (nested ? JSON.stringify(d.arguments) : d.arguments),
              d.name,
            )
            break
          }
          case 'tool/result':
          case 'tool/ptc-dispatch': {
            const d = e.data
            const nested = 'subCallId' in d
            const callId = nested ? d.subCallId : d.message.toolCallId
            const call = this.pending.get(callId)
            const paired =
              call &&
              (nested ? call.root === d.rootCallId && call.name === d.name : call.root === undefined)
            if (paired) this.pending.delete(callId)
            const id = ref(this.win, paired ? call.seq : seq, !!paired)
            const content = nested ? d.content : d.message.content
            images(id, content)
            const meta = paired ? toolMeta(e) : undefined
            let body = plain(content)
            if (nested) {
              const root = this.pending.get(d.rootCallId)
              let entry = d.name + '=' + id + (d.isError ? ' error' : '')
              if (call?.name === 'new_context' && meta?.rotation === 'confirm')
                entry += ' confirmation required: save notes or ask again next step'
              if (root) (root.children ??= []).push(entry)
              else this.untagged.push(entry)
            } else {
              const prefix = label(id, call)
              if (body === prefix) body = ''
              else if (body.startsWith(prefix + '\n')) body = body.slice(prefix.length + 1)
              else this.untagged.push((call?.name ?? 'result') + '=' + id, ...(call?.children ?? []))
            }
            add(id, seq, 'tool_result', body, paired ? call.name : undefined)
            if (call?.name === 'write_note' && validNote(meta?.note)) {
              const n = meta.note
              db.prepare('INSERT INTO note_versions VALUES(?,?,?,?)').run(
                n.id,
                n.version,
                seq,
                JSON.stringify(n),
              )
              for (const r of n.references)
                db.prepare('INSERT INTO refs VALUES(?,?,?)').run(n.id, n.version, r)
              add(n.id + ':v' + n.version, seq, 'note', n.title + '\n' + n.content, n.id)
            }
            if (call?.name === 'new_context') {
              if (meta?.rotation === 'ready') this.requested = true
              if (meta?.rotation === 'confirm' && this.confirmation < 0) this.confirmation = seq
            }
            break
          }
        }
      }
      db.exec('COMMIT')
      this.position += batch.length
      this.initialized = true
    } catch (e) {
      db.exec('ROLLBACK')
      this.position = 0
      this.initialized = false
      throw e
    }
  }
  resultLabel(callId: string) {
    const call = this.pending.get(callId)
    if (call) return label(ref(this.win, call.seq, true), call)
  }
  users(): Item[] {
    return this.db
      .prepare("SELECT * FROM events WHERE kind='user' ORDER BY seq")
      .all() as unknown as Item[]
  }
  byEvent(seq: number): Item | undefined {
    return this.db.prepare("SELECT * FROM events WHERE seq=? AND kind!='note' LIMIT 1").get(seq) as
      | Item
      | undefined
  }
  find(id: string): Item | undefined {
    if (/^n\d+$/.test(id)) {
      const note = this.note(id)
      if (!note) return
      id += ':v' + note.version
    }
    return this.db.prepare('SELECT id,win,seq,kind,name,body FROM events WHERE id=?').get(id) as
      | Item
      | undefined
  }
  images(id: string): ImageBlock[] {
    const row = this.db.prepare('SELECT blocks FROM session_images WHERE id=?').get(id)
    return row ? JSON.parse(String(row.blocks)) : []
  }
  note(id: string, version?: number): Note | undefined {
    const row =
      version === undefined
        ? this.db
            .prepare('SELECT note FROM note_versions WHERE id=? ORDER BY version DESC LIMIT 1')
            .get(id)
        : this.db.prepare('SELECT note FROM note_versions WHERE id=? AND version=?').get(id, version)
    if (row) return JSON.parse(String(row.note))
  }
  notes(includeArchived = false) {
    const rows = this.db
      .prepare(
        'SELECT seq,note FROM note_versions n WHERE version=(SELECT max(version) FROM note_versions v WHERE n.id=v.id) ORDER BY seq DESC',
      )
      .all()
    return rows
      .map((r) => ({ ...(JSON.parse(String(r.note)) as Note), seq: Number(r.seq) }))
      .filter((n) => includeArchived || !n.archived)
  }
  notebook() {
    const notes = this.notes()
    const progress = notes.find((n) => n.kind === 'progress')
    const changed = notes.some((n) => n.seq > this.lastCheckpoint)
    let added: string[] = []
    if (progress && progress.seq > this.lastCheckpoint) {
      // Compare against the boundary, not the penultimate edit. Rewriting the
      // same references several times must not erase a new selection.
      const row = this.db
        .prepare('SELECT note FROM note_versions WHERE id=? AND seq<=? ORDER BY version DESC LIMIT 1')
        .get(progress.id, this.lastCheckpoint)
      const previous: Note | undefined = row && JSON.parse(String(row.note))
      added = progress.references.filter((id) => !previous?.references.includes(id))
    }
    return { notes, progress, changed, added }
  }
  snapshot(item: Pick<Item, 'kind' | 'win'>) {
    if (item.kind !== 'handoff') return
    const row = this.db.prepare('SELECT snapshot FROM window_progress WHERE win=?').get(item.win)
    return row && JSON.parse(String(row.snapshot))
  }
  search(filter: Filter) {
    const q = filter.query?.trim() ?? ''
    if (q.length > 512 || q.includes('\0')) throw new Error('Invalid search text')
    const args: SQLInputValue[] = [],
      conditions: string[] = []
    const indexed = [...q].length >= 3
    if (q) {
      if (indexed) {
        conditions.push('rowid IN (SELECT rowid FROM history_fts WHERE history_fts MATCH ?)')
        args.push('"' + q.replaceAll('"', '""') + '"')
      } else {
        conditions.push('instr(lower(body),lower(?)) > 0')
        args.push(q)
      }
    }
    if (filter.type === 'image') conditions.push('id IN (SELECT id FROM session_images)')
    for (const [field, v] of [
      ['win', filter.window],
      ['kind', filter.type === 'image' ? undefined : filter.type],
    ] as const) {
      if (v !== undefined) {
        conditions.push(field + '=?')
        args.push(v)
      }
    }
    if (filter.before !== undefined) {
      conditions.push('seq<?')
      args.push(filter.before)
    }
    // Hide this step's searches only in the query view. Other calls and
    // assistant text still count, and exact-ID reads keep their original bytes.
    const step = this.step
    if (step) {
      conditions.push(
        "NOT (seq>=? AND name IN ('search_history','run_code') AND kind IN ('tool_call','tool_result'))",
      )
      args.push(step.seq)
      if (step.withoutSearch !== undefined) {
        conditions.push('(seq<>? OR (length(?)>0 AND instr(lower(?),lower(?))>0))')
        args.push(step.seq, step.withoutSearch, step.withoutSearch, q)
      }
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
    const limit = Math.min(25, Math.max(1, Math.floor(filter.limit ?? 8)))
    const rows = this.db
      .prepare(
        'SELECT id,win,seq,kind,name,body FROM events' +
          where +
          ' ORDER BY seq DESC, rowid DESC LIMIT ?',
      )
      .all(...args, limit) as unknown as Item[]
    return rows.map(({ body, ...item }) => {
      if (step && item.seq === step.seq && step.withoutSearch !== undefined) body = step.withoutSearch
      const at = q ? Math.max(0, body.toLowerCase().indexOf(q.toLowerCase()) - 72) : 0
      const count = this.images(item.id).length
      return {
        ...item,
        snapshot: this.snapshot(item),
        ...(count ? { image_count: count } : {}),
        preview: (at ? '…' : '') + short(body.slice(at), 240),
      }
    })
  }
}
