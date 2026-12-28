import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const dir = resolve('.scratch')
mkdirSync(dir, { recursive: true })
const home = mkdtempSync(join(dir, 'web-'))
const app = resolve('node_modules/@deepseek-ai/dsh/lib/bin.js')
const env = {
  ...process.env,
  DSH_HOME: home,
  DSH_AGENTS_HOME: join(home, 'agents'),
  DSH_TELEMETRY_DISABLED: '1',
  LANG: 'zh_CN.UTF-8',
}
env.DEEPSEEK_API_KEY = 'sk-offline-ui-fixture-not-a-real-key'
delete env.DSH_PROFILE_DIR
const init = spawnSync(process.execPath, [app, 'web', '--dump-config'], {
  env,
  cwd: home,
  windowsHide: true,
  encoding: 'utf8',
  maxBuffer: 8e6,
})
assert.equal(init.status, 0, init.stderr?.slice(-750))
const profile = join(home, 'profiles/web')
const fixture = join(profile, 'node_modules/dsh-token-budget')
const pkg = JSON.parse(readFileSync('package.json'))
delete pkg.devDependencies
delete pkg.scripts
mkdirSync(fixture, { recursive: true })
if (process.argv.includes('--packed')) {
  const archive = resolve('dist', pkg.name + '-' + pkg.version + '.tgz')
  const unpack = spawnSync('tar', ['-xzf', archive, '--strip-components=1', '-C', fixture], {
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(unpack.status, 0, unpack.stderr)
  assert.equal(JSON.parse(readFileSync(join(fixture, 'package.json'))).name, pkg.name)
  console.log('Testing packed bundle', pkg.version)
} else {
  for (const f of pkg.files) if (existsSync(f)) cpSync(f, join(fixture, f), { recursive: true })
  writeFileSync(join(fixture, 'package.json'), JSON.stringify(pkg))
}
const data = JSON.parse(readFileSync(join(profile, 'package.json')))
data.dependencies[pkg.name] = pkg.version
data.dsh.profile.bundles.push(pkg.name)
writeFileSync(join(profile, 'package.json'), JSON.stringify(data, null, 2))
writeFileSync(
  join(profile, 'cordis.patch.yml'),
  '- id: llm-deepseek\n  config:\n    models: [{id: deepseek-flash, name: Fixture, contextWindow: 1048576}]\n- id: otel\n  disabled: true\n- id: session-telemetry-otel\n  disabled: true\n- id: session-title-llm\n  disabled: true\n',
)
const server = spawn(process.execPath, [app, 'web', '--host', '127.0.0.1', '--no-open', '--port', '0'], {
  cwd: home,
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let log = '',
  browser
const output = (x) => {
  log += x.toString()
}
server.stdout.on('data', output)
server.stderr.on('data', output)
const until = (ms) => new Promise((ok) => setTimeout(ok, ms))
const safe = (x) => x.replace(/https?:\/\/\S+/g, '<host>').replace(/[A-Za-z0-9_-]{28,}/g, '<id>')
let page
try {
  for (let i = 0; i < 180 && server.exitCode === null && !/http:\/\/127\.0\.0\.1:\d+/.test(log); i++)
    await until(200)
  const url = log.match(/http:\/\/127\.0\.0\.1:\d+[^\s\x1b]*/)?.[0]
  if (!url) throw Error('No test server')
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
  page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1190, height: 900 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.log('page error', safe(e.message.slice(0, 300))))
  page.on('console', (m) => {
    if (m.type() === 'error' || /token-budget/i.test(m.text())) console.log(safe(m.text().slice(0, 215)))
  })
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    return u.hostname === '127.0.0.1' ? route.continue() : route.abort()
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page
    .getByText('继续', { exact: true })
    .last()
    .waitFor({ timeout: 13000 })
    .catch(() => {})
  for (let i = 0; i < 1; i++) {
    const next = page.getByText(/^(继续|下一步|稍后处理|跳过|完成)$/).last()
    if (!(await next.isVisible())) break
    console.log('welcome:', (await next.innerText()).slice(0, 14))
    await next.click()
    await page.waitForTimeout(420)
  }
  await page.getByText('继续', { exact: true }).last().waitFor({ state: 'hidden' })
  await page.waitForTimeout(800)
  await page.getByText('标准模式', { exact: true }).first().click()
  await page.getByText('Token Budget', { exact: true }).first().click()
  await page.waitForTimeout(500)
  await page.getByText('Token Budget', { exact: true }).first().waitFor()
  console.log('Token Budget preset is selectable.')
  await page.getByText('更多', { exact: true }).last().click()
  await page.getByText('设置', { exact: true }).first().click()
  await page.waitForTimeout(500)
  const nav = page.getByText('Token Budget', { exact: true }).last()
  await nav.click()
  await page.locator('.tb-page').waitFor()
  await page.locator('.tb-page summary').click()
  await page.screenshot({ path: join(dir, 'settings.png') })
  const total = page.locator('.tb-page input').first()
  assert.equal(await total.inputValue(), '512')
  await total.fill('320')
  assert.equal(await page.locator('.tb-save').isDisabled(), true)
  await total.fill('640')
  assert.equal(await page.locator('.tb-page output').first().textContent(), '256K')
  await page.locator('.tb-save').click()
  await page
    .getByText(/已保存|^Saved$/)
    .first()
    .waitFor()
  await page.waitForTimeout(600)
  assert.match(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), /total: 640/)
  await page
    .getByRole('button', { name: /恢复默认|Restore defaults/ })
    .last()
    .click()
  await page.locator('.tb-save').click()
  await page
    .getByText(/已保存|^Saved$/)
    .first()
    .waitFor()
  assert.equal(await total.inputValue(), '512')
  console.log('Settings: host namespace, layout, validation, update and reset passed.')
} catch (e) {
  console.log(safe(log.slice(-1400)))
  if (page) {
    await page.screenshot({ path: join(dir, 'ui-state.png') }).catch(() => {})
    console.log(safe((await page.locator('body').innerText()).slice(-560)))
  }
  console.error(safe(e.message.slice(0, 550)))
  process.exitCode = 1
} finally {
  await browser?.close()
  if (server.exitCode === null) server.kill()
}
