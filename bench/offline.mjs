import { LlmAdapter } from '@deepseek-ai/dsh-llm'
/** Preflight tests use the real DSH executor and native read, with a scripted transport. */
export class Offline extends LlmAdapter {
  constructor(get) {
    super()
    this.get = get
  }
  async resolveModel(provider, id) {
    return { provider, id, name: id, context: { contextWindow: 524288 }, defaultMaxTokens: 4096 }
  }
  async *stream() {
    const { stage, turn } = this.get()
    const files = turn === 1 ? stage.files : []
    const blocks = files.length
      ? files.map((name, i) => ({
          type: 'tool-call',
          name: 'read',
          id: 'call_' + stage.id + '_' + i,
          arguments: JSON.stringify({ file_path: name }),
        }))
      : [{ type: 'text', text: JSON.stringify(stage.expected) }]
    for (const [index, b] of blocks.entries()) {
      yield { type: 'block-start', index, blockType: b.type }
      if (b.type === 'text') yield { type: 'text-delta', index, text: b.text }
      else yield { type: 'tool-call-delta', index, id: b.id, name: b.name, argumentsDelta: b.arguments }
      yield { type: 'block-end', index, block: b }
    }
    yield { type: 'usage', usage: { inputTokens: 10000, outputTokens: 100, cacheReadTokens: 1500 } }
    yield { type: 'finish', reason: { kind: files.length ? 'tool-calls' : 'stop' } }
  }
}
