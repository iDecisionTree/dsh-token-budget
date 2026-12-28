import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock, ImageBlock } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-attachment'

export type ImageState = 'missing' | 'unsupported' | 'limit' | 'budget' | 'duplicate'
export type ImageResult = { state: 'included'; block: ImageBlock; cost: number } | { state: ImageState }

/** Admit immutable references only. Reading verifies the bytes without copying them
 * into the session, the SQLite index, or the JSON returned by the tool. */
export function imagePicker(agent: Agent, signal: AbortSignal, existing: ContentBlock[] = []) {
  const store = agent.ctx?.get('attachments')
  const llm = agent.ctx?.get('llm')
  const route = agent.model?.current() ?? agent.session.requestHeader()?.config
  const previous = existing.filter((b) => b.type === 'image')
  const seen = new Set(previous.map((b) => b.attachment.attachmentId))
  let count = previous.length
  let bytes = previous.reduce((sum, b) => sum + b.attachment.bytes, 0)
  let supports: boolean | undefined
  return async (original: ImageBlock, room: number): Promise<ImageResult> => {
    signal.throwIfAborted()
    const ref = original.attachment
    if (seen.has(ref.attachmentId)) return { state: 'duplicate' }
    if (!store) return { state: 'missing' }
    if (!route || !llm) return { state: 'unsupported' }
    const limits = store.imageLimits
    if (
      count >= limits.maxImagesPerMessage ||
      bytes + ref.bytes > limits.maxMessageImageBytes ||
      ref.bytes > limits.maxImageBytes ||
      !limits.mediaTypes.includes(ref.mediaType)
    )
      return { state: 'limit' }
    const block: ImageBlock = { type: 'image', attachment: ref }
    let cost: number
    try {
      supports ??=
        (await llm.resolveModelInfo(route.provider, route.model, signal)).inputModalities?.includes(
          'image',
        ) === true
      if (!supports) return { state: 'unsupported' }
      const estimate = llm.imageRequestPricing(route.provider, route.model)?.priceImages([block])[0]
      if (estimate?.visualTokens === 0) return { state: 'unsupported' }
      const visual = estimate?.visualTokens ?? Math.max(1024, Math.ceil((ref.width * ref.height) / 784))
      cost =
        Math.ceil(visual) +
        Math.ceil(Buffer.byteLength(JSON.stringify(ref)) / 3) +
        Math.ceil(Buffer.byteLength(estimate?.text ?? '') / 3) +
        8
      if (!Number.isSafeInteger(cost) || cost <= 0 || cost > room) return { state: 'budget' }
    } catch {
      signal.throwIfAborted()
      return { state: 'unsupported' }
    }
    try {
      await store.readImage(ref, signal)
    } catch {
      signal.throwIfAborted()
      return { state: 'missing' }
    }
    signal.throwIfAborted()
    seen.add(ref.attachmentId)
    count++
    bytes += ref.bytes
    return { state: 'included', block, cost }
  }
}
