import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { preview } from '../scripts/preview.mjs'
import { decodePlan } from '../src/model.js'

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
async function setup(t, width = 900, touch = false) {
  const page = await browser.newPage({viewport:{width,height:900},hasTouch:touch})
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.goto(url)
  const host = page.locator('webwriter-floor-plan')
  await host.locator('.floor-drawing > svg').waitFor()
  const tool = name => host.locator('button[data-tool="'+name+'"]').click()
  const kind = name => host.locator('button[data-kind="'+name+'"]').click()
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
  const source = () => host.locator(':scope > script[type="text/x-archlang"]').textContent()
  const plan = async () => decodePlan(await source())
  return {page,host,tool,kind,screen,click,drag,plan,source}
}

test('direct edit, adjacent walls, floor finishes, palette placement and calculated measurements', async t => {
  const {page,host,tool,kind,click,drag,plan} = await setup(t)
  assert.equal(await host.locator(':scope > script').count(),0)
  const savedLabel = 'Sitting room <'+'/script> {study}'
  const labelBox = await host.locator('text[data-arch-id="room_1"]').filter({hasText:'Living / Kitchen'}).first().boundingBox()
  await page.mouse.dblclick(labelBox.x + labelBox.width/2, labelBox.y + labelBox.height/2)
  await host.getByRole('textbox',{name:'Room label'}).fill(savedLabel)
  await page.keyboard.press('Enter')
  assert.equal((await plan()).rooms[0].label,savedLabel)
  await drag(4800,2700,5100,2700)
  assert.equal((await plan()).rooms[0].w,5100)
  assert.equal((await plan()).rooms[1].x,5100)

  await host.getByRole('button',{name:'Zoom out'}).click()
  await tool('room'); await kind('stone')
  await drag(10000,3000,8000,0)
  const added = (await plan()).rooms.at(-1)
  assert.deepEqual([added.x,added.y,added.w,added.h,added.floor],[8000,0,2000,3000,'stone'])
  assert.match(await host.locator('.floor-summary').textContent(),/48[,.]4/)

  await tool('item'); await kind('desk'); await click(8400,800)
  const desk = (await plan()).items.at(-1)
  assert.deepEqual([desk.x,desk.y,desk.kind],[8400,800,'desk'])
  await tool('select')
  await drag(8700,1100,8900,1300)
  assert.deepEqual([(await plan()).items.at(-1).x,(await plan()).items.at(-1).y],[8600,1000])

  for (const [type,variant,y] of [['door','pocket',1000],['window','tilt_turn',2300]]) {
    await tool(type); await kind(variant); await click(10000,y)
    assert.equal((await plan()).openings.at(-1).kind,variant)
  }
  await tool('opening'); await click(9400,0)
  assert.equal((await plan()).openings.at(-1).type,'opening')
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
  await host.locator('button[data-tool=select]').click()
  await host.locator('text[data-arch-id=room_1]').filter({hasText:'Revised room'}).first().dblclick()
  await host.getByRole('textbox',{name:'Room label'}).fill('Unsaved')
  await page.getByRole('button',{name:'Switch to reading'}).click()
  assert.equal(await host.getByRole('textbox',{name:'Room label'}).count(),0)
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
  await host.getByText('This widget contains two or more floor plans.',{exact:false}).waitFor()
  assert.equal(await block.count(),2)
  await host.evaluate(el => {
    const wrapper = document.createElement('section')
    const second = document.createElement('webwriter-floor-plan')
    wrapper.contentEditable='true'; wrapper.append(second); el.after(wrapper)
  })
  const second = page.locator('section > webwriter-floor-plan')
  await second.locator('button[data-tool=room]').waitFor()
  await second.evaluate(el => {el.parentElement.contentEditable='false'})
  await second.locator('button[data-tool=room]').waitFor({state:'hidden'})
})

test('keyboard placement and narrow edit/read layouts',async t => {
  const {page,host,tool,kind,plan} = await setup(t,360)
  await tool('item'); await kind('bed')
  await host.getByText('Precise editing',{exact:true}).click()
  await host.getByLabel('X (m)',{exact:true}).fill('2.5')
  await host.getByLabel('Y (m)',{exact:true}).fill('3')
  await host.getByRole('button',{name:'Add furniture'}).focus()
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
})

test('blank snippet starts in Select and draws a first room only with the Room tool', async t => {
  const {page,host,tool,drag,plan,source} = await setup(t)
  const blank = await readFile(new URL('../snippets/empty.html',import.meta.url),'utf8')
  await host.evaluate((el,html) => {
    el.append(document.importNode(new DOMParser().parseFromString(html,'text/html').querySelector('script'),true))
  },blank)
  await host.locator('.floor-board[data-empty][data-canvas-tool=select]').waitFor()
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
  const stored = await source()
  const fitted = await svg.getAttribute('viewBox')
  await host.getByRole('button',{name:'Zoom in'}).click()
  assert.notEqual(await svg.getAttribute('viewBox'),fitted)
  const pan = host.getByRole('button',{name:'Pan drawing'})
  await pan.click()
  const zoomed = await svg.getAttribute('viewBox')
  await pan.press('ArrowRight')
  assert.notEqual(await svg.getAttribute('viewBox'),zoomed)
  await host.getByRole('button',{name:'Fit drawing'}).click()
  assert.equal(await svg.getAttribute('viewBox'),fitted)
  assert.equal(await source(),stored)
})

test('background drags pan from margins and room floors while taps keep their original action', async t => {
  const {page,host,tool,click,drag,screen} = await setup(t)
  const svg = host.locator('.floor-drawing > svg')
  const view = () => svg.getAttribute('viewBox')
  const fit = () => host.getByRole('button',{name:'Fit drawing'}).click()
  const fitted = await view()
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
  assert.match(await host.locator('.floor-selection').innerText(),/Living \/ Kitchen/)
  await drag(5800,2100,6150,2300)
  assert.notEqual(await view(),fitted)
  assert.match(await host.locator('.floor-selection').innerText(),/Living \/ Kitchen/)
  await fit()
  for (const name of ['item','door','window','opening']) {
    await tool(name)
    await drag(3800,2400,4200,2800)
    assert.notEqual(await view(),fitted)
    assert.equal(await host.locator('.floor-message').innerText(),'')
    assert.equal(await host.locator(':scope > script').count(),0)
    await fit()
  }
  await tool('item')
  await page.mouse.move(...await screen(3800,2400)); await page.mouse.down()
  await page.keyboard.press('Escape'); await page.mouse.up()
  assert.equal(await host.locator(':scope > script').count(),0)
  // Pointer capture keeps a pan active outside the drawing, then releases it.
  await tool('select')
  await page.mouse.move(...await screen(3800,2400)); await page.mouse.down()
  await page.mouse.move(b.x+30,b.y-10,{steps:4}); await page.mouse.up()
  const released = await view()
  assert.notEqual(released,fitted)
  await page.mouse.move(b.x+90,b.y+100)
  assert.equal(await view(),released)
  await fit()
  await page.getByRole('button',{name:'Switch to reading'}).click()
  await drag(7000,1400,7400,1850)
  assert.notEqual(await view(),fitted)
  assert.equal(await host.locator(':scope > script').count(),0)
  assert.equal(await host.getByRole('button',{name:'Pan drawing'}).getAttribute('aria-pressed'),'false')
})

test('drawing controls follow the WebWriter theme without recoloring authored finishes', async t => {
  const {host,tool} = await setup(t)
  const drawing = host.locator('.floor-drawing > svg')
  const original = await drawing.evaluate(svg => svg.innerHTML)
  await host.evaluate(el => {
    el.style.setProperty('--ww-theme-accent-1','#694088')
    el.style.setProperty('--ww-surface','#f8f6fc')
  })
  const color = button => button.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(await color(host.locator('button[data-tool=select]')),'rgb(105, 64, 136)')
  assert.equal(await color(host.locator('button[data-tool=room]')),'rgb(248, 246, 252)')
  await tool('room')
  assert.equal(await color(host.locator('button[data-tool=room]')),'rgb(105, 64, 136)')
  assert.equal(await host.locator('.floor-hint').count(),0)
  assert.equal(await drawing.evaluate(svg => svg.innerHTML),original)
})

test('opening inspector shows controls for its current style and saves the measured centre', async t => {
  const {host,plan} = await setup(t)
  await host.getByText('Precise editing',{exact:true}).click()
  const select = host.getByRole('group',{name:'Selection',exact:true})
  await select.getByLabel('Element',{exact:true}).selectOption('gap_1')
  await select.getByRole('button',{name:'Select',exact:true}).click()
  const form = host.getByRole('group',{name:'Edit door',exact:true})
  await form.locator('[name=kind]').selectOption('pocket')
  assert.equal(await form.locator('[name=hinge]').isVisible(),false)
  assert.equal(await form.locator('[name=swing]').isVisible(),false)
  await form.locator('[name=slide]').selectOption('right')
  await form.locator('[name=offset]').fill('3.6')
  await form.getByRole('button',{name:'Apply',exact:true}).click()
  const opening = (await plan()).openings.find(o => o.id === 'gap_1')
  assert.deepEqual([opening.kind,opening.offset,opening.slide],['pocket',3600,'right'])
})

test('touch dragging draws a floor and resizes its wall',async t => {
  const {host,page,screen,plan,tool} = await setup(t,520,true)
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
  await gesture(0,0,4000,3000)
  assert.equal((await plan()).rooms[0].w,4000)
  await tool('select')
  await gesture(4000,1500,4400,1500)
  assert.equal((await plan()).rooms[0].w,4400)
})
