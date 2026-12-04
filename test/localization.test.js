import assert from 'node:assert/strict'
import test from 'node:test'
import catalogs from '../src/catalogs.json' with {type:'json'}
import manifest from '../package.json' with {type:'json'}
import {PlanLanguage, localizedLabel} from '../src/localization.js'
import {DOORS, FLOORS, ITEMS, WINDOWS} from '../src/model.js'

const locales = `en-US en-GB en-CA en-AU en-IN fr es de-DE de-AT de-CH pt-PT pt-BR ru it pl
  zh-Hans zh-Hant hi ar bn ur id fa ja te tr vi ko bg hr cs da nl et fi el hu ga lv lt mt
  ro sk sl sv nb nn is uk sr sq mk bs cnr lb be ca gl ms he`.split(/\s+/)

test('all supported locales cover the interface and editing metadata', () => {
  assert.deepEqual(Object.keys(catalogs),locales)
  assert.deepEqual(manifest.keywords.filter(keyword=>keyword.startsWith('widget-lang-')),
    locales.map(locale=>`widget-lang-${locale}`))
  const keys = Object.keys(catalogs['en-US'])
  const tokens = value => value.match(/\{\w+\}/g)?.sort() ?? []
  for (const locale of locales) {
    const catalog = catalogs[locale]
    assert.deepEqual(Object.keys(catalog),keys)
    for (const key of keys) {
      assert(catalog[key].trim(),`${locale}: ${key}`)
      assert.deepEqual(tokens(catalog[key]),tokens(catalogs['en-US'][key]),`${locale}: ${key}`)
    }
    for (const entry of Object.values(manifest.editingConfig)) assert(entry.label[locale]?.trim(),locale)
    assert.equal(manifest.editingConfig['.'].description[locale],catalog.description)
    assert.equal(localizedLabel('gridSize')[locale],catalog.gridSize)
  }
  const fitting = (kind,type) => kind.replace(/_([a-z])/g,(_,letter)=>letter.toUpperCase()) + type
  for (const key of [...ITEMS,...FLOORS,...DOORS.map(kind=>fitting(kind,'Door')),...WINDOWS.map(kind=>fitting(kind,'Window'))]) {
    assert(keys.includes(key),key)
  }
})

test('locale matching preserves script and region and formats substitutions', () => {
  assert.equal(new PlanLanguage('de').locale,'de-DE')
  assert.equal(new PlanLanguage('de-CH').locale,'de-CH')
  assert.equal(new PlanLanguage('zh-TW').locale,'zh-Hant')
  assert.equal(new PlanLanguage('cnr').locale,'cnr')
  assert.equal(new PlanLanguage('xx-XX').locale,'en-US')
  assert.equal(new PlanLanguage('ar-EG').direction,'rtl')
  const language = new PlanLanguage('fr')
  assert(language.t('gridLegend',{side:0.25}).includes('0,25'))
  assert(language.t('editRoom',{name:'<Room> {count}'}).includes('<Room> {count}'))
})
