import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import assert from 'node:assert/strict'

const repo = fileURLToPath(new URL('../', import.meta.url))
const modules = join(repo, 'node_modules', '@deepseek-ai')
const liveHome = process.env.DSH_HOME || join(homedir(), '.dsh')

export async function bootFixture({ live = false, settings, contextWindow = 1048576, fixture } = {}) {
  mkdirSync(join(repo, '.scratch'), { recursive: true })
  if (fixture !== undefined) assert.match(fixture, /^test-[a-zA-Z0-9]{6}$/)
  const work = fixture ? join(repo, '.scratch', fixture) : mkdtempSync(join(repo, '.scratch', 'test-'))
  process.env.DSH_HOME = join(work, 'home')
  process.env.DSH_AGENTS_HOME = join(work, 'agents')
  process.env.DSH_TELEMETRY_DISABLED = '1'
  delete process.env.DSH_PROFILE
  delete process.env.DSH_PROFILE_DIR
  if (!live) delete process.env.DEEPSEEK_API_KEY
  process.chdir(work)
  const { boot, loadOverlayPatches } = await import('@deepseek-ai/dsh-app-boot')
  const file = join(work, 'cordis.yml')
  if (!fixture) writeFileSync(file, '[]\n')
  const patches = [
    'dsh-base/cordis.patch.yml',
    'dsh-sdk-app/cordis.patch.yml',
    'dsh-sdk-preset/cordis.patch.yml',
    'dsh-sdk-preset/presets/standard.patch.yml',
  ].flatMap((p) => loadOverlayPatches('test', join(modules, p)))
  patches.push(...loadOverlayPatches('test', join(repo, 'cordis.patch.yml')))
  for (const id of [
    'otel',
    'session-telemetry-otel',
    'session-title-llm',
    'sdk-app-startup',
    'sdk-jsonrpc-server',
    'hmr',
    'mcp-manager',
    'llm-retry',
    'upstream-skills',
    'creation-recommendations',
    'plugin-recommendations',
    'schedule',
  ])
    patches.push({ id, disabled: true })
  if (settings) patches.push({ id: 'token-budget', config: settings })
  if (live)
    patches.push({
      id: 'credentials',
      config: { path: resolve(liveHome, '.credentials.yaml'), watch: false },
    })
  if (live)
    patches.push({
      id: 'llm-deepseek',
      config: {
        models: [
          {
            id: 'deepseek-flash',
            name: 'DeepSeek-V4.1-Flash',
            contextWindow,
            systemPromptUpdate: 'in-history',
            toolUpdate: 'addition-only',
          },
        ],
      },
    })
  const ctx = await boot('tb-test', file, patches)
  const roster = await ctx.agentPresets.list()
  assert.ok(roster.some((p) => p.id === 'standard'))
  assert.ok(
    roster.some((p) => p.id === 'token-budget'),
    JSON.stringify(roster),
  )
  await ctx.agentPresets.resolve('token-budget')
  const start = async (preset = 'token-budget', provider = 'tb-fixture', resumeSessionId) => {
    const opts = {
      agentOptions: { provider, model: 'deepseek-flash', maxTokens: 4096 },
      setup: async (scope) => {
        await ctx.agentPresets.mount(scope, preset)
      },
    }
    if (resumeSessionId) return ctx.agents.resume({ ...opts, resumeSessionId })
    return ctx.agents.create({ ...opts, meta: { cwd: work, agentPreset: preset } })
  }
  return { ctx, start, work }
}
