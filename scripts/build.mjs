import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
const { name } = JSON.parse(await readFile('package.json', 'utf8'))
const common = { bundle: true, legalComments: 'eof', target: 'es2023', logLevel: 'info' }
await build({
  ...common,
  entryPoints: ['src/index.ts', 'src/agent.ts'],
  platform: 'node',
  format: 'esm',
  outdir: 'lib',
  banner: {
    js: "import { createRequire as __dshRequire } from 'node:module';const require=__dshRequire(import.meta.url);",
  },
})
await build({
  ...common,
  entryPoints: ['src/client.tsx'],
  platform: 'browser',
  jsx: 'automatic',
  format: 'cjs',
  external: ['react', 'react/*', '@deepseek-ai/*'],
  outfile: 'lib/client.js',
  banner: {
    js:
      'window.__ModuleLoader__.load({id:' +
      JSON.stringify(name) +
      ',factory:require=>{const module={exports:{}};const exports=module.exports;',
  },
  footer: { js: ';return module.exports;}});' },
})
