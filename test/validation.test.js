import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@chanmeng666/archlang'
import { defaultPlan, studioPlan, encodePlan } from '../src/model.js'
import { collectPlanDiagnostics } from '../src/validation.js'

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
