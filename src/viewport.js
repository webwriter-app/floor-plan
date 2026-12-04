import { ViewLegend } from './view-legend.js'

// Ignore tap and mouse jitter before taking a gesture away from a click action.
export const dragThreshold = 4
export const planGridStep = 1000
let gridSequence = 0

// Temporary camera state, in the same millimetres as the annotated SVG.
export class Viewport {
  constructor(board, onChange, onLevel, language) {
    this.board = board
    this.onChange = onChange
    this.zoom = 1
    this.gridVisible = true
    this.gridMetres = 1
    this.gridId = `floor-plan-grid-${++gridSequence}`
    this.bar = board.ownerDocument.createElement('div')
    this.bar.className = 'floor-views'
    this.bar.setAttribute('role','group')
    this.bar.dataset.i18nLabel = 'drawingView'
    this.bar.innerHTML = `<select data-i18n-label="storey" hidden></select>
      <button type="button" data-i18n-label="zoomOut" data-i18n-title="zoomOut">−</button>
      <button type="button" data-i18n-label="fitDrawing" data-i18n-title="fitDrawing" data-i18n="fit"></button>
      <button type="button" data-i18n-label="zoomIn" data-i18n-title="zoomIn">+</button>`
    board.append(this.bar)
    this.legend = new ViewLegend(this.bar, planGridStep, language)
    this.level = this.bar.querySelector('select')
    this.level.addEventListener('change', () => onLevel(this.level.selectedIndex))
    const [away,fit,near] = this.bar.querySelectorAll('button')
    board.addEventListener('keydown',e => {
      if (e.target !== board || !this.svg) return
      const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      this.moved = true
      this.center = this.center.map((v,i) => v + step[i] * this.extent[i+2] / (8*this.zoom))
      this.apply()
    })
    fit.addEventListener('click', () => this.fit())
    away.addEventListener('click', () => this.scale(1/1.5))
    near.addEventListener('click', () => this.scale(1.5))
    board.addEventListener('wheel', e => {
      if (!this.svg?.contains(e.target) || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return
      const matrix = this.svg.getScreenCTM()
      if (!matrix) return
      // Wheel deltas are expressed in pixels, lines, or pages depending on the device.
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? board.clientHeight : 1
      const delta = e.deltaY * unit
      if (!delta) return
      const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
      const previousZoom = this.zoom
      const nextZoom = Math.max(0.125,Math.min(8,previousZoom * Math.exp(-delta * 0.002)))
      if (nextZoom === previousZoom) return
      e.preventDefault()
      this.endDrag()
      this.center = [
        point.x - (point.x - this.center[0]) * previousZoom / nextZoom,
        point.y - (point.y - this.center[1]) * previousZoom / nextZoom,
      ]
      this.zoom = nextZoom
      this.moved = true
      this.apply()
      this.onChange(e)
      this.focusCanvas({preserveInspector: true})
    }, {passive:false})
    board.addEventListener('pointerdown', e => {
      if (!board.hasAttribute('data-canvas-tool')) {
        if (this.startDrag(e)) e.stopPropagation()
      }
    },true)
    board.addEventListener('pointermove', e => this.moveDrag(e))
    board.addEventListener('pointerup', e => {
      if (this.drag?.id !== e.pointerId) return
      this.moveDrag(e)
      const tap = !this.drag.moving && this.drag.onTap
      this.activatePress()
      this.endDrag()
      if (tap) tap(e)
      this.focusCanvas({preserveInspector: Boolean(tap)})
    })
    for (const event of ['lostpointercapture','pointercancel']) {
      board.addEventListener(event,e => { if (this.drag?.id === e.pointerId) this.endDrag() })
    }
    board.addEventListener('keydown',e => {
      if (this.drag && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.endDrag() }
    })
  }
  startDrag(e, onTap) {
    if (this.drag || !e.isPrimary || e.button !== 0 || !this.svg?.contains(e.target)) return false
    const matrix = this.svg.getScreenCTM()
    if (!matrix) return false
    e.preventDefault()
    this.board.setPointerCapture(e.pointerId)
    this.drag = {id:e.pointerId,x:e.clientX,y:e.clientY,center:[...this.center],matrix:matrix.inverse(),onTap}
    this.beginPress()
    return true
  }
  focusCanvas({preserveInspector = false} = {}) {
    const root = this.board.getRootNode()
    const active = root?.activeElement
    if (preserveInspector && active?.closest?.('.floor-inspector[open]')) return
    this.board.focus({preventScroll:true})
  }
  beginPress() {
    const root = this.board.getRootNode()
    if (!root.host?.isContentEditable || root.host.selectionStates?.has('ww-element-capture-selected')) {
      this.focusCanvas()
      return
    }
    // The raw drawing owns an undecided press. It opts out of automatic click
    // capture until a drag starts or a tap completes. The board owns keyboard
    // focus for the accepted gesture, which also acquires WebWriter capture.
    const surface = this.board.querySelector('.floor-drawing')
    this.press = {surface, previous:root.activeElement ?? this.board.ownerDocument.activeElement}
    surface.setAttribute('data-ww-capture-selection','false')
    // Focus moves between two descendants of one shadow host are retargeted to
    // the same host and hidden from its document. End the old focus first so
    // WebWriter observes each of these deliberate focus entries.
    root.activeElement?.blur()
    surface.focus({preventScroll:true})
  }
  activatePress() {
    if (!this.press) return
    if (this.press.surface.getRootNode().activeElement === this.press.surface) this.press.surface.blur()
    this.focusCanvas()
    this.press.surface.removeAttribute('data-ww-capture-selection')
    this.press = null
  }
  cancelPress() {
    if (!this.press) return
    const {surface,previous} = this.press
    this.press = null
    if (surface.getRootNode().activeElement === surface) {
      surface.blur()
      if (previous?.isConnected && previous !== surface) previous.focus?.({preventScroll:true})
    }
    surface.removeAttribute('data-ww-capture-selection')
  }
  moveDrag(e) {
    const d = this.drag
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX-d.x, dy = e.clientY-d.y
    if (!d.moving && Math.hypot(dx,dy) < dragThreshold) return
    if (!d.moving) this.activatePress()
    d.moving = this.moved = true
    this.board.toggleAttribute('data-pan-dragging',true)
    // Transform the displacement through the matrix saved before the viewBox moved.
    const offset = new DOMPoint(dx,dy,0,0).matrixTransform(d.matrix)
    this.center = [d.center[0]-offset.x,d.center[1]-offset.y]
    this.apply()
  }
  endDrag() {
    const id = this.drag?.id
    this.drag = null
    this.cancelPress()
    this.board.removeAttribute('data-pan-dragging')
    if (id !== undefined && this.board.hasPointerCapture(id)) this.board.releasePointerCapture(id)
  }
  mount(svg, isEmpty, reset, keepView = false) {
    this.endDrag()
    this.svg = svg
    this.bar.hidden = !svg
    this.legend.mount(svg)
    if (!svg) return
    this.fitExtent = isEmpty ? [-1000,-1000,10000,7000] : svg.getAttribute('viewBox').split(/[\s,]+/).map(Number)
    if (!keepView || !this.extent) this.extent = this.fitExtent
    const page = svg.querySelector(':scope > rect:not([data-plan-grid])')
    this.board.style.backgroundColor = page?.getAttribute('fill') || ''
    this.ensureGrid(page)
    this.connect()
    if (reset) { this.zoom = 1; this.moved = false }
    if (!this.center || (this.zoom === 1 && !this.moved)) this.recenter()
    this.apply()
  }
  recenter() {
    const [x,y,w,h] = this.extent
    this.center = [x+w/2,y+h/2]
  }
  fit() {
    if (!this.svg) return
    const box = this.svg.getBoundingClientRect()
    if (!box.width || !box.height) return
    this.extent = this.fitExtent
    const base = Math.min(box.width/this.extent[2], box.height/this.extent[3])
    const cutout = Math.max(0, this.board.getBoundingClientRect().top + this.board.clientTop - box.top)
    const visible = box.height - (cutout > 1 ? cutout : 0)
    const scale = Math.min(box.width/this.extent[2], visible/this.extent[3])
    if (!scale) return
    this.zoom = scale/base
    this.moved = visible !== box.height
    this.recenter()
    this.center[1] -= (box.height-visible)/(2*scale)
    this.endDrag()
    this.apply()
    this.onChange()
  }
  scale(factor) {
    if (!this.svg) return
    this.endDrag()
    this.zoom = Math.max(0.125,Math.min(8,this.zoom*factor))
    this.apply()
    this.onChange()
  }
  setGrid(visible, metres) {
    if (this.gridVisible === visible && this.gridMetres === metres) return
    this.gridVisible = visible
    this.gridMetres = metres
    const step = this.gridMetres * 1000
    if (this.gridPattern) {
      this.gridPattern.setAttribute('width',String(step))
      this.gridPattern.setAttribute('height',String(step))
      this.gridLines.setAttribute('d',`M 0 0 H ${step} M 0 0 V ${step}`)
    }
    this.updateGridVisibility()
    this.legend.setGrid(this.gridVisible, this.gridMetres)
    this.updateGrid()
  }
  apply() {
    const w = this.extent[2]/this.zoom, h = this.extent[3]/this.zoom
    this.svg.setAttribute('viewBox',[this.center[0]-w/2,this.center[1]-h/2,w,h].join(' '))
    this.updateGrid()
    this.legend.update()
  }
  ensureGrid(page) {
    if (this.gridRect?.ownerSVGElement === this.svg) return
    const ns = 'http://www.w3.org/2000/svg'
    const defs = this.svg.ownerDocument.createElementNS(ns,'defs')
    const pattern = this.svg.ownerDocument.createElementNS(ns,'pattern')
    pattern.setAttribute('id',this.gridId)
    pattern.setAttribute('patternUnits','userSpaceOnUse')
    const step = this.gridMetres * 1000
    pattern.setAttribute('width',String(step))
    pattern.setAttribute('height',String(step))
    const lines = this.svg.ownerDocument.createElementNS(ns,'path')
    lines.setAttribute('d',`M 0 0 H ${step} M 0 0 V ${step}`)
    lines.setAttribute('fill','none')
    lines.setAttribute('stroke','currentColor')
    lines.setAttribute('stroke-opacity','0.16')
    pattern.append(lines)
    defs.append(pattern)
    const rect = this.svg.ownerDocument.createElementNS(ns,'rect')
    rect.setAttribute('data-plan-grid','')
    rect.setAttribute('aria-hidden','true')
    rect.setAttribute('pointer-events','none')
    rect.setAttribute('fill',`url(#${this.gridId})`)
    if (page) page.after(defs,rect)
    else this.svg.prepend(defs,rect)
    this.gridLines = lines
    this.gridPattern = pattern
    this.gridRect = rect
    this.updateGridVisibility()
  }
  updateGridVisibility() {
    if (this.gridRect) this.gridRect.setAttribute('display', this.gridVisible ? 'inline' : 'none')
  }
  connect() {
    if (this.resizeObserver || typeof ResizeObserver !== 'function') return
    this.resizeObserver = new ResizeObserver(() => {
      this.updateGrid()
      this.legend.update()
    })
    this.resizeObserver.observe(this.board)
  }
  disconnect() {
    this.endDrag()
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
  }
  updateGrid() {
    if (!this.gridRect?.isConnected || !this.svg) return
    const matrix = this.svg.getScreenCTM()
    const rect = this.svg.getBoundingClientRect()
    if (!matrix || !rect.width || !rect.height) return
    try {
      const pixelsPerUnit = Math.hypot(matrix.a,matrix.b)
      if (pixelsPerUnit > 0) this.gridLines.setAttribute('stroke-width',String(0.8/pixelsPerUnit))
      const inverse = matrix.inverse()
      const corners = [
        new DOMPoint(rect.left,rect.top),new DOMPoint(rect.right,rect.top),
        new DOMPoint(rect.left,rect.bottom),new DOMPoint(rect.right,rect.bottom),
      ].map(point => point.matrixTransform(inverse))
      const x = Math.min(...corners.map(point => point.x))
      const y = Math.min(...corners.map(point => point.y))
      const right = Math.max(...corners.map(point => point.x))
      const bottom = Math.max(...corners.map(point => point.y))
      this.gridRect.setAttribute('x',String(x))
      this.gridRect.setAttribute('y',String(y))
      this.gridRect.setAttribute('width',String(right-x))
      this.gridRect.setAttribute('height',String(bottom-y))
    } catch { /* The SVG may be between documents while its page is changing. */ }
  }
}
