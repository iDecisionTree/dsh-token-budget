import { name, version } from '../package.json'

export const currentVersion = version
const repo = 'iDecisionTree/dsh-token-budget'
export const changelog = 'https://github.com/' + repo + '/blob/main/CHANGELOG.md'
// Keep the command local. No part of it comes from the remote version or notes.
export const desktopUpdate = 'dsh plugin --profile desktop update dsh-token-budget --ignore-scripts'

function parts(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(value))
    throw new Error('Invalid release version')
  return value.split('.').map(Number)
}

// Only read public repository files in response to an explicit settings action.
async function read(file: 'package.json' | 'CHANGELOG.md', signal: AbortSignal) {
  const url = 'https://raw.githubusercontent.com/' + repo + '/main/' + file
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
  if (!response.ok) throw new Error('GitHub request failed')
  return response
}

export async function checkVersion(signal: AbortSignal) {
  const manifest = await (await read('package.json', signal)).json()
  if (manifest?.name !== name) throw new Error('Unexpected package')
  const latest: string = manifest.version
  const local = parts(currentVersion)
  const remote = parts(latest)
  const difference = remote.map((v, i) => v - local[i]).find((v) => v !== 0) ?? 0
  const status = difference > 0 ? 'available' : difference < 0 ? 'ahead' : 'current'
  return { latest, status } as const
}

export async function releaseNotes(latest: string, signal: AbortSignal) {
  const log = await (await read('CHANGELOG.md', signal)).text()
  const section = log.split(/^## /m).find((s) => s.startsWith(latest + ' '))
  // Render only plain text bullets from the matching entry, with a link to the full log.
  return (section ?? '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('- '))
    .slice(0, 6)
    .map((line) => line.slice(2, 402).replaceAll('`', ''))
}
