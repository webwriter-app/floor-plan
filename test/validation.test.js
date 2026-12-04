import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@chanmeng666/archlang'
import { applyEdit, defaultPlan, studioPlan, encodePlan } from '../src/model.js'
import { collectPlanDiagnostics } from '../src/validation.js'
import { PlanLanguage } from '../src/localization.js'
import catalogs from '../src/catalogs.json' with { type: 'json' }

test('both a new blank plan and the furnished studio report a valid status', () => {
  for (const plan of [defaultPlan(), studioPlan()]) {
    const source = encodePlan(plan)
    assert.deepEqual(collectPlanDiagnostics(source, compile(source)), [])
  }
})

test('compile and lint issues are deduplicated and include room context', () => {
  const source = encodePlan(studioPlan()).replace('size 4800x5300', 'size 1000x1000')
  const compiled = compile(source)
  const diagnostics = collectPlanDiagnostics(source, compiled)
  const smallRoom = diagnostics.find(issue => issue.code === 'W_ROOM_TOO_SMALL')
  const swingWarning = diagnostics.find(issue => issue.message.startsWith('Door "gap_1" swings into'))

  assert.ok(smallRoom)
  assert.equal(smallRoom.severity, 'warning')
  assert.match(smallRoom.context, /Living \/ Kitchen/)
  assert.match(smallRoom.context, /\(0, 0\) m/)
  assert.equal(diagnostics.filter(issue => issue.message.startsWith('Door "gap_1" swings into')).length, 1)
  assert.ok(swingWarning)
  assert.ok(diagnostics.some(issue => issue.code === 'W_ROOM_DISCONNECTED'))
})

test('block problems are reported as errors', () => {
  const source = encodePlan(studioPlan())
  const issue = 'This widget contains two or more floor plans.'
  const [diagnostic] = collectPlanDiagnostics(source, compile(source), issue)
  assert.deepEqual([diagnostic.severity, diagnostic.message], ['error', issue])
})

test('the floor tiles of one enclosing room do not produce separate room or missing-wall issues', () => {
  const plan = applyEdit({rooms:[{id:'room_1',x:0,y:0,w:6000,h:6000,label:'Office',floor:'tile'}],items:[],openings:[]},
    {action:'room',x:2000,y:2000,w:2000,h:2000})
  const source = encodePlan(plan)
  const diagnostics = collectPlanDiagnostics(source,compile(source))
  assert.equal(diagnostics.filter(issue=>issue.code === 'W_ROOM_DISCONNECTED').length,2)
  assert.equal(diagnostics.some(issue=>issue.code === 'W_BOUNDARY_NO_WALL'),false)
})

test('a new room named in any supported language does not imply a room type', () => {
  // ArchLang infers a room's purpose from label keywords, so a default name such as "Habitación" makes a bedroom.
  const studio = studioPlan()
  const bath = studio.rooms.find(room=>room.label === 'Bath')
  const plan = {...studio, rooms:studio.rooms.filter(room=>room !== bath),
    openings:studio.openings.filter(opening=>opening.room !== bath.id),
    items:studio.items.filter(item=>item.x < bath.x || item.y < bath.y)}
  for (const locale of Object.keys(catalogs)) {
    const label = new PlanLanguage(locale).t('numberedRoom',{number:plan.rooms.length + 1})
    const drawn = applyEdit(plan,{action:'room',x:bath.x,y:bath.y,w:bath.w,h:bath.h,floor:'tile',label})
    const source = encodePlan(applyEdit(drawn,{action:'opening',type:'opening',room:drawn.rooms.at(-1).id,side:'top',offset:900}))
    assert.deepEqual(collectPlanDiagnostics(source,compile(source,{annotate:true,accessible:true})).map(issue=>issue.code),[],`${locale}: ${label}`)
  }
})
