import {sanitizeSvg} from './svg-sanitize.ts'
import {isNorthLegend, isScaleLegend} from './view-legend.js'
import {correctRoomAreas} from './model.js'

const svgNamespace = 'http://www.w3.org/2000/svg'

// Add a header by extending the paper viewBox and translating the original
// drawing as a unit. The compiler's measured scale geometry stays unchanged,
// so it continues to have the same SVG-to-paper ratio as the plan.
function addPrintHeader(svg, title) {
  const children = [...svg.children]
  const scale = children.slice().reverse().find(isScaleLegend)
  const north = children.slice().reverse().find(node => node !== scale && isNorthLegend(node))
  const sourceBox = (svg.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number)
  if (sourceBox.length !== 4 || !sourceBox.every(Number.isFinite) || !(sourceBox[2] > 0 && sourceBox[3] > 0)) return

  // getBBox is in SVG user units, which are also used by the measured scale.
  const bounds = new Map()
  for (const legend of [scale,north].filter(Boolean)) {
    try { bounds.set(legend, legend.getBBox()) } catch { /* Keep a title-only header. */ }
  }
  const scaleBox = bounds.get(scale), northBox = bounds.get(north)
  const legendHeight = Math.max(scaleBox?.height || 0, northBox?.height || 0)
  const headerHeight = Math.max(220, legendHeight + Math.max(36, legendHeight * .35))
  const margin = Math.max(18, headerHeight * .24)
  const titleFontSize = Math.max(16,legendHeight * .52)

  // A group-level translation keeps every compiled path, pattern, and mask
  // together while reserving the new space above it.
  const content = svg.ownerDocument.createElementNS(svgNamespace,'g')
  content.setAttribute('data-print-plan','')
  content.setAttribute('transform',`translate(0 ${headerHeight})`)
  for (const child of children) {
    if (['defs','title','desc','metadata','style'].includes(child.localName)) continue
    if (child === scale || child === north) continue
    content.append(child)
  }
  svg.append(content)
  let drawingBox
  try { drawingBox = content.getBBox() } catch { drawingBox = null }
  if (!drawingBox?.width || !drawingBox?.height) {
    drawingBox = {x:sourceBox[0],y:sourceBox[1],width:sourceBox[2],height:sourceBox[3]}
  }
  const scaleWidth = scaleBox?.width ?? 0
  const northWidth = northBox?.width ?? 0
  const width = Math.max(drawingBox.width + margin * 2, titleFontSize * 6 + scaleWidth + northWidth + margin * 5)
  const x = drawingBox.x - (width - drawingBox.width) / 2
  const y = drawingBox.y
  const height = drawingBox.height + headerHeight + margin
  const northX = x + width - margin - northWidth / 2
  const scaleX = Math.min(x + width * .59, northX - northWidth / 2 - margin - scaleWidth / 2)

  const header = svg.ownerDocument.createElementNS(svgNamespace,'g')
  header.setAttribute('data-print-header','')
  header.setAttribute('data-print-header-height',String(headerHeight))
  const rowY = y + headerHeight / 2
  const placeLegend = (legend, box, targetX) => {
    if (!legend || !box) return
    const dx = targetX - (box.x + box.width / 2)
    const dy = rowY - (box.y + box.height / 2)
    const original = legend.getAttribute('transform')
    legend.setAttribute('transform',`translate(${dx} ${dy})${original ? ` ${original}` : ''}`)
    header.append(legend)
  }

  const titleNode = svg.ownerDocument.createElementNS(svgNamespace,'text')
  titleNode.setAttribute('data-print-title','')
  titleNode.setAttribute('x',String(x + margin))
  titleNode.setAttribute('y',String(rowY))
  titleNode.setAttribute('dominant-baseline','central')
  titleNode.setAttribute('font-family','Arial, sans-serif')
  titleNode.setAttribute('font-size',String(titleFontSize))
  titleNode.setAttribute('font-weight','600')
  titleNode.textContent = title
  header.append(titleNode)
  if (scaleBox) placeLegend(scale,scaleBox,scaleX)
  if (northBox) placeLegend(north,northBox,northX)
  svg.append(header)
  const available = (scaleBox ? scaleX - scaleWidth / 2 : northX - northWidth / 2) - x - margin * 2
  if (available > 0 && titleNode.getComputedTextLength() > available) {
    titleNode.setAttribute('textLength',String(available))
    titleNode.setAttribute('lengthAdjust','spacingAndGlyphs')
  }
  svg.setAttribute('viewBox',`${x} ${y} ${width} ${height}`)
}

export class PrintPlan {
  constructor(host) {
    this.host = host
    const doc = host.ownerDocument
    this.figure = doc.createElement('figure')
    this.figure.className = 'floor-print'
    this.heading = doc.createElement('figcaption')
    const surface = doc.createElement('div')
    // Isolate pattern and mask IDs from the simultaneously mounted screen SVG.
    this.sheet = surface.attachShadow({mode:'open'})
    this.figure.append(this.heading,surface)
    host.shadowRoot.append(this.figure)
  }
  connect() {
    const win = this.host.ownerDocument.defaultView
    if (!win || this.listeners) return
    this.media = win.matchMedia('print')
    this.listeners = new AbortController()
    const options = {signal:this.listeners.signal}
    win.addEventListener('beforeprint', () => { this.printEvent=true; this.update() },options)
    win.addEventListener('afterprint', () => { this.printEvent=false; this.update() },options)
    this.media.addEventListener('change', () => this.update(),options)
    this.update()
  }
  update() {
    const {host} = this
    if (!this.printEvent && !this.media?.matches) {
      if (this.sheet.firstChild) {
        this.sheet.replaceChildren()
        this.heading.textContent = ''
      }
      this.source = undefined
      this.title = undefined
      return
    }
    const source = host.compiled?.pages?.[host.levelIndex]?.svg || host.compiled?.svg || ''
    const {locale, t, number} = host.language
    const heading = host.plan?.title || (!host.plan && source && sanitizeSvg(source,{doc:host.ownerDocument,parser:new DOMParser()})?.querySelector?.('title')?.textContent) || t('floorPlaceholder')
    if (source === this.source && heading === this.title && locale === this.locale) return
    this.source = source
    this.title = heading
    this.locale = locale
    this.figure.lang = locale
    const svg = source && sanitizeSvg(source,{doc:host.ownerDocument,parser:new DOMParser()})
    this.heading.textContent = heading
    if (!svg) {
      this.sheet.replaceChildren(host.ownerDocument.createTextNode(t('drawFailed')))
      return
    }
    correctRoomAreas(svg,host.plan,number.format)
    svg.querySelector(':scope > rect')?.remove()
    svg.setAttribute('role','img')
    svg.setAttribute('aria-label',this.heading.textContent)
    for (const el of svg.querySelectorAll('[tabindex], [role="button"]')) {
      el.removeAttribute('tabindex')
      el.removeAttribute('role')
    }
    svg.style.cssText = 'display:block;width:100%;height:auto;max-height:180mm;background:transparent'
    this.sheet.replaceChildren(svg)
    const north = [...svg.children].find(isNorthLegend)
    if (north) north.querySelector('text').textContent = t('northSymbol')
    // beforeprint can run while the print sheet is still display:none.
    // Measure the SVG legends without shifting the on-screen drawing.
    if (!this.media.matches) this.figure.style.cssText = 'display:block;position:absolute;visibility:hidden'
    try {
      addPrintHeader(svg,this.heading.textContent)
    } finally {
      this.figure.removeAttribute('style')
    }
  }
  disconnect() {
    this.listeners?.abort()
    this.listeners = undefined
    this.media = undefined
    this.printEvent = false
    this.update()
  }
}
