import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chromium} from 'playwright-core'
import {preview} from '../scripts/preview.mjs'
import catalogs from '../src/catalogs.json' with {type:'json'}
import {PlanLanguage} from '../src/localization.js'

test('the drawing controls follow all supported locales without changing authored content', async t => {
  const server = await preview(0)
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) })
  const browser = await chromium.launch({channel:'chrome',executablePath:process.env.CHROME || undefined})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:380,height:820}})
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(`http://127.0.0.1:${server.address().port}/?example=studio`)
  const widget = page.locator('webwriter-floor-plan')
  const drawing = widget.locator('.floor-drawing > svg')
  await drawing.waitFor()
  assert.equal(await drawing.locator(':scope > title').count(),0)
  await widget.hover({position:{x:6,y:6}})
  const authored = await widget.innerHTML()
  for (const [locale,catalog] of Object.entries(catalogs)) {
    await page.evaluate(tag=>{document.documentElement.lang = tag},locale)
    await widget.locator(`.floor-shell[lang="${locale}"]`).waitFor()
    assert.equal(await widget.locator('[data-tool="room"] span').textContent(),catalog.addRoom,locale)
    assert.equal(await widget.locator('option[value="sofa"]').textContent(),catalog.sofa,locale)
    assert.equal(await widget.locator('.floor-board').getAttribute('aria-label'),catalog.canvas,locale)
    assert.equal(await drawing.getAttribute('aria-label'),catalog.floorPlaceholder,locale)
    assert(await widget.locator('.floor-shell').evaluate(el=>el.scrollWidth <= el.clientWidth + 1),locale)
  }

  const fr = new PlanLanguage('fr')
  await page.evaluate(()=>{document.documentElement.lang = 'fr'})
  await widget.getByRole('button',{name:fr.t('editRoom',{name:'Living / Kitchen'})}).click()
  const field = widget.locator('.floor-fields input[name="label"]')
  await field.fill('Nom provisoire')
  await widget.evaluate(el=>el.lang = 'ar')
  await widget.locator('.floor-shell[lang="ar"][dir="rtl"]').waitFor()
  assert.equal(await field.inputValue(),'Nom provisoire')
  assert(await field.evaluate(el=>el.getRootNode().activeElement === el))
  await widget.evaluate(el=>el.removeAttribute('lang'))
  await widget.locator('.floor-shell[lang="fr"][dir="ltr"]').waitFor()
  assert.equal(await widget.innerHTML(),authored)
  assert.deepEqual(errors,[])
})
