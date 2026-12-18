import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { preview } from '../scripts/preview.mjs'
import { decodePlan, encodePlan, roomArea } from '../src/model.js'

let server, browser, url
before(async () => {
  server = await preview(0)
  url = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({channel: 'chrome', executablePath: process.env.CHROME || undefined})
})
after(async () => {
  await browser?.close()
  server?.closeAllConnections()
  if (server) await new Promise(resolve => server.close(resolve))
})
async function setup(t, width = 900, touch = false, fixture = '/') {
  const page = await browser.newPage({viewport:{width,height:900},hasTouch:touch})
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.goto(url + fixture)
  const host = page.locator('webwriter-floor-plan')
  await host.locator('.floor-drawing > svg').waitFor()
  await host.hover({position:{x:4,y:4}})
  const furniture = host.getByRole('combobox',{name:'Add furniture',exact:true})
  const tool = async name => {
    if (name === 'room') return host.getByRole('button',{name:'Add room',exact:true}).click()
    if (name === 'item') return furniture.selectOption('sofa')
    if (name === 'select') return page.keyboard.press('Escape')
    throw new Error('Unknown drawing action: '+name)
  }
  const kind = async name => {
    if (await host.locator('[data-kind="'+name+'"]').count()) return host.locator('[data-kind="'+name+'"]').click()
    return furniture.selectOption(name)
  }
  const screen = (x,y) => host.locator('.floor-drawing > svg').evaluate((svg,[x,y]) => {
    const p = new DOMPoint(x,y).matrixTransform(svg.getScreenCTM())
    return [p.x,p.y]
  },[x,y])
  const click = async (x,y) => page.mouse.click(...await screen(x,y))
  const drag = async (x,y,x2,y2,release = true) => {
    await page.mouse.move(...await screen(x,y)); await page.mouse.down()
    await page.mouse.move(...await screen(x2,y2),{steps:5})
    if (release) await page.mouse.up()
  }
  const source = async () => {
    const block = host.locator(':scope > script[type="text/x-archlang"]')
    return await block.count() ? block.textContent() : null
  }
  const plan = async () => decodePlan(await source())
  return {page,host,tool,kind,furniture,screen,click,drag,plan,source}
}

test('direct edit, adjacent walls, floor finishes, palette placement and calculated measurements', async t => {
  const {page,host,tool,kind,click,drag,plan} = await setup(t,900,false,'/?example=studio')
  assert.equal(await host.locator(':scope > script').count(),1)
  const authoredStudio = await host.locator(':scope > script[type="text/x-archlang"]').textContent()
  assert.match(authoredStudio,/Living \/ Kitchen/)
  assert.equal(await host.getByRole('button',{name:'Add room',exact:true}).count(),1)
  assert.equal(await host.getByRole('combobox',{name:'Add furniture',exact:true}).count(),1)
  const savedLabel = 'Sitting room <'+'/script> {study}'
  await host.getByRole('button',{name:'Edit Living / Kitchen'}).click()
  const inspector = host.getByRole('dialog',{name:'Living / Kitchen'})
  await inspector.getByRole('textbox',{name:'Name',exact:true}).fill(savedLabel)
  await page.keyboard.press('Enter')
  assert.equal((await plan()).rooms[0].label,savedLabel)
  const walls = host.getByRole('group',{name:'Walls',exact:true})
  await walls.getByLabel('Wall',{exact:true}).selectOption('right')
  await walls.getByLabel('Wall coordinate (m)',{exact:true}).fill('5')
  await walls.getByRole('button',{name:'Move wall'}).click()
  assert.equal((await plan()).rooms[1].x,5000)
  await host.getByRole('button',{name:'Close precise editing'}).click()
  await click(4500,4500)
  const sharedWallHandle = host.locator('[data-plan-room="room_1"][data-plan-side="right"]')
  await sharedWallHandle.waitFor()
  const handlePoint = await sharedWallHandle.locator('ellipse').first().evaluate(node => [Number(node.getAttribute('cx')), Number(node.getAttribute('cy'))])
  await drag(...handlePoint,handlePoint[0]+100,handlePoint[1])
  assert.equal((await plan()).rooms[0].w,5100)
  assert.equal((await plan()).rooms[1].x,5100)

  await host.getByRole('button',{name:'Zoom out'}).click()
  await tool('room'); await kind('stone')
  await drag(10000,3000,8000,0)
  const added = (await plan()).rooms.at(-1)
  assert.deepEqual([added.x,added.y,added.w,added.h,added.floor],[8000,0,2000,3000,'stone'])
  assert.match(await host.locator('.floor-summary').textContent(),/48[,.]4/)
  assert.doesNotMatch(await host.locator('.floor-summary').textContent(),/total room area/i)

  await tool('item'); await kind('desk'); await click(8400,800)
  const desk = (await plan()).items.at(-1)
  assert.deepEqual([desk.x,desk.y,desk.kind],[7800,500,'desk'])
  await tool('item'); await kind('sofa'); await click(8900,1300)
  assert.deepEqual([(await plan()).items.at(-1).x,(await plan()).items.at(-1).y],[7850,850])

  const sourceBeforePreview = await host.locator(':scope > script[type="text/x-archlang"]').textContent()
  await click(10000,1500)
  assert.equal(await host.locator(':scope > script[type="text/x-archlang"]').textContent(),sourceBeforePreview)
  assert.equal(await host.locator('[data-opening-preview]').count(),1)
  const firstPreview = await host.locator('[data-opening-preview]').evaluate(node => node.outerHTML)
  await click(8000,4000)
  assert.equal(await host.locator(':scope > script[type="text/x-archlang"]').textContent(),sourceBeforePreview)
  assert.equal(await host.locator('[data-opening-preview]').count(),1)
  assert.notEqual(await host.locator('[data-opening-preview]').evaluate(node => node.outerHTML),firstPreview)
  await page.keyboard.press('Escape')
  assert.equal(await host.locator('[data-opening-preview]').count(),0)
  assert.equal(await host.locator(':scope > script[type="text/x-archlang"]').textContent(),sourceBeforePreview)
  await click(10000,1500)
  assert.equal(await host.locator(':scope > script[type="text/x-archlang"]').textContent(),sourceBeforePreview)
  assert.equal(await host.locator('[data-opening-preview]').count(),1)
  await click(10000,1500)
  const plain = (await plan()).openings.at(-1)
  assert.equal(plain.type,'opening')
  assert.equal(await host.locator('[data-opening-preview]').count(),0)
  const fitting = host.getByRole('group',{name:'Edit opening',exact:true})
  for (const [type, variant] of [['door','pocket'],['window','tilt_turn'],['opening','opening']]) {
    await fitting.getByLabel('Fitting').selectOption(type+':'+variant)
    await fitting.getByRole('button',{name:'Apply',exact:true}).click()
    assert.deepEqual((await plan()).openings.at(-1),{...plain,type,kind:variant})
  }
  await host.getByRole('button',{name:'Close precise editing'}).click()
  await click(10000,1500)
  assert.equal(await fitting.isVisible(),true)
  assert.equal((await plan()).openings.at(-1).id,plain.id)

})

test('drawing across a room corner preserves the connected remainder as an irregular room', async t => {
  const {page,host,drag,click,plan} = await setup(t)
  const authored = {rooms:[{id:'room_1',x:0,y:0,w:6000,h:6000,label:'Original',floor:'timber'}],items:[],openings:[]}
  await host.evaluate((el,source) => {
    const block = document.createElement('script')
    block.type = 'text/x-archlang'
    block.textContent = source
    el.append(block)
  },encodePlan(authored))
  await host.locator('[data-arch-id="room_1"]').first().waitFor()
  await host.getByRole('button',{name:'Zoom out'}).click()
  await host.getByRole('button',{name:'Zoom out'}).click()
  await host.getByRole('button',{name:'Add room',exact:true}).click()
  await drag(4000,4000,7000,7000,false)
  const remainderDraft = host.locator('path.plan-canvas-draft')
  await remainderDraft.waitFor()
  assert.equal(await remainderDraft.count(),1)
  assert.equal(await host.locator('rect.plan-canvas-draft').count(),1)
  await page.mouse.up()
  const placed = await plan()
  assert.equal(placed.rooms.length,2)
  const original = placed.rooms.find(room => room.id === 'room_1')
  assert.equal(original.label,'Original')
  assert.equal(roomArea(original),32_000_000)
  assert.ok(original.rings?.[0]?.length > 4)
  assert.match(await host.locator('.floor-summary').textContent(),/41\s*m²/)
  await click(1000,1000)
  await host.locator('[data-plan-room="room_1"]').first().waitFor()
  assert.match(await host.locator('.floor-selection').textContent(),/Original · 32 m²/)
  await click(5500,5500)
  const added = placed.rooms.find(room => room.id !== 'room_1')
  await host.locator(`[data-plan-room="${added.id}"]`).first().waitFor()

  await host.getByRole('button',{name:'Edit Original'}).click()
  const inspector = host.getByRole('dialog',{name:'Original'})
  const walls = inspector.getByRole('group',{name:'Walls',exact:true})
  const edgeOptions = await walls.getByLabel('Wall',{exact:true}).locator('option').evaluateAll(options => options.map(option => option.value))
  assert.ok(edgeOptions.includes('edge_0'))
  await walls.getByLabel('Wall',{exact:true}).selectOption('edge_0')
  await walls.getByLabel('Wall coordinate (m)',{exact:true}).fill('3')
  await walls.getByRole('button',{name:'Move wall'}).click()
  const current = await plan()
  assert.equal(current.rooms.length,2)
  await host.getByRole('button',{name:'Close precise editing'}).click()
  await click(8000,1000)
  await host.locator('.floor-board').focus()
  await page.keyboard.press('Enter')
  const placement = host.getByRole('group',{name:'Place opening',exact:true})
  await placement.getByLabel('Room',{exact:true}).selectOption('room_1')
  const wallSelector = placement.getByLabel('Wall',{exact:true})
  const selectableEdges = await wallSelector.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.ok(selectableEdges.some(side => side.startsWith('edge_')))
  await wallSelector.focus()
  await page.keyboard.press('ArrowDown')
  const wall = await wallSelector.inputValue()
  assert.ok(wall.startsWith('edge_'))
  await placement.getByRole('button',{name:'Add opening'}).click()
  assert.equal((await plan()).openings[0].room,'room_1')
  assert.ok((await plan()).openings[0].side.startsWith('edge_'))
})

test('one-shot room and furniture additions preview at the pointer, then return to Select', async t => {
  const {page,host,furniture,screen,click,drag,plan} = await setup(t)
  const svg = host.locator('.floor-drawing > svg')
  const board = host.getByRole('group',{name:'Floor plan canvas',exact:true})
  const roomButton = host.getByRole('button',{name:'Add room',exact:true})
  const livePlan = async () => {
    const block = host.locator(':scope > script[type="text/x-archlang"]')
    return await block.count() ? decodePlan(await block.textContent()) : {rooms:[],items:[]}
  }
  const itemCount = async () => (await livePlan()).items.length
  const roomCount = async () => (await livePlan()).rooms.length
  const bounds = async locator => locator.evaluate(el => {
    const {x,y,width,height} = el.getBoundingClientRect()
    return [x,y,width,height]
  })
  const assertGeometryClose = (actual,expected) => {
    assert.equal(actual.length,expected.length)
    for (let i=0;i<actual.length;i++) {
      assert.equal(actual[i][0],expected[i][0])
      assert.equal(actual[i][1].length,expected[i][1].length)
      for (let j=0;j<actual[i][1].length;j++) {
        assert.ok(Math.abs(actual[i][1][j][0]-expected[i][1][j][0])<0.02)
        assert.ok(Math.abs(actual[i][1][j][1]-expected[i][1][j][1])<0.02)
      }
    }
  }
  const primitiveGeometry = locator => locator.evaluateAll(groups => groups.flatMap(group => {
    const round = value => Math.round(value * 100) / 100
    const project = (element, point) => {
      const p = new DOMPoint(point.x,point.y).matrixTransform(element.getScreenCTM())
      return [round(p.x),round(p.y)]
    }
    const selector = 'path,polygon,polyline,line,rect,circle,ellipse'
    const elements = [...group.querySelectorAll(selector)]
    if (group.matches(selector)) elements.unshift(group)
    return elements.map(element => {
      let points
      if (element.localName === 'path') {
        const length = element.getTotalLength()
        points = Array.from({length:13},(_,i) => project(element,element.getPointAtLength(length*i/12)))
      } else if (element.localName === 'line') {
        points = [project(element,{x:Number(element.getAttribute('x1')),y:Number(element.getAttribute('y1'))}),
          project(element,{x:Number(element.getAttribute('x2')),y:Number(element.getAttribute('y2'))})]
      } else if (element.localName === 'polygon' || element.localName === 'polyline') {
        points = [...element.points].map(point => project(element,point))
      } else {
        const box = element.getBBox()
        points = [[box.x,box.y],[box.x+box.width,box.y],[box.x+box.width,box.y+box.height],[box.x,box.y+box.height]]
          .map(([x,y]) => project(element,{x,y}))
      }
      return [element.localName,points]
    })
  }))

  const initialSize = await bounds(svg)
  const initialItems = 0
  await furniture.focus()
  await page.keyboard.press('Escape')
  assert.equal(await furniture.inputValue(),'')
  assert.deepEqual(await bounds(svg),initialSize)

  await furniture.selectOption('sofa')
  assert.equal(await board.getAttribute('data-canvas-tool'),'item')
  assert.deepEqual(await bounds(svg),initialSize)
  await page.mouse.move(...await screen(6200,4100))
  await host.locator('[data-furniture-preview]').waitFor()
  await furniture.selectOption('')
  assert.equal(await board.getAttribute('data-canvas-tool'),'select')
  assert.equal(await host.locator('[data-furniture-preview]').count(),0)
  assert.equal(await itemCount(),initialItems)

  await furniture.selectOption('chair')
  await host.getByRole('button',{name:'Zoom in'}).click()
  const chairCenter = [6100,4100]
  await page.mouse.move(...await screen(...chairCenter))
  const chairPreview = host.locator('[data-furniture-preview]')
  await chairPreview.waitFor()
  const previewGeometry = await primitiveGeometry(chairPreview)
  assert.ok(previewGeometry.some(([tag]) => tag === 'path' || tag === 'polygon' || tag === 'polyline'))
  await click(...chairCenter)
  const chair = (await plan()).items.at(-1)
  assert.equal(chair.kind,'chair')
  assert.deepEqual([chair.x,chair.y],[chairCenter[0]-chair.w/2,chairCenter[1]-chair.h/2])
  const committedChair = host.locator(`[data-arch-kind="furniture"][data-arch-id="${chair.id}"]`)
  await committedChair.first().waitFor()
  assert.deepEqual(await primitiveGeometry(committedChair),previewGeometry)
  assert.equal(await board.getAttribute('data-canvas-tool'),'select')
  assert.equal(await furniture.inputValue(),'')
  assert.equal(await svg.evaluate(el => getComputedStyle(el).cursor),'grab')
  const afterChair = await itemCount()
  await click(6900,4400)
  assert.equal(await itemCount(),afterChair)

  await furniture.selectOption('sofa')
  const sofaCenter = [6900,4400]
  await page.mouse.move(...await screen(...sofaCenter))
  const sofaPreview = host.locator('[data-furniture-preview]')
  await sofaPreview.waitFor()
  const sofaPreviewGeometry = await primitiveGeometry(sofaPreview)
  await page.keyboard.press('Escape')
  assert.equal(await sofaPreview.count(),0)
  assert.equal(await board.getAttribute('data-canvas-tool'),'select')
  assert.equal(await itemCount(),afterChair)
  await furniture.selectOption('sofa')
  await page.mouse.move(...await screen(...sofaCenter))
  const finalSofaPreview = host.locator('[data-furniture-preview]')
  await finalSofaPreview.waitFor()
  const finalSofaGeometry = await primitiveGeometry(finalSofaPreview)
  assertGeometryClose(finalSofaGeometry,sofaPreviewGeometry)
  await click(...sofaCenter)
  const sofa = (await plan()).items.at(-1)
  assert.equal(sofa.kind,'sofa')
  assert.deepEqual([sofa.x,sofa.y],[sofaCenter[0]-sofa.w/2,sofaCenter[1]-sofa.h/2])
  const committedSofa = host.locator(`[data-arch-kind="furniture"][data-arch-id="${sofa.id}"]`)
  await committedSofa.first().waitFor()
  assertGeometryClose(await primitiveGeometry(committedSofa),finalSofaGeometry)
  assert.equal(await itemCount(),afterChair+1)

  const {host:roomHost,drag:roomDrag} = await setup(t)
  const roomBoard = roomHost.getByRole('group',{name:'Floor plan canvas',exact:true})
  const roomSvg = roomHost.locator('.floor-drawing > svg')
  const addRoom = roomHost.getByRole('button',{name:'Add room',exact:true})
  const blank = await readFile(new URL('../snippets/empty.html',import.meta.url),'utf8')
  await roomHost.evaluate((el,html) => {
    const replacement = new DOMParser().parseFromString(html,'text/html').querySelector('script')
    el.append(document.importNode(replacement,true))
  },blank)
  await roomHost.locator('.floor-board[data-empty]').waitFor()
  await addRoom.click()
  assert.equal(await addRoom.getAttribute('aria-pressed'),'true')
  assert.equal(await roomSvg.evaluate(el => getComputedStyle(el).cursor),'crosshair')
  assert.equal(await roomHost.locator('.floor-palette [data-kind="stone"]').isVisible(),true)
  await roomHost.locator('.floor-palette [data-kind="stone"]').click()
  await roomDrag(1000,1000,3000,3000)
  const room = (await decodePlan(await roomHost.locator(':scope > script[type="text/x-archlang"]').textContent())).rooms.at(-1)
  assert.deepEqual([room.x,room.y,room.w,room.h,room.floor],[1000,1000,2000,2000,'stone'])
  assert.equal((await roomHost.locator(':scope > script[type="text/x-archlang"]').textContent()).match(/room id=/g).length,1)
  assert.equal(await roomBoard.getAttribute('data-canvas-tool'),'select')
  assert.equal(await addRoom.getAttribute('aria-pressed'),'false')
  assert.equal(await roomSvg.evaluate(el => getComputedStyle(el).cursor),'grab')
  await roomDrag(4000,1000,5500,2500)
  assert.equal((await decodePlan(await roomHost.locator(':scope > script[type="text/x-archlang"]').textContent())).rooms.length,1)
})

test('authoring tools appear on hover or focus without changing layout and hide in reading mode', async t => {
  const {page,host} = await setup(t)
  const tools = host.getByRole('group',{name:'Drawing tools',exact:true})
  const board = host.getByRole('group',{name:'Floor plan canvas',exact:true})
  const size = async () => Promise.all([boundsFor(host.locator('.floor-shell')),boundsFor(host.locator('.floor-workspace'))])
  const boundsFor = locator => locator.evaluate(el => {
    const {x,y,width,height} = el.getBoundingClientRect()
    return [x,y,width,height]
  })
  await page.mouse.move(0,0)
  assert.equal(await tools.isVisible(),false)
  const original = await size()
  await host.hover({position:{x:4,y:4}})
  assert.equal(await tools.isVisible(),true)
  assert.deepEqual(await size(),original)
  await page.mouse.move(0,0)
  assert.equal(await tools.isVisible(),false)
  await board.focus()
  assert.equal(await tools.isVisible(),true)
  assert.deepEqual(await size(),original)
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await tools.isVisible(),false)
  assert.equal(await host.getByRole('button',{name:'Add room',exact:true}).isVisible(),false)
})

test('the authored block survives serializing, replacing and undoing its content during gestures', async t => {
  const {page,host,tool,drag,source} = await setup(t)
  const snippet = await readFile(new URL('../snippets/studio.html',import.meta.url),'utf8')
  await host.evaluate((el,html) => {
    const sample = new DOMParser().parseFromString(html,'text/html').querySelector('script')
    el.append(document.importNode(sample,true),document.createComment('keep this'),Object.assign(document.createElement('span'),{textContent:'Keep me'}))
    el.querySelector('script').dataset.keep = 'metadata'
  },snippet)
  const original = await source()
  await tool('room')
  await drag(-1000,0,0,2000,false)
  await host.evaluate(el => {
    const block = el.querySelector('script')
    const replacement = block.cloneNode(true)
    replacement.textContent = block.textContent.replace('Living / Kitchen','Revised room')
    block.replaceWith(replacement)
  })
  await page.mouse.up()
  assert.equal((await source()),original.replace('Living / Kitchen','Revised room'))
  await host.locator('button[data-tool=room]').click()
  await host.locator('text[data-arch-id=room_1]').filter({hasText:'Revised room'}).first().click()
  await host.getByRole('textbox',{name:'Name',exact:true}).fill('Unsaved')
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await host.getByRole('textbox',{name:'Name',exact:true}).count(),0)
  assert.match(await source(),/Revised room/)
  assert.equal(await host.locator('button[data-tool=room]').isVisible(),false)
  const saved = await host.evaluate(el => el.outerHTML)
  assert.match(saved,/data-keep="metadata"/)
  assert.match(saved,/<!--keep this--><span>Keep me<\/span>/)
  assert.doesNotMatch(saved,/floor-editor|plan-canvas/)
  await host.evaluate((el,html) => { el.outerHTML = html },saved)
  await host.locator('.floor-drawing > svg').waitFor()
  assert.equal(await host.locator('.floor-drawing svg').getByText('Revised room',{exact:true}).isVisible(),true)
})

test('foreign ArchLang, malformed data, duplicate blocks and multiple instances are preserved', async t => {
  const {host,page} = await setup(t)
  await host.evaluate(el => {
    const block = document.createElement('script')
    block.type = 'text/x-archlang'
    block.textContent = 'plan "Custom" { room circle at (0,0) radius 2500 label "Round room" }'
    el.append(block)
  })
  await host.locator('svg').getByText('Round room',{exact:true}).first().waitFor()
  assert.equal(await host.locator('button[data-tool=room]').isVisible(),false)
  const block = host.locator(':scope > script')
  await block.evaluate(el => {el.textContent = 'broken plan!'})
  await host.getByText('This plan could not be drawn.',{exact:false}).waitFor()
  assert.equal(await block.textContent(),'broken plan!')
  await block.evaluate(el => el.after(el.cloneNode(true)))
  await host.locator('.floor-message').filter({hasText:'This widget contains two or more floor plans.'}).waitFor()
  assert.equal(await block.count(),2)
  await host.evaluate(el => {
    const wrapper = document.createElement('section')
    const second = document.createElement('webwriter-floor-plan')
    wrapper.contentEditable='true'; wrapper.append(second); el.after(wrapper)
  })
  const second = page.locator('section > webwriter-floor-plan')
  await second.hover({position:{x:4,y:4}})
  await second.locator('button[data-tool=room]').waitFor()
  await second.evaluate(el => {el.parentElement.contentEditable='false'})
  await second.locator('button[data-tool=room]').waitFor({state:'hidden'})
})

test('keyboard placement and narrow edit/read layouts',async t => {
  const {page,host,tool,kind,plan} = await setup(t,360)
  await tool('item'); await kind('bed')
  assert.equal(await host.getByRole('button',{name:'Precise editing',exact:true}).count(),0)
  await host.getByRole('group',{name:'Floor plan canvas',exact:true}).press('Enter')
  await host.getByLabel('X (m)',{exact:true}).fill('2.5')
  await host.getByLabel('Y (m)',{exact:true}).fill('3')
  await host.locator('.floor-fields button[type="submit"]').filter({hasText:'Add furniture'}).focus()
  await page.keyboard.press('Enter')
  const item = (await plan()).items.at(-1)
  assert.deepEqual([item.kind,item.x,item.y],['bed',2500,3000])
  for (const width of [320,480,1000]) {
    await page.setViewportSize({width,height:900})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true)
  }
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await host.locator('.floor-inspector').isVisible(),false)
  assert.equal(await host.locator('.floor-drawing > svg').isVisible(),true)
  assert.equal(await host.locator('.floor-drawing > svg[role="img"] [tabindex]').count(),0)
})

test('bare widget starts empty, shows a centered hint, then creates and removes its first room', async t => {
  const {page,host,tool,drag,plan,source} = await setup(t)
  await host.locator('.floor-board[data-empty][data-canvas-tool=select]').waitFor()
  const hint = host.getByText('Click “Add room” to get started.',{exact:true})
  await hint.waitFor()
  const hintBox = await hint.boundingBox(), boardBox = await host.locator('.floor-board').boundingBox()
  assert.ok(Math.abs((hintBox.x+hintBox.width/2)-(boardBox.x+boardBox.width/2))<2)
  assert.ok(Math.abs((hintBox.y+hintBox.height/2)-(boardBox.y+boardBox.height/2))<2)
  assert.equal(await source(),null)
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await hint.isVisible(),false)
  assert.equal(await source(),null)
  await page.getByRole('button',{name:'Switch to editing'}).click()
  await host.evaluate(el=>el.setAttribute('no-add-room',''))
  assert.equal(await hint.isVisible(),false)
  await host.evaluate(el=>el.removeAttribute('no-add-room'))
  await hint.waitFor()
  await page.emulateMedia({media:'print'})
  assert.equal(await hint.isVisible(),false)
  await page.emulateMedia({media:'screen'})
  await hint.waitFor()
  assert.equal(await source(),null)
  const emptySource = await source()
  const svg = host.locator('.floor-drawing > svg')
  const blankView = await svg.getAttribute('viewBox')
  await drag(0,0,500,500)
  assert.notEqual(await svg.getAttribute('viewBox'),blankView)
  assert.equal(await source(),emptySource)
  await host.getByRole('button',{name:'Fit drawing'}).click()
  await tool('room')
  await drag(0,0,3500,2800)
  assert.deepEqual((await plan()).rooms.map(r=>[r.w,r.h]),[[3500,2800]])
  assert.equal(await hint.isVisible(),false)
  const stored = await source()
  await host.getByRole('button',{name:'Fit drawing'}).click()
  const fitted = await svg.getAttribute('viewBox')
  await host.getByRole('button',{name:'Zoom in'}).click()
  assert.notEqual(await svg.getAttribute('viewBox'),fitted)
  const canvas = host.getByRole('group',{name:'Floor plan canvas',exact:true})
  const zoomed = await svg.getAttribute('viewBox')
  await canvas.press('ArrowRight')
  assert.notEqual(await svg.getAttribute('viewBox'),zoomed)
  await host.getByRole('button',{name:'Fit drawing'}).click()
  assert.equal(await svg.getAttribute('viewBox'),fitted)
  assert.equal(await source(),stored)
  await host.locator('[data-plan-room=room_1]').first().click()
  await host.getByRole('button',{name:'Delete room',exact:true}).click()
  await host.locator('.floor-board[data-empty]').waitFor()
  await hint.waitFor()
})

test('background drags pan from margins and empty drawing while room taps keep their original action', async t => {
  const {page,host,tool,click,drag,screen} = await setup(t,900,false,'/?example=studio')
  const svg = host.locator('.floor-drawing > svg')
  const view = () => svg.getAttribute('viewBox')
  const fit = () => host.getByRole('button',{name:'Fit drawing'}).click()
  const fitted = await view()
  const originalSource = await host.locator(':scope > script[type="text/x-archlang"]').textContent()
  // The drawing fills the board, including its letterboxed margins.
  const b = await svg.boundingBox()
  const start = await screen(0,0)
  await page.mouse.move(b.x+3,b.y+12); await page.mouse.down()
  await page.mouse.move(b.x+52,b.y+42,{steps:5}); await page.mouse.up()
  assert.notEqual(await view(),fitted)
  const end = await screen(0,0)
  assert.ok(Math.abs(end[0]-start[0]-49) < .1 && Math.abs(end[1]-start[1]-30) < .1)
  await fit()
  await click(3800,2400)
  assert.equal(await host.locator('[data-plan-room=room_1]').count() > 0,true)
  const panStart = await screen(8500,6000)
  await page.mouse.move(...panStart); await page.mouse.down()
  await page.mouse.move(panStart[0]+50,panStart[1]+35,{steps:5}); await page.mouse.up()
  assert.notEqual(await view(),fitted)
  assert.equal(await host.locator('[data-plan-room=room_1]').count() > 0,true)
  await fit()
  const {page:emptyPage,host:emptyHost,tool:emptyTool,drag:emptyDrag,screen:emptyScreen} = await setup(t)
  const emptySvg = emptyHost.locator('.floor-drawing > svg')
  const emptyView = await emptySvg.getAttribute('viewBox')
  for (const name of ['item']) {
    await emptyTool(name)
    await emptyDrag(3800,2400,4200,2800)
    assert.notEqual(await emptySvg.getAttribute('viewBox'),emptyView)
    assert.equal(await emptyHost.locator('.floor-message').innerText(),'')
    assert.equal(await emptyHost.locator(':scope > script').count(),0)
    await emptyHost.getByRole('button',{name:'Fit drawing'}).click()
  }
  await emptyTool('item')
  await emptyPage.mouse.move(...await emptyScreen(3800,2400)); await emptyPage.mouse.down()
  await emptyPage.keyboard.press('Escape'); await emptyPage.mouse.up()
  assert.equal(await emptyHost.locator(':scope > script').count(),0)
  // Pointer capture keeps a pan active outside the drawing, then releases it.
  await emptyTool('item')
  const emptyBounds = await emptySvg.boundingBox()
  await emptyPage.mouse.move(...await emptyScreen(3800,2400)); await emptyPage.mouse.down()
  await emptyPage.mouse.move(emptyBounds.x+30,emptyBounds.y-10,{steps:4}); await emptyPage.mouse.up()
  const released = await emptySvg.getAttribute('viewBox')
  assert.notEqual(released,emptyView)
  await emptyPage.mouse.move(emptyBounds.x+90,emptyBounds.y+100)
  assert.equal(await emptySvg.getAttribute('viewBox'),released)
  await emptyHost.getByRole('button',{name:'Fit drawing'}).click()
  await emptyPage.getByRole('button',{name:'Switch to reading'}).click()
  await emptyDrag(7000,1400,7400,1850)
  assert.notEqual(await emptySvg.getAttribute('viewBox'),emptyView)
  assert.equal(await emptyHost.locator(':scope > script').count(),0)
  assert.equal(await emptyHost.getByRole('button',{name:'Pan drawing'}).count(),0)
})

test('room dragging previews split remainders, commits on drop, and cancels without changing source', async t => {
  const {page,host,screen,source} = await setup(t)
  const twoRooms = {rooms:[
    {id:'room_1',x:0,y:0,w:2000,h:2000,label:'Moving room',floor:'timber'},
    {id:'room_2',x:2000,y:0,w:5000,h:2000,label:'Long room',floor:'tile'},
  ],items:[],openings:[]}
  const script = '<script type="text/x-archlang">'+encodePlan(twoRooms)+'</script>'
  await host.evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),script)
  await host.locator('.floor-drawing > svg').getByText('Long room',{exact:true}).waitFor()
  const saved = await source()
  await host.locator('.floor-drawing > svg').getByText('Moving room',{exact:true}).click()
  await host.getByRole('dialog',{name:'Moving room'}).waitFor()
  await host.getByRole('button',{name:'Close precise editing'}).click()
  assert.equal(await host.evaluate(el=>el.selection),'room_1')
  assert.ok(await host.locator('[data-plan-room="room_1"]').count() > 0)
  const beforePan = await host.locator('.floor-drawing > svg').getAttribute('viewBox')
  await page.mouse.move(...await screen(4000,1000)); await page.mouse.down()
  await page.mouse.move(...await screen(5000,1000),{steps:5}); await page.mouse.up()
  assert.notEqual(await host.locator('.floor-drawing > svg').getAttribute('viewBox'),beforePan)
  assert.ok(await host.locator('[data-plan-room="room_1"]').count() > 0,'Unselected-room drags preserve the current selection')
  assert.equal(await source(),saved)
  const dragRoom = async () => {
    await page.mouse.move(...await screen(1000,1000)); await page.mouse.down()
    await page.mouse.move(...await screen(4000,1000),{steps:5})
  }
  await dragRoom()
  await host.locator('.plan-canvas-draft').first().waitFor()
  assert.ok(await host.locator('.plan-canvas-draft').count() >= 2)
  assert.equal(await source(),saved)
  await page.keyboard.press('Escape'); await page.mouse.up()
  assert.equal(await host.locator('.plan-canvas-draft').count(),0)
  assert.equal(await source(),saved)

  await dragRoom()
  await host.locator('.plan-canvas-draft').first().waitFor()
  assert.equal(await source(),saved)
  await page.mouse.up()
  const moved = await decodePlan(await source())
  assert.equal(moved.rooms.find(room=>room.id==='room_1').x,3000)
  assert.ok(moved.rooms.length > 2,'The neighboring room is split into rectangular remainders')
})

test('drawing a room across an existing room previews subdivisions and selects the added room on drop', async t => {
  const {page,host,screen,source,tool,plan} = await setup(t)
  const oneRoom = {rooms:[{id:'room_1',x:0,y:0,w:3000,h:2000,label:'Existing',floor:'timber'}],items:[],openings:[]}
  const script = '<script type="text/x-archlang">'+encodePlan(oneRoom)+'</script>'
  await host.evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),script)
  await host.locator('.floor-drawing > svg').getByText('Existing',{exact:true}).waitFor()
  const saved = await source()
  await host.evaluate(el => {
    el.transactionLog = []
    el.ownerDocument.addEventListener('ww-transaction', e => {
      if (e.composedPath()[0] !== el) return
      const {signal} = e.detail
      el.transactionLog.push([e.type,e.bubbles,e.composed,el.querySelector('script').textContent])
      signal.addEventListener('abort', () => el.transactionLog.push(['abort',el.querySelector('script').textContent]), {once:true})
    })
  })
  await tool('room')
  await page.mouse.move(...await screen(2000,1000)); await page.mouse.down()
  await page.mouse.move(...await screen(4000,2000),{steps:5})
  await host.locator('.plan-canvas-draft').first().waitFor()
  assert.equal(await host.locator('.plan-canvas-draft').count(),2)
  assert.equal(await host.locator('path.plan-canvas-draft').count(),1)
  assert.equal(await source(),saved)
  assert.deepEqual(await host.evaluate(el=>el.transactionLog),[])
  await page.mouse.up()
  const added = (await plan()).rooms.find(room=>room.label==='Room 2')
  assert.ok(added)
  assert.equal((await plan()).rooms.length,2)
  assert.equal(await host.evaluate(el=>el.selection),added.id)
  assert.deepEqual(await host.evaluate(el=>el.transactionLog),[
    ['ww-transaction',true,true,saved], ['abort',await source()]])
})

test('drawing controls follow the WebWriter theme without recoloring authored finishes', async t => {
  const {host,tool} = await setup(t)
  const drawing = host.locator('.floor-drawing > svg')
  const original = await drawing.evaluate(svg => svg.innerHTML)
  await host.evaluate(el => {
    el.style.setProperty('--ww-theme-accent-1','#582234')
    el.style.setProperty('--ww-text-color','#694088')
    el.style.setProperty('--ww-surface','#f8f6fc')
  })
  const color = button => button.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(await color(host.locator('button[data-tool=room]')),'rgb(248, 246, 252)')
  assert.equal(await color(host.locator('.floor-furniture-select')),'rgb(248, 246, 252)')
  await tool('room')
  assert.equal(await color(host.locator('button[data-kind=timber]')),'rgb(105, 64, 136)')
  assert.equal(await color(host.locator('button[data-tool=room]')),'rgb(105, 64, 136)')
  assert.equal(await host.locator('button[data-tool=room]').evaluate(el => getComputedStyle(el).color),'rgb(248, 246, 252)')
  assert.equal(await host.locator('.floor-hint').count(),0)
  assert.equal(await drawing.evaluate(svg => svg.innerHTML),original)
})

test('opening inspector shows controls for its current style and saves the measured centre', async t => {
  const {host,plan} = await setup(t,900,false,'/?example=studio')
  assert.equal(await host.getByRole('button',{name:'Precise editing',exact:true}).count(),0)
  await host.getByRole('group',{name:'Floor plan canvas',exact:true}).press('Enter')
  const select = host.getByRole('group',{name:'Selection',exact:true})
  await select.getByLabel('Element',{exact:true}).selectOption('gap_1')
  await select.getByRole('button',{name:'Select',exact:true}).click()
  const form = host.getByRole('group',{name:'Edit opening',exact:true})
  await form.getByLabel('Fitting').selectOption('door:pocket')
  assert.equal(await form.locator('[name=hinge]').isVisible(),false)
  assert.equal(await form.locator('[name=swing]').isVisible(),false)
  await form.locator('[name=slide]').selectOption('right')
  await form.locator('[name=offset]').fill('3.6')
  await form.getByRole('button',{name:'Apply',exact:true}).click()
  const opening = (await plan()).openings.find(o => o.id === 'gap_1')
  assert.deepEqual([opening.kind,opening.offset,opening.slide],['pocket',3600,'right'])
})

test('rooms can be deleted by button or canvas key without text Backspace deleting them', async t => {
  const {page,host,plan,click} = await setup(t,900,false,'/?example=studio')
  const initialCount = await host.locator('[data-room-name]').count()
  await click(3800,2400)
  await host.getByRole('button',{name:'Delete room',exact:true}).click()
  assert.equal((await plan()).rooms.length,initialCount-1)
  assert.equal((await plan()).rooms.some(room => room.id === 'room_1'),false)

  await click(5400,2500)
  await page.keyboard.press('Backspace')
  assert.equal((await plan()).rooms.length,initialCount-2)

  await host.getByRole('button',{name:'Edit Bath'}).click()
  const name = host.getByRole('dialog',{name:'Bath'}).getByRole('textbox',{name:'Name',exact:true})
  await name.fill('Bath')
  await name.press('Backspace')
  assert.equal((await plan()).rooms.length,initialCount-2)
  await host.getByRole('button',{name:'Close precise editing'}).click()

  await click(1900,1900)
  await host.getByRole('button',{name:'Close precise editing'}).click()
  const canvas = host.getByRole('group',{name:'Floor plan canvas',exact:true})
  const itemsBefore = (await plan()).items.length
  await canvas.focus()
  await page.keyboard.press('Backspace')
  assert.equal((await plan()).items.length,itemsBefore-1)
})

test('touch dragging draws a floor and resizes its wall',async t => {
  const {host,page,screen,click,plan,tool} = await setup(t,520,true)
  const blank = await readFile(new URL('../snippets/empty.html',import.meta.url),'utf8')
  await host.evaluate((el,html) => {
    el.append(document.importNode(new DOMParser().parseFromString(html,'text/html').querySelector('script'),true))
  },blank)
  await host.locator('[data-empty][data-canvas-tool=select]').waitFor()
  const session = await page.context().newCDPSession(page)
  async function gesture(x,y,tx,ty) {
    const start = await screen(x,y), end = await screen(tx,ty)
    const send = (type, fraction) => session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd' ? [] : [{
      x:start[0]+(end[0]-start[0])*fraction,y:start[1]+(end[1]-start[1])*fraction,id:0,radiusX:2,radiusY:2
    }]})
    await send('touchStart',0)
    for (const fraction of [0.25,0.5,0.75,1]) await send('touchMove',fraction)
    await send('touchEnd',1)
  }
  const svg = host.locator('.floor-drawing > svg')
  const fitted = await svg.getAttribute('viewBox')
  await gesture(500,500,1400,1200)
  assert.notEqual(await svg.getAttribute('viewBox'),fitted)
  assert.equal((await plan()).rooms.length,0)
  await host.getByRole('button',{name:'Fit drawing'}).click()
  await tool('room')
  await gesture(0,2200,4000,5000)
  assert.equal((await plan()).rooms[0].w,4000)
  await click(1000,2800)
  const handle = host.locator('[data-plan-room="room_1"][data-plan-side="right"]')
  await handle.waitFor()
  const [x,y] = await handle.locator('ellipse').first().evaluate(node => [Number(node.getAttribute('cx')),Number(node.getAttribute('cy'))])
  await gesture(x,y,x+400,y)
  assert.equal((await plan()).rooms[0].w,4400)
})

test('wheel zoom keeps its pointer anchor while palettes crop the canvas at a constant scale', async t => {
  for (const width of [360,960]) {
    const {host,page,tool} = await setup(t,width)
    const drawing = host.locator('.floor-drawing > svg')
    const geometry = () => host.evaluate(el => {
      const root = el.shadowRoot, board = root.querySelector('.floor-board'), svg = root.querySelector('.floor-drawing > svg')
      const m = svg.getScreenCTM()
      return {height:el.getBoundingClientRect().height,boardHeight:board.clientHeight,scale:m.a,x:m.e,y:m.f}
    })
    const b = await drawing.boundingBox()
    const pointer = [Math.round(b.x+b.width*.62),Math.round(b.y+b.height*.54)]
    const before = await geometry()
    await page.mouse.move(...pointer); await page.mouse.wheel(0,-160)
    await page.waitForFunction(old => document.querySelector('webwriter-floor-plan').shadowRoot.querySelector('.floor-drawing > svg').getScreenCTM().a > old,before.scale)
    const zoomed = await geometry()
    const ratio = zoomed.scale/before.scale
    assert.ok(Math.abs((pointer[0]-before.x)*ratio+zoomed.x-pointer[0]) < .02)
    assert.ok(Math.abs((pointer[1]-before.y)*ratio+zoomed.y-pointer[1]) < .02)
    for (const name of ['room','item']) {
      await tool(name)
      const now = await geometry()
      assert.equal(now.height,zoomed.height)
      assert.equal(now.scale,zoomed.scale)
      assert.ok(Math.abs(now.x-zoomed.x)<.02 && Math.abs(now.y-zoomed.y)<.02)
      if (name === 'room') assert.ok(now.boardHeight < zoomed.boardHeight)
      else assert.equal(now.boardHeight,zoomed.boardHeight)
    }
    await page.keyboard.press('Escape')
    const defaultMode = await geometry()
    assert.equal(defaultMode.height,zoomed.height)
    assert.equal(defaultMode.scale,zoomed.scale)
    await page.mouse.move(...pointer); await page.mouse.wheel(0,160)
    await page.waitForFunction(old => Math.abs(document.querySelector('webwriter-floor-plan').shadowRoot.querySelector('.floor-drawing > svg').getScreenCTM().a-old)<.00001,before.scale)
    assert.equal(await host.locator(':scope > script').count(),0)
    await page.getByRole('button',{name:'Switch to reading'}).click()
    const reader = await geometry(), readBounds = await drawing.boundingBox()
    await page.mouse.move(readBounds.x+50,readBounds.y+60); await page.mouse.wheel(0,-120)
    await page.waitForFunction(old => document.querySelector('webwriter-floor-plan').shadowRoot.querySelector('.floor-drawing > svg').getScreenCTM().a>old,reader.scale)
  }
})

test('the authored title supports keyboard editing, cancellation, external replacement and reading mode', async t => {
  const {host,page,source,plan} = await setup(t)
  const field = host.getByRole('textbox',{name:'Plan title',exact:true})
  const tools = host.getByRole('group',{name:'Drawing tools'})
  const canvas = host.locator('.floor-board')
  const before = [await tools.boundingBox(),await canvas.boundingBox()]
  assert.equal(await field.inputValue(),'')
  assert.equal(await field.getAttribute('placeholder'),'Floor plan')
  await field.focus(); await field.fill('A rather long name which has not been committed')
  assert.deepEqual([await tools.boundingBox(),await canvas.boundingBox()],before)
  assert.deepEqual(await field.evaluate(el => {
    const css = getComputedStyle(el)
    return [css.fieldSizing,css.outlineStyle,css.borderTopStyle,css.backgroundColor]
  }),['content','none','none','rgba(0, 0, 0, 0)'])
  await field.press('Escape')
  assert.equal(await field.inputValue(),'')
  assert.equal(await host.locator(':scope > script').count(),0)
  await field.fill('Ground floor – west'); await field.press('Enter')
  assert.equal((await plan()).title,'Ground floor – west')
  await field.fill('Stale edit')
  await host.locator(':scope > script').evaluate(el => {el.textContent = el.textContent.replace('Ground floor – west','Revised title')})
  assert.equal(await field.inputValue(),'Revised title')
  assert.match(await source(),/Revised title/)
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await host.getByRole('heading',{name:'Revised title',exact:true}).isVisible(),true)
  assert.equal(await field.count(),0)
  await page.getByRole('button',{name:'Switch to editing'}).click()
  await field.fill(''); await field.press('Enter')
  assert.equal((await plan()).title,undefined)
  assert.equal(await field.inputValue(),'')

})

test('the metre grid and view-bar scale agree with plan geometry in edit and reading modes', async t => {
  const {host,page,screen} = await setup(t)
  const grid = host.locator('[data-plan-grid]')
  await grid.waitFor()
  const step = await grid.evaluate(rect => {
    const id = rect.getAttribute('fill').slice(5,-1)
    const pattern = rect.ownerSVGElement.querySelector('#'+CSS.escape(id))
    return [pattern.getAttribute('patternUnits'),+pattern.getAttribute('width'),+pattern.getAttribute('height')]
  })
  assert.deepEqual(step,['userSpaceOnUse',1000,1000])
  const legend = host.getByRole('group',{name:'Plan legend',exact:true})
  const bar = legend.locator('.floor-view-scale-mark')
  await legend.getByText('1 square = 1 m × 1 m',{exact:true}).waitFor()
  assert.equal(await legend.getByRole('img',{name:'North'}).count(),1)
  assert.equal(await host.locator('.floor-drawing > svg > g:not([id]) > text').filter({hasText:/^(N|0|2 m)$/}).count(),0)
  for (const action of ['Fit drawing','Zoom in','Zoom out','reading']) {
    if (action === 'reading') await page.getByRole('button',{name:'Switch to reading'}).click()
    else await host.getByRole('button',{name:action,exact:true}).click()
    const [x0,y0] = await screen(0,0), [x1,y1] = await screen(1000,1000)
    const m = Number((await legend.locator('.floor-view-scale-label').innerText()).replace(' m','').replace(',','.'))
    const width = (await bar.boundingBox()).width
    assert.ok(Math.abs((x1-x0)*m-width) < .1 && Math.abs((y1-y0)*m-width) < .1)
  }
})
