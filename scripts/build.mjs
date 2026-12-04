import { build } from 'esbuild'
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { defaultPlan, studioPlan, encodePlan } from '../src/model.js'

const license = await readFile(new URL('../licenses/ArchLang.txt', import.meta.url), 'utf8')
const {metafile} = await build({
  entryPoints: ['src/webwriter-floor-plan.js'],
  outdir: 'dist', splitting: true, chunkNames: 'chunks/[name]-[hash]', metafile: true,
  platform: 'browser', format: 'esm', target: 'es2022', bundle: true, minify: true,
  loader: {'.css': 'text'},
  // Same optional Node-only export backends excluded by ArchLang's standalone browser build.
  external: ['node:*', 'fs', 'url', 'pdfkit', 'clipper2-wasm', '@resvg/resvg-js', '@chanmeng666/archlang-font-cjk'],
  banner: {js: '/*! @webwriter/floor-plan includes ArchLang 1.70.0.\n' + license + '*/'}
})
// Keep only chunks used by this build in the output included by npm pack.
for (const name of await readdir('dist/chunks')) {
  const file = 'dist/chunks/' + name
  if (/^[\w-]+-[A-Z0-9]{8}\.js$/.test(name) && !Object.hasOwn(metafile.outputs,file)) await unlink(file)
}
const source = encodePlan(studioPlan())
if (/<(?:\/script|script|!--)/i.test(source)) throw Error('Starter plan contains HTML raw-text delimiters')
await writeFile('snippets/studio.html', '<webwriter-floor-plan><script type="text/x-archlang">' + source + '</script></webwriter-floor-plan>\n')
await writeFile('snippets/empty.html', '<webwriter-floor-plan><script type="text/x-archlang">' + encodePlan(defaultPlan()) + '</script></webwriter-floor-plan>\n')
