import { compile } from '@chanmeng666/archlang'
import { applyEdit, correctRoomAreas, decodePlan, defaultPlan, encodePlan } from './model.js'
import { PlanCanvas, canvasStyles } from './canvas.js'
import { Controls } from './controls.js'
import { Viewport } from './viewport.js'
import { ViewMode } from './view-mode.js'
import { PrintPlan } from './print.js'
import { PlanStatus } from './validation.js'
import validationStyles from './validation.css'
import { sanitizeSvg } from './svg-sanitize.ts'
import styles from './styles.css'

const type = 'text/x-archlang'
const starter = encodePlan(defaultPlan())
const objects = plan => [...plan.rooms, ...plan.items, ...plan.openings]
const options = {annotate: true, accessible: true}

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
  static optionGroups = {editing: {label:{_:'Editing'}}, view: {label:{_:'View'}}}
  static options = {
    allowAddRoom: {type:Boolean, inverted:true, attribute:'no-add-room', group:'editing', label:{_:'Allow adding rooms'}},
    allowAddFurniture: {type:Boolean, inverted:true, attribute:'no-add-furniture', group:'editing', label:{_:'Allow adding furniture'}},
    allow3D: {type:Boolean, inverted:true, attribute:'no-3d', group:'view', label:{_:'Allow 3D view'}},
    showIssues: {type:Boolean, inverted:true, attribute:'no-issues', group:'view', label:{_:'Show issues'}},
    showGrid: {type:Boolean, inverted:true, attribute:'no-grid', group:'view', label:{_:'Show grid'}},
    gridScale: {type:Number, control:'input', attribute:'grid-scale', group:'view', label:{_:'Grid square size'}, unit:'m', min:0.001, step:0.001}
  }
  static observedAttributes = Object.values(this.options).map(option => option.attribute)

  get allowAddRoom() { return !this.hasAttribute('no-add-room') }
  get allowAddFurniture() { return !this.hasAttribute('no-add-furniture') }
  get allow3D() { return !this.hasAttribute('no-3d') }
  get showIssues() { return !this.hasAttribute('no-issues') }
  get showGrid() { return !this.hasAttribute('no-grid') }
  get gridScale() {
    const metres = Number(this.getAttribute('grid-scale'))
    return metres >= 0.001 && metres <= Number.MAX_SAFE_INTEGER / 1000 ? metres : 1
  }

  constructor() {
    super()
    this.internals = this.attachInternals()
    const root = this.attachShadow({mode: 'open'})
    const style = document.createElement('style')
    style.textContent = styles + canvasStyles + validationStyles
    root.append(style)
    this.selection = null
    this.tool = 'select'
    this.controls = new Controls(root, {
      tool: (name, kind) => {
        if (!this.isContentEditable || !this.plan || !this.canAdd(name)) return
        this.controls.closeInspector()
        this.viewport.endDrag()
        this.tool = name
        this.kind = kind
        this.controls.notify('')
        this.updateControls()
      },
      select: id => {
        if (!this.isContentEditable || !this.plan) return
        this.selection = objects(this.plan).some(el => el.id === id) ? id : null
        this.updateControls()
      },
      commit: command => this.commit(command)
    })
    this.viewport = new Viewport(this.controls.container, pointer => {
      this.canvas?.cancel()
      this.updateControls()
      if (pointer && this.tool === 'item') {
        const point = this.canvas?.worldPoint(pointer)
        if (point) this.canvas.previewAt(point, {action:'item'})
      }
    }, index => {
      this.levelIndex = index
      this.showPage(true)
      this.updateControls()
    })
    this.views = new ViewMode(this.controls.shell, () => {
      this.tool = 'select'
      this.kind = undefined
      this.canvas?.cancel()
      this.viewport.endDrag()
      this.controls.closeInspector()
      this.controls.notify('')
      this.updateControls()
    })
    this.status = new PlanStatus(this.views.stage.parentElement)
    this.printPlan = new PrintPlan(this)
  }

  get selectionStates() {
    return this.internals.states
  }

  focus(options) {
    const root = this.shadowRoot
    if (root?.activeElement?.isConnected) return
    const target = this.views?.mode === '3d' && !this.views.canvas.hidden ? this.views.canvas : this.controls?.container
    target?.focus(options)
  }

  connectedCallback() {
    this.printPlan.connect()
    this.views.fullscreen.sync()
    this.canvas = new PlanCanvas(this.controls.container, {
      viewport: this.viewport,
      inspect: (id, anchor) => this.inspect(id, anchor),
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
    this.syncSettings()
    this.refresh(true)
  }

  canAdd(action) {
    return action === 'room' ? this.allowAddRoom : action === 'item' ? this.allowAddFurniture : true
  }

  attributeChangedCallback(name, before, after) {
    if (before === after || !this.isConnected || !this.canvas) return
    this.syncSettings()
    if (name === 'no-issues' && this.showIssues) this.status.update(this.source, this.compiled, this.blockProblem)
    this.updateControls()
  }

  syncSettings() {
    if (!this.canAdd(this.tool)) {
      this.canvas?.cancel()
      this.viewport.endDrag()
      this.controls.closeInspector()
      this.tool = 'select'
      this.kind = undefined
    }
    this.viewport.setGrid(this.showGrid, this.gridScale)
    this.views.setEnabled(this.allow3D)
    this.status.root.hidden = !this.showIssues
    if (!this.showIssues) this.status.disconnect()
  }

  disconnectedCallback() {
    this.status.disconnect()
    this.printPlan.disconnect()
    this.views.fullscreen.closeFallback()
    this.views.disconnect()
    this.controls.closeInspector()
    this.viewport.disconnect()
    this.observer?.disconnect()
    this.canvas?.destroy()
    this.canvas = null
  }

  refresh(force = false, keepView = false) {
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
        this.compiled = compile(this.source, options)
        if (!this.compiled.svg) throw Error()
        if (!this.plan && editable) this.problem = 'This drawing uses features that can be viewed here but cannot be edited visually.'
      } catch {
        this.plan = null
        this.compiled = null
        this.problem = 'This plan could not be drawn. Its saved content is unchanged.'
      }
    }
    if (!editable || !this.plan) this.tool = 'select'
    if (this.showIssues) this.status.update(this.source, this.compiled, this.blockProblem)
    if (!editable || !this.plan || !objects(this.plan).some(el => el.id === this.selection)) this.selection = null
    const pages = this.compiled?.pages ?? []
    this.viewport.level.replaceChildren(...pages.map(page => new Option(page.name || `Level ${page.level}`)))
    this.viewport.level.hidden = pages.length < 2
    this.showPage(false, keepView)
    this.updateControls()
  }

  showPage(reset = false, keepView = false) {
    const source = this.compiled?.pages?.[this.levelIndex]?.svg || this.compiled?.svg
    const svg = source && sanitizeSvg(source, {doc:this.ownerDocument, parser:new DOMParser()})
    if (svg) correctRoomAreas(svg,this.plan)
    this.svg = svg || null
    this.controls.drawing.replaceChildren(...(svg ? [svg] : []))
    const empty = this.plan && !this.plan.rooms.length && !this.plan.items.length
    this.viewport.mount(this.svg, empty, reset, keepView)
    this.printPlan.update()
  }

  updateControls() {
    const state = {svg:this.svg, plan:this.plan, editable:Boolean(this.views.mode === '2d' && this.editable && this.plan && !this.blockProblem),
      tool:this.tool, kind:this.kind, selection:this.selection, viewOnly:!this.plan, problem:this.problem,
      allowAddRoom:this.allowAddRoom, allowAddFurniture:this.allowAddFurniture}
    this.controls.container.toggleAttribute('data-empty',Boolean(this.plan && !this.plan.rooms.length && !this.plan.items.length))
    this.controls.update(state)
    this.canvas?.update(state)
    this.views.update(this.source, this.compiled)
  }

  inspect(id, anchor) {
    if (!this.isContentEditable || !this.plan || !objects(this.plan).some(entry => entry.id === id)) return
    this.selection = id
    this.updateControls()
    this.controls.openInspector(id, anchor)
  }

  commit(command) {
    if (!this.isConnected || !this.isContentEditable || !this.editable || !this.plan || this.views.mode !== '2d' || !this.canAdd(command.action)) return false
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
      const result = compile(source, options)
      if (result.errors.length || !result.svg) throw Error('These measurements cannot be drawn. The plan was left unchanged.')
      const block = live.block || this.ownerDocument.createElement('script')
      if (!live.block) block.type = type
      this.dispatchEvent(new Event('ww-transactionstart',{bubbles:true,composed:true}))
      try {
        const current = snapshot(this)
        if (current.block !== live.block || current.source !== live.source || current.problem) {
          throw Error('The plan changed before this edit could be saved. Try again on the current drawing.')
        }
        block.textContent = source
        if (!live.block) this.append(block)
      } finally {
        this.dispatchEvent(new Event('ww-transactionend',{bubbles:true,composed:true}))
      }
      const previous = new Set(objects(this.plan).map(el => el.id))
      const removedOpenings = this.plan.openings.length - updated.openings.length
      this.selection = command.action === 'moveRoom' ? command.id : command.action === 'room' ? updated.rooms.at(-1).id
        : objects(updated).find(el => !previous.has(el.id))?.id ?? this.selection
      if (command.action === 'room' || command.action === 'item') {
        this.tool = 'select'
        this.kind = undefined
        this.controls.closeInspector()
      }
      this.refresh(false, true)
      if ((command.action === 'moveRoom' || command.action === 'room') && removedOpenings > 0) {
        this.controls.notify(removedOpenings === 1 ? 'One opening was removed where its wall changed.'
          : `${removedOpenings} openings were removed where their walls changed.`)
      }
      if (command.action === 'opening') {
        const anchor = [...this.svg.querySelectorAll('[data-arch-id]')].find(el => el.dataset.archId === this.selection)
        this.inspect(this.selection, anchor)
      }
      return true
    } catch (error) {
      this.controls.notify(error.message || 'This edit could not be applied.')
      return false
    }
  }
}

if (!customElements.get('webwriter-floor-plan')) customElements.define('webwriter-floor-plan', WebwriterFloorPlan)
