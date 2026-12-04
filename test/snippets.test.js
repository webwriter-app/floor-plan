import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {compile,lint} from '@chanmeng666/archlang'
import {defaultPlan,decodePlan,encodePlan} from '../src/model.js'

const pkg = JSON.parse(await readFile(new URL('../package.json',import.meta.url)))
const snippets = Object.keys(pkg.exports).filter(key => key.startsWith('./snippets/'))

test('default plan has no title, rooms, furniture or openings', () => {
  assert.deepEqual(defaultPlan(),{rooms:[],items:[],openings:[]})
  assert.deepEqual(decodePlan(encodePlan(defaultPlan())),defaultPlan())
})

for (const path of snippets) test(`the ${path.split('/').pop()} snippet opens as an editable plan without issues`, async () => {
  const html = await readFile(new URL('../'+pkg.exports[path],import.meta.url),'utf8')
  const source = /^<webwriter-floor-plan><script type="text\/x-archlang">([\s\S]*)<\/script><\/webwriter-floor-plan>\s*$/.exec(html)?.[1]
  assert.ok(source)
  const plan = decodePlan(source)
  assert.ok(plan)
  if (path.endsWith('/empty.html')) assert.deepEqual(plan,defaultPlan())
  else assert.ok(plan.rooms.length > 1 && plan.items.length && plan.openings.length)
  assert.deepEqual(compile(source).errors,[])
  assert.deepEqual(lint(source).filter(({severity}) => severity === 'error' || severity === 'warning'),[])
  assert.ok(pkg.editingConfig[path.replace(/\.html$/,'')].label)
})
