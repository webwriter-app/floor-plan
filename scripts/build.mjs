import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { defaultPlan, encodePlan } from '../src/model.js'

const license = await readFile(new URL('../licenses/ArchLang.txt', import.meta.url), 'utf8')
await build({
  entryPoints: ['src/webwriter-floor-plan.js'],
  outfile: 'dist/webwriter-floor-plan.js',
  platform: 'browser', format: 'esm', target: 'es2022', bundle: true, minify: true,
  loader: {'.css': 'text'},
  // Same optional Node-only export backends excluded by ArchLang's standalone browser build.
  external: ['node:*', 'fs', 'url', 'pdfkit', 'clipper2-wasm', '@resvg/resvg-js', '@chanmeng666/archlang-font-cjk'],
  banner: {js: '/*! @webwriter/floor-plan includes ArchLang 1.70.0.\n' + license + '*/'}
})
const source = encodePlan(defaultPlan())
if (/<(?:\/script|script|!--)/i.test(source)) throw Error('Starter plan contains HTML raw-text delimiters')
await writeFile('snippets/studio.html', '<webwriter-floor-plan><script type="text/x-archlang">' + source + '</script></webwriter-floor-plan>\n')
await writeFile('snippets/empty.html', '<webwriter-floor-plan><script type="text/x-archlang">' + encodePlan({rooms:[],items:[],openings:[]}) + '</script></webwriter-floor-plan>\n')
