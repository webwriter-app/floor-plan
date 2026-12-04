import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {preview} from '../scripts/preview.mjs'

test('print uses a fitted vector sheet in WebWriter and browser print, preserving screen state', async t => {
  const server = await preview(0)
  t.after(() => { server.closeAllConnections(); return new Promise(resolve=>server.close(resolve)) })
  const browser = await chromium.launch({channel:'chrome',executablePath:process.env.CHROME || undefined})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:820,height:900}})
  await page.goto('http://127.0.0.1:'+server.address().port+'/?example=studio')
  const host=page.locator('webwriter-floor-plan'), drawing=host.locator('.floor-drawing > svg')
  const title=host.getByRole('textbox',{name:'Plan title'})
  await title.fill('Garden studio')
  await title.press('Enter')
  const fitted=await drawing.getAttribute('viewBox')
  await host.getByRole('button',{name:'Zoom in'}).click()
  await host.locator('.floor-board').press('ArrowRight')
  const camera=await drawing.getAttribute('viewBox')
  assert.notEqual(fitted,camera)
  const source=await host.locator('script').textContent()
  const print=host.locator('.floor-print'), sheet=print.locator('svg')
  for (const mode of ['editor','browser']) {
    if (mode==='editor') await host.evaluate(el=>el.classList.add('ww-beforeprint'))
    else {
      await host.getByRole('button',{name:'3D',exact:true}).click()
      await host.locator('.floor-3d[data-ready]').waitFor()
      await page.emulateMedia({media:'print'})
    }
    await sheet.waitFor()
    assert.equal(await host.locator('.floor-shell').isVisible(),false)
    assert.equal(await print.locator('figcaption').textContent(),'Garden studio')
    const printBox=(await sheet.getAttribute('viewBox')).split(/\s+/).map(Number)
    assert.ok(fitted.split(/\s+/).every((n,i)=>Math.abs(Number(n)-printBox[i]) < 0.00001))
    assert.equal(await sheet.locator(':scope > rect, [data-plan-grid], [data-editor-overlay], [tabindex]').count(),0)
    assert.equal(await sheet.locator('text').filter({hasText:/^N$/}).count(),1)
    assert.ok(await sheet.locator('text').filter({hasText:/^\d+(?:\.\d+)? m$/}).count())
    if (mode==='editor') await host.evaluate(el=>el.classList.remove('ww-beforeprint'))
    else {
      const pdf=await page.pdf({format:'A4',printBackground:false,margin:{left:'16mm',right:'16mm',top:'15mm',bottom:'15mm'},path:process.env.FLOOR_PLAN_PDF})
      assert.equal(pdf.subarray(0,4).toString(),'%PDF')
      await page.emulateMedia({media:'screen'})
      await host.getByRole('button',{name:'2D',exact:true}).click()
    }
    assert.equal(await print.isVisible(),false)
    assert.equal(await drawing.getAttribute('viewBox'),camera)
    assert.equal(await host.locator('script').textContent(),source)
  }
})

test('status changes between a neutral check and a counted, light-dismissable issue list', async t => {
  const server=await preview(0)
  t.after(() => {server.closeAllConnections();return new Promise(resolve=>server.close(resolve))})
  const browser=await chromium.launch({channel:'chrome',executablePath:process.env.CHROME || undefined})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:480,height:800}})
  await page.goto('http://127.0.0.1:'+server.address().port+'/?example=studio')
  page.setDefaultTimeout(5000)
  const widget=page.locator('webwriter-floor-plan')
  const button=widget.getByRole('button',{name:/Plan status/i})
  await button.click()
  await widget.getByText('No errors or warnings.').waitFor()
  await page.keyboard.press('Escape')
  await widget.locator(':scope > script[type="text/x-archlang"]').evaluate(el=>{
    el.textContent=el.textContent.replace('size 4800x5300','size 1000x1000')
  })
  await widget.locator('.plan-status-trigger[data-state="warning"]').waitFor()
  const n=Number(await button.locator('.plan-status-count').textContent())
  assert.ok(n>0)
  await button.click()
  const panel=widget.locator('.plan-status-popover')
  assert.equal(await panel.locator('li').count(),n)
  const box=await panel.boundingBox()
  assert.ok(box.width>100 && box.x>=0 && box.x+box.width<=480.5)
  await page.keyboard.press('Escape')
  assert.equal(await panel.isVisible(),false)
})
