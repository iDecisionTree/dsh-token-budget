import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const dest = resolve('dist')
const stage = join(dest, pkg.name)
mkdirSync(stage, { recursive: true })
for (const name of pkg.files) {
  assert.match(name, /^[\w.-]+$/)
  assert.ok(!name.startsWith('.'))
  cpSync(name, join(stage, name), { recursive: true })
}
delete pkg.devDependencies
delete pkg.scripts
delete pkg.private
writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
for (const target of Object.values(pkg.exports)) {
  const path = join(stage, target.replace('*', 'zh'))
  assert.ok(statSync(path).isFile(), path)
}
const pack = JSON.parse(
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', dest],
    { cwd: stage, encoding: 'utf8' },
  ),
)[0]
assert.ok(
  !pack.files.some((f) => /node_modules|\.env|\.sqlite|\.scratch|\.credentials|\.jsonl/.test(f.path)),
)
const packed = new Set(pack.files.map((f) => f.path))
for (const file of readdirSync(stage, { recursive: true })) {
  if (statSync(join(stage, file)).isFile()) assert.ok(packed.has(file.replaceAll('\\', '/')), file)
}
const hash = createHash('sha256')
  .update(readFileSync(join(dest, pack.filename)))
  .digest('hex')
writeFileSync(join(dest, pack.filename + '.sha256'), hash + '  ' + pack.filename + '\n')
console.log(pack.filename, pack.files.length + ' files', hash)
