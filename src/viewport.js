// Temporary camera state, in the same millimetres as the annotated SVG.
export class Viewport {
  constructor(board, onChange, onLevel) {
    this.board = board
    this.onChange = onChange
    this.zoom = 1
    this.bar = board.ownerDocument.createElement('div')
    this.bar.className = 'floor-views'
    this.bar.setAttribute('role','group')
    this.bar.setAttribute('aria-label','Drawing view')
    this.bar.innerHTML = `<select aria-label="Storey" hidden></select>
      <button type="button" aria-label="Pan drawing" aria-pressed="false" title="Pan drawing. Drag or use arrow keys.">Pan</button>
      <button type="button" aria-label="Zoom out" title="Zoom out">−</button>
      <button type="button" aria-label="Fit drawing" title="Fit drawing">Fit</button>
      <button type="button" aria-label="Zoom in" title="Zoom in">+</button>`
    board.append(this.bar)
    this.level = this.bar.querySelector('select')
    this.level.addEventListener('change', () => onLevel(this.level.selectedIndex))
    const [pan,away,fit,near] = this.bar.querySelectorAll('button')
    this.panButton = pan
    pan.addEventListener('click', () => this.pan(!this.panning))
    pan.addEventListener('keydown', e => {
      if (!this.panning || !this.svg) return
      const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
      if (!step) return
      e.preventDefault(); e.stopPropagation()
      this.center = this.center.map((v,i) => v + step[i] * this.extent[i+2] / (8*this.zoom))
      this.apply()
    })
    fit.addEventListener('click', () => this.fit())
    away.addEventListener('click', () => this.scale(1/1.5))
    near.addEventListener('click', () => this.scale(1.5))
    board.addEventListener('pointerdown', e => {
      if (!this.panning || !this.svg?.contains(e.target) || !e.isPrimary || e.button !== 0) return
      const matrix = this.svg.getScreenCTM()
      if (!matrix) return
      e.preventDefault(); e.stopImmediatePropagation()
      board.setPointerCapture(e.pointerId)
      this.drag = {id:e.pointerId,x:e.clientX,y:e.clientY,center:[...this.center],matrix:matrix.inverse()}
      pan.focus({preventScroll:true})
    },true)
    board.addEventListener('pointermove', e => {
      const d = this.drag
      if (!d || e.pointerId !== d.id) return
      const a = new DOMPoint(d.x,d.y).matrixTransform(d.matrix)
      const b = new DOMPoint(e.clientX,e.clientY).matrixTransform(d.matrix)
      this.center = [d.center[0] + a.x-b.x,d.center[1] + a.y-b.y]
      this.apply()
    })
    for (const event of ['pointerup','lostpointercapture','pointercancel']) {
      board.addEventListener(event,e => { if (this.drag?.id === e.pointerId) this.endDrag() })
    }
    board.addEventListener('keydown',e => {
      if (this.panning && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.pan(false) }
    })
  }
  endDrag() {
    const id = this.drag?.id
    this.drag = null
    if (id !== undefined && this.board.hasPointerCapture(id)) this.board.releasePointerCapture(id)
  }
  pan(on) {
    this.endDrag()
    this.panning = on
    this.panButton.setAttribute('aria-pressed',String(on))
    this.board.toggleAttribute('data-panning',on)
    this.onChange()
  }
  mount(svg, isEmpty, reset) {
    this.endDrag()
    this.svg = svg
    this.bar.hidden = !svg
    if (!svg) return
    this.extent = isEmpty ? [-1000,-1000,10000,7000] : svg.getAttribute('viewBox').split(/[\s,]+/).map(Number)
    const page = svg.querySelector(':scope > rect')
    this.board.style.backgroundColor = page?.getAttribute('fill') || ''
    if (reset) this.zoom = 1
    if (reset || !this.center || (this.zoom === 1 && !this.panning)) this.recenter()
    this.apply()
  }
  recenter() {
    const [x,y,w,h] = this.extent
    this.center = [x+w/2,y+h/2]
  }
  fit() {
    if (!this.svg) return
    this.zoom = 1
    this.recenter()
    this.pan(false)
    this.apply()
  }
  scale(factor) {
    if (!this.svg) return
    this.endDrag()
    this.zoom = Math.max(0.125,Math.min(8,this.zoom*factor))
    this.apply()
    this.onChange()
  }
  apply() {
    const w = this.extent[2]/this.zoom, h = this.extent[3]/this.zoom
    this.svg.setAttribute('viewBox',[this.center[0]-w/2,this.center[1]-h/2,w,h].join(' '))
  }
}
