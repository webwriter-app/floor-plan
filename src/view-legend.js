const svgNamespace = 'http://www.w3.org/2000/svg'

const directChildren = node => [...node.children]

// The renderer emits anonymous page decorations after its named architectural layers.
export function isNorthLegend(node) {
  const [arrow,word] = node.children
  return node.childElementCount === 2 && arrow?.localName === 'polygon' &&
    /^rotate\(/.test(arrow.getAttribute('transform')) && word?.localName === 'text'
}

export function isScaleLegend(node) {
  const [dark,light,zero,distance] = node.children
  return node.childElementCount === 4 && dark?.localName === 'rect' && light?.localName === 'rect' &&
    light.getAttribute('fill') === 'none' && zero?.localName === 'text' && zero.textContent.trim() === '0' &&
    distance?.localName === 'text' && /^\d+(?:[.,]\d+)?\s*\S+/.test(distance.textContent.trim())
}

function niceMetres(maximum) {
  const power = 10 ** Math.floor(Math.log10(maximum))
  const fraction = maximum / power
  return (fraction >= 5 ? 5 : fraction >= 2 ? 2 : 1) * power
}

export class ViewLegend {
  constructor(bar, gridStep, language) {
    this.gridMetres = gridStep / 1000
    this.language = language
    this.number = new Intl.NumberFormat(language.locale, {maximumSignificantDigits: 6})
    this.bar = bar
    this.document = bar.ownerDocument
    this.container = this.document.createElement('span')
    this.container.className = 'floor-view-legends'
    this.container.setAttribute('role','group')
    this.container.dataset.i18nLabel = 'planLegend'
    bar.prepend(this.container)
    this.gridKey = this.document.createElement('span')
    this.gridKey.className = 'floor-grid-key'
    this.container.append(this.gridKey)
    this.setGrid(true, this.gridMetres)
  }

  setGrid(visible, metres) {
    this.gridVisible = Boolean(visible)
    const value = Number(metres)
    if (Number.isFinite(value) && value > 0) this.gridMetres = value
    const side = this.number.format(this.gridMetres)
    this.gridKey.textContent = this.language.t('gridLegend',{side})
    this.gridKey.hidden = !this.gridVisible
    this.container.hidden = !this.svg || !this.container.querySelector('.floor-view-north, .floor-view-scale') && !this.gridVisible
  }

  refreshLanguage() {
    this.number = new Intl.NumberFormat(this.language.locale,{maximumSignificantDigits:6})
    this.setGrid(this.gridVisible,this.gridMetres)
    const north = this.container.querySelector('.floor-view-north')
    if (north) {
      north.setAttribute('aria-label',this.language.t('north'))
      const group = north.firstElementChild
      group.querySelector('text').textContent = this.language.t('northSymbol')
      const bounds = group.getBBox()
      if (bounds.width && bounds.height) north.setAttribute('viewBox',`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`)
    }
    this.update()
  }

  mount(svg) {
    this.svg = svg
    this.container.replaceChildren()
    this.scaleLength = null
    if (!svg) {
      this.container.hidden = true
      return
    }

    const groups = [...svg.children].filter(node => node.localName === 'g' && !node.id && !node.hasAttribute('data-arch-id'))
    const scale = groups.slice().reverse().find(isScaleLegend)
    const north = groups.slice().reverse().find(node => node !== scale && isNorthLegend(node))
    if (north) this.mountNorth(north)
    if (scale) this.mountScale(scale)
    this.container.append(this.gridKey)
    this.container.hidden = !this.container.querySelector('.floor-view-north, .floor-view-scale') && !this.gridVisible
    this.update()
  }

  mountNorth(group) {
    group.querySelector('text').textContent = this.language.t('northSymbol')
    let bounds
    try { bounds = group.getBBox() } catch { return }
    if (!bounds.width || !bounds.height) return
    const view = this.document.createElementNS(svgNamespace, 'svg')
    view.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`)
    view.setAttribute('role', 'img')
    view.setAttribute('aria-label',this.language.t('north'))
    view.classList.add('floor-view-north')
    for (const shape of group.querySelectorAll('polygon,text')) shape.setAttribute('fill', 'currentColor')
    group.remove()
    view.append(group)
    this.container.append(view)
  }

  mountScale(group) {
    const rectangles = directChildren(group).filter(node => node.localName === 'rect')
    this.scaleLength = rectangles.reduce((sum, node) => sum + Number(node.getAttribute('width')), 0)
    if (!Number.isFinite(this.scaleLength) || this.scaleLength <= 0) {
      this.scaleLength = null
      return
    }
    group.remove()
    const scale = this.document.createElement('span')
    scale.className = 'floor-view-scale'
    const mark = this.document.createElement('span')
    mark.className = 'floor-view-scale-mark'
    const label = this.document.createElement('span')
    label.className = 'floor-view-scale-label'
    scale.append(mark, label)
    this.scaleMark = mark
    this.scaleLabel = label
    this.container.append(scale)
  }

  update() {
    if (!this.svg || !this.scaleLength || !this.scaleMark) return
    const matrix = this.svg.getScreenCTM()
    if (!matrix) return
    const pixelsPerUnit = Math.hypot(matrix.a, matrix.b)
    if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) return
    const metres = niceMetres(68 / (pixelsPerUnit * 1000))
    const pixels = metres * 1000 * pixelsPerUnit
    this.scaleMark.style.width = `${pixels}px`
    this.scaleLabel.textContent = `${this.number.format(metres)} m`
  }
}
