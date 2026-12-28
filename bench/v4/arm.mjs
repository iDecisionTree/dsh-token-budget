import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
export const retention = process.argv.find((s) => s.startsWith('--retention='))?.split('=')[1]
export const release = retention ?? process.argv.find((s) => s.startsWith('--receipts='))?.split('=')[1]
if (release !== undefined) assert.ok((retention ? ['v013', 'v014'] : ['v012', 'v013']).includes(release))
export function checkBuild(hash) {
  if (retention) {
    const prior = JSON.parse(
      readFileSync(new URL('./results/evidence.json', import.meta.url)),
    ).code.find((c) => c.arm === 'v013-384').code
    if (retention === 'v013') assert.equal(hash, prior, 'Use the evaluated 0.1.3 build')
    else assert.notEqual(hash, prior, 'Build the new agent first')
    return
  }
  const old = JSON.parse(
    readFileSync(new URL('../v3/results/evidence.json', import.meta.url)),
  ).code.find((r) => r.arm === 'g384').code
  if (release === 'v012') assert.equal(hash, old, 'Use the evaluated 0.1.2 build')
  if (release === 'v013') assert.notEqual(hash, old, 'Build 0.1.3 before running')
}
export const tag = (growth) => release + '-' + growth
export function statusSummary(summary) {
  const text = summary.find((b) => b.type === 'text' && b.text.startsWith('<tb-execution>'))?.text ?? ''
  return {
    statusLines: text
      .split('\n')
      .filter((l) => /^[a-zA-Z0-9_.-]+ (ok|error) (full|preview|history_only) w\d+:t\d+$/.test(l)),
  }
}
