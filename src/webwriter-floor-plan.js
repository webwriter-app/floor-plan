import { compile } from '@chanmeng666/archlang'
import { applyEdit, decodePlan, defaultPlan, encodePlan, FLOORS } from './model.js'
import { PlanCanvas, canvasStyles } from './canvas.js'
import { Controls } from './controls.js'
import { Viewport } from './viewport.js'
import { sanitizeSvg } from './svg-sanitize.ts'
import styles from './styles.css'

const type = 'text/x-archlang'
const starter = encodePlan(defaultPlan())
const objects = plan => [...plan.rooms, ...plan.items, ...plan.openings]
const options = editable => ({annotate: editable, accessible: true})

// The block belongs to the authored document. Other inert blocks and editor-owned children coexist with it.
function snapshot(host) {
  const blocks = Array.from(host.children).filter(el => el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    el.localName === 'script' && el.type === type)
  const block = blocks[0] ?? null
  const problem = blocks.length > 1 ? 'This widget contains two or more floor plans. Their contents have been preserved.'
    : block?.hasAttribute('src') ? 'This drawing needs its plan to be stored inside the document.'
    : block && [...block.childNodes].some(node => node.nodeType !== Node.TEXT_NODE)
      ? 'This drawing contains unrecognized content. Its contents have been preserved.' : ''
  return {block, source: block?.textContent ?? starter, problem}
}

export class WebwriterFloorPlan extends HTMLElement {
  constructor() {
    super()
    const root = this.attachShadow({mode: 'open'})
    const style = document.createElement('style')
    style.textContent = styles + canvasStyles
    root.append(style)
    this.selection = null
    this.tool = 'select'
    this.controls = new Controls(root, {
      tool: (name, kind) => {
        if (!this.isContentEditable || !this.plan) return
        this.viewport.pan(false)
        this.tool = name
        this.kind = kind ?? (name === 'opening' ? 'opening' : undefined)
        this.controls.notify('')
        this.updateControls()
      },
      select: id => {
        if (!this.isContentEditable || !this.plan) return
        this.selection = objects(this.plan).some(el => el.id === id) ? id : null
        this.updateControls()
      },
      rename: id => { this.viewport.pan(false); this.canvas?.editLabel(id) },
      commit: command => this.commit(command)
    })
    this.viewport = new Viewport(this.controls.container, () => {
      this.canvas?.cancel()
      this.updateControls()
    }, index => {
      this.levelIndex = index
      this.showPage(true)
      this.updateControls()
    })
  }

  connectedCallback() {
    this.canvas = new PlanCanvas(this.controls.container, {
      commit: command => this.commit(command),
      select: id => { this.selection = id; this.updateControls() },
      notify: message => this.controls.notify(message)
    })
    this.observer = new MutationObserver(() => this.refresh())
    this.observer.observe(this, {childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['contenteditable','type','src']})
    // WebWriter may switch modes on the editing host while leaving the widget's attributes untouched.
    for (let ancestor = this.parentElement; ancestor; ancestor = ancestor.parentElement) {
      this.observer.observe(ancestor, {attributes:true, attributeFilter:['contenteditable']})
    }
    this.refresh(true)
  }

  disconnectedCallback() {
    this.viewport.endDrag()
    this.observer?.disconnect()
    this.canvas?.destroy()
    this.canvas = null
  }

  refresh(force = false) {
    if (!this.isConnected) return
    const next = snapshot(this)
    const editable = this.isContentEditable
    if (!force && next.source === this.source && next.block === this.block && next.problem === this.blockProblem && editable === this.editable) return
    this.canvas?.cancel()
    if (next.block !== this.block || next.source !== this.source) this.controls.notify('')
    this.source = next.source
    this.block = next.block
    this.blockProblem = next.problem
    this.problem = next.problem
    this.editable = editable
    this.plan = null
    this.compiled = null
    this.levelIndex = 0
    if (!this.problem) {
      try {
        this.plan = decodePlan(this.source)
        this.compiled = compile(this.source, options(Boolean(editable && this.plan)))
        if (!this.compiled.svg) throw Error()
        if (!this.plan && editable) this.problem = 'This drawing uses features that can be viewed here but cannot be edited visually.'
      } catch {
        this.plan = null
        this.compiled = null
        this.problem = 'This plan could not be drawn. Its saved content is unchanged.'
      }
    }
    if (!editable || !this.plan) this.tool = 'select'
    else if (!this.plan.rooms.length && !this.plan.items.length && this.tool === 'select') {
      this.tool = 'room'
      this.kind = FLOORS[0]
    }
    if (!editable || !this.plan || !objects(this.plan).some(el => el.id === this.selection)) this.selection = null
    const pages = this.compiled?.pages ?? []
    this.viewport.level.replaceChildren(...pages.map(page => new Option(page.name || `Level ${page.level}`)))
    this.viewport.level.hidden = pages.length < 2
    this.showPage()
    this.updateControls()
  }

  showPage(reset = false) {
    const source = this.compiled?.pages?.[this.levelIndex]?.svg || this.compiled?.svg
    const svg = source && sanitizeSvg(source, {doc:this.ownerDocument, parser:new DOMParser()})
    this.svg = svg || null
    this.controls.drawing.replaceChildren(...(svg ? [svg] : []))
    const empty = this.plan && !this.plan.rooms.length && !this.plan.items.length
    this.viewport.mount(this.svg, empty, reset)
  }

  updateControls() {
    const state = {svg:this.svg, plan:this.plan, editable:Boolean(this.editable && this.plan && !this.blockProblem),
      tool:this.tool, kind:this.kind, selection:this.selection, viewOnly:!this.plan, problem:this.problem}
    this.controls.container.toggleAttribute('data-empty',Boolean(this.plan && !this.plan.rooms.length && !this.plan.items.length))
    this.controls.update(state)
    this.canvas?.update({...state, editable: state.editable && !this.viewport.panning})
  }

  commit(command) {
    if (!this.isConnected || !this.isContentEditable || !this.editable || !this.plan) return false
    const live = snapshot(this)
    if (live.problem || live.block !== this.block || live.source !== this.source) {
      this.refresh(true)
      this.controls.notify('The plan changed during this edit. Try the edit again on the current drawing.')
      return false
    }
    try {
      const updated = applyEdit(this.plan, command)
      const source = encodePlan(updated)
      if (source === this.source) return true
      if (/<(?:\/script|script|!--)/i.test(source)) throw Error('This label cannot be saved in the document.')
      const result = compile(source, options(true))
      if (result.errors.length || !result.svg) throw Error('These measurements cannot be drawn. The plan was left unchanged.')
      const block = live.block || this.ownerDocument.createElement('script')
      if (!live.block) block.type = type
      block.textContent = source
      if (!live.block) this.append(block)
      const previous = new Set(objects(this.plan).map(el => el.id))
      this.selection = objects(updated).find(el => !previous.has(el.id))?.id ?? this.selection
      this.refresh()
      return true
    } catch (error) {
      this.controls.notify(error.message || 'This edit could not be applied.')
      return false
    }
  }
}

if (!customElements.get('webwriter-floor-plan')) customElements.define('webwriter-floor-plan', WebwriterFloorPlan)
