import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
export function createLedger(version) {
  assert.ok(['v2', 'v3', 'v4', 'v5'].includes(version))
  const low = version === 'v4' || version === 'v5'
  const scale = low ? 0.5 : 1
  const cap = low ? 10 : 20
  const root = fileURLToPath(new URL('../.scratch/' + version + '/', import.meta.url))
  mkdirSync(root, { recursive: true })
  const read = (name) =>
    existsSync(join(root, name))
      ? readFileSync(join(root, name), 'utf8')
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .map((s) => JSON.parse(s))
      : []
  const log = (name, row) => appendFileSync(join(root, name), JSON.stringify(row) + '\n')
  const price = (r) => (scale * (2 * (r.miss + r.write) + 0.04 * r.hit + 8 * r.output)) / 1e6
  const spend = () => read('requests.jsonl').reduce((sum, r) => sum + price(r), 0)
  const live = process.argv.includes('--use-api-credit')
  function protect(current) {
    const fetch = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      const target = new URL(url instanceof Request ? url.url : url)
      const r = current(),
        body = JSON.parse(String(init?.body))
      assert.ok(
        r &&
          !r.dispatched &&
          target.origin === 'https://api.deepseek.com' &&
          target.pathname.endsWith('/messages'),
      )
      assert.equal(body.model, 'deepseek-flash')
      assert.equal(body.thinking?.type, 'enabled')
      assert.equal(body.output_config?.effort, 'high')
      assert.ok(body.max_tokens > 0 && body.max_tokens <= (r.purpose === 'compaction' ? 65536 : 4096))
      // Reserve one uncached configured 512K window plus output for each missing
      // receipt and the next dispatch. Requests are serialized.
      const room = () => {
        const now = new Date(Date.now() + 8 * 3600000)
        const offpeak =
          now.getUTCHours() === 12 || (now.getUTCHours() === 13 && now.getUTCMinutes() < 55)
        return (
          (!low || offpeak) &&
          spend() +
            (scale *
              (read('incomplete.jsonl').reduce((s, item) => s + 2 * 524288 + 8 * item.cap, 0) +
                2 * 524288 +
                8 * body.max_tokens)) /
              1e6 <=
            cap
        )
      }
      assert.ok(live && room(), 'Outside the trial pricing window or budget')
      if (low) {
        r.rate = 'offpeak'
        r.statusBlock = init.body.includes('<tb-execution>')
      }
      r.cap = body.max_tokens
      if (version === 'v3') {
        r.growth = body.messages
          .find((m) => m.role === 'user')
          ?.content?.[0]?.text?.match?.(/new (\d+)K, including/)?.[1]
        r.windows = (init.body.match(/<tb-window base=/g) ?? []).length
      }
      r.dispatched = true
      r.checkpoint = init.body.includes('<tb-window')
      if (r.experiment === 'factorial') {
        assert.equal(body.messages.length, 1)
        assert.equal(body.messages[0].role, 'user')
        const blocks = body.messages[0].content.map((b) => b.text)
        r.wireFirst = blocks[0].startsWith('独立代码题') ? 'opening' : 'checkpoint'
        r.wireLatest = blocks.filter((t) => t.includes('第 5/7 批')).length
        assert.ok(r.checkpoint && r.wireLatest >= 1)
      }
      let res
      try {
        res = await fetch(url, init)
      } catch (e) {
        r.networkCode = String(e?.cause?.code ?? e?.code ?? 'unknown')
          .replace(/[^A-Z_0-9]/gi, '')
          .slice(0, 48)
        if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(r.networkCode) || init.signal?.aborted) throw e
        log('incomplete.jsonl', { ...r, retryable: true })
        r.retried = true
        delete r.networkCode
        if (!room()) {
          r.dispatched = false
          throw Error('No room to retry')
        }
        await new Promise((resolve) => setTimeout(resolve, 1000))
        const headers = new Headers(init.headers)
        headers.set('connection', 'close')
        res = await fetch(url, { ...init, headers })
      }
      r.status = res.status
      return res
    }
    return () => {
      globalThis.fetch = fetch
    }
  }
  function measure(ctx, make) {
    let active
    const restore = protect(() => active)
    const off = ctx.on(
      'llm/stream',
      async function* (opts, next) {
        assert.ok(!active)
        const t = performance.now()
        const r = (active = {
          ...make(opts),
          at: new Date().toISOString(),
          purpose: opts.purpose ?? 'main',
        })
        let usage
        try {
          for await (const c of next()) {
            if (c.type === 'usage') usage = c.usage
            if (c.type === 'finish') r.finish = c.reason.kind
            if (c.type.endsWith('-delta')) r.firstMs ??= Math.round(performance.now() - t)
            if (c.type === 'block-end' && c.block.type === 'tool-call')
              (r.tools ??= []).push(c.block.name)
            yield c
          }
        } finally {
          active = null
          r.ms = Math.round(performance.now() - t)
          if (usage) {
            const {
              cacheReadTokens: hit = 0,
              inputTokens: miss,
              cacheWriteTokens: write = 0,
              outputTokens: output,
            } = usage
            Object.assign(r, { hit, miss, write, output, input: hit + miss + write })
            log('requests.jsonl', r)
            console.log(r.key, r.arm, r.stage, r.input, r.hit, r.output, r.finish, spend().toFixed(4))
          } else if (r.dispatched) {
            log('incomplete.jsonl', r)
            throw Error('Missing usage, stop for reconciliation')
          }
        }
      },
      { prepend: true },
    )
    return () => {
      off()
      restore()
    }
  }

  return { root, read, log, price, spend, live, protect, measure }
}
