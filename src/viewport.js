// Ignore tap and mouse jitter before taking a gesture away from a click action.
export const dragThreshold = 4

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
      <button type="button" aria-label="Pan drawing" aria-pressed="false" title="Pan drawing">Pan</button>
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
      this.moved = true
      this.center = this.center.map((v,i) => v + step[i] * this.extent[i+2] / (8*this.zoom))
      this.apply()
    })
    fit.addEventListener('click', () => this.fit())
    away.addEventListener('click', () => this.scale(1/1.5))
    near.addEventListener('click', () => this.scale(1.5))
    board.addEventListener('pointerdown', e => {
      if (this.panning || !board.hasAttribute('data-canvas-tool')) {
        if (this.startDrag(e)) e.stopPropagation()
      }
    },true)
    board.addEventListener('pointermove', e => this.moveDrag(e))
    board.addEventListener('pointerup', e => {
      if (this.drag?.id !== e.pointerId) return
      this.moveDrag(e)
      const tap = !this.drag.moving && this.drag.onTap
      this.endDrag()
      if (tap) tap()
    })
    for (const event of ['lostpointercapture','pointercancel']) {
      board.addEventListener(event,e => { if (this.drag?.id === e.pointerId) this.endDrag() })
    }
    board.addEventListener('keydown',e => {
      if ((this.panning || this.drag) && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.pan(false) }
    })
  }
  startDrag(e, onTap) {
    if (this.drag || !e.isPrimary || e.button !== 0 || !this.svg?.contains(e.target)) return false
    const matrix = this.svg.getScreenCTM()
    if (!matrix) return false
    e.preventDefault()
    this.board.setPointerCapture(e.pointerId)
    this.drag = {id:e.pointerId,x:e.clientX,y:e.clientY,center:[...this.center],matrix:matrix.inverse(),onTap}
    const focusTarget = this.panning ? this.panButton : this.board
    focusTarget.focus({preventScroll:true})
    return true
  }
  moveDrag(e) {
    const d = this.drag
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX-d.x, dy = e.clientY-d.y
    if (!d.moving && Math.hypot(dx,dy) < dragThreshold) return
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
    this.board.removeAttribute('data-pan-dragging')
    if (id !== undefined && this.board.hasPointerCapture(id)) this.board.releasePointerCapture(id)
  }
  pan(on) {
    this.endDrag()
    this.panning = on
    this.panButton.setAttribute('aria-pressed',String(on))
    if (on) this.panButton.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown')
    else this.panButton.removeAttribute('aria-keyshortcuts')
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
    this.zoom = 1
    this.moved = false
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
