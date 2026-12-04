import { compile } from '@chanmeng666/archlang'
import { widgetLanguage } from '@webwriter/widget'
import { localizedLabel, PlanError, PlanLanguage } from './localization.js'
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
  const problem = blocks.length > 1 ? 'multiplePlans'
    : block?.hasAttribute('src') ? 'externalPlan'
    : block && [...block.childNodes].some(node => node.nodeType !== Node.TEXT_NODE)
      ? 'unknownContent' : ''
  return {block, source: block?.textContent ?? starter, problem}
}

/**
 * Draw, furnish, and print a measured floor plan. One direct inert script of type
 * `text/x-archlang` holds the authored drawing.
 *
 * @attr {string} contenteditable - WebWriter's editing mode signal.
 * @attr {boolean} no-add-room - Disable adding rooms. Existing rooms remain editable.
 * @attr {boolean} no-add-furniture - Disable adding furniture. Existing items remain editable.
 * @attr {boolean} no-3d - Disable the 3D view.
 * @attr {boolean} no-issues - Hide plan diagnostics.
 * @attr {boolean} no-grid - Hide the drawing grid and its size key.
 * @attr {number} grid-scale - Side length of a grid square in metres. Defaults to 1.
 */
export class WebwriterFloorPlan extends HTMLElement {
  static optionGroups = {editing: {label:localizedLabel('editing')}, view: {label:localizedLabel('view')}}
  static options = {
    allowAddRoom: {type:Boolean, inverted:true, attribute:'no-add-room', group:'editing', label:localizedLabel('allowRoom')},
    allowAddFurniture: {type:Boolean, inverted:true, attribute:'no-add-furniture', group:'editing', label:localizedLabel('allowFurniture')},
    allow3D: {type:Boolean, inverted:true, attribute:'no-3d', group:'view', label:localizedLabel('allow3D')},
    showIssues: {type:Boolean, inverted:true, attribute:'no-issues', group:'view', label:localizedLabel('showIssues')},
    showGrid: {type:Boolean, inverted:true, attribute:'no-grid', group:'view', label:localizedLabel('showGrid')},
    gridScale: {type:Number, control:'input', attribute:'grid-scale', group:'view', label:localizedLabel('gridSize'), unit:'m', min:0.001, step:0.001}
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
    this.language = new PlanLanguage()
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
    }, this.language)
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
    }, this.language)
    this.views = new ViewMode(this.controls.shell, () => {
      this.tool = 'select'
      this.kind = undefined
      this.canvas?.cancel()
      this.viewport.endDrag()
      this.controls.closeInspector()
      this.controls.notify('')
      this.updateControls()
    }, this.language)
    this.status = new PlanStatus(this.views.stage.parentElement,this.language)
    this.printPlan = new PrintPlan(this)
    this.controls.refreshLanguage()
  }

  /** WebWriter maintains the widget’s element and capture selection states here. */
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
    }, this.language)
    this.observer = new MutationObserver(() => this.refresh())
    this.observer.observe(this, {childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['contenteditable','type','src','lang']})
    // WebWriter may switch modes on the editing host while leaving the widget's attributes untouched.
    for (let ancestor = this.parentElement ?? this.getRootNode().host; ancestor;
      ancestor = ancestor.parentElement ?? ancestor.getRootNode().host) {
      this.observer.observe(ancestor, {attributes:true, attributeFilter:['contenteditable','lang']})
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
    const languageChanged = this.language.use(widgetLanguage(this))
    if (languageChanged) {
      this.controls.refreshLanguage()
      this.viewport.legend.refreshLanguage()
      this.views.refreshLanguage()
    }
    const next = snapshot(this)
    const editable = this.isContentEditable
    if (!force && next.source === this.source && next.block === this.block && next.problem === this.blockProblem && editable === this.editable) {
      if (languageChanged) {
        this.updateLevels()
        if (this.showIssues) this.status.update(this.source,this.compiled,this.blockProblem)
        this.updateControls()
        this.printPlan.update()
      }
      return
    }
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
        if (!this.plan && editable) this.problem = 'readOnly'
      } catch {
        this.plan = null
        this.compiled = null
        this.problem = 'drawFailed'
      }
    }
    if (!editable || !this.plan) this.tool = 'select'
    if (this.showIssues) this.status.update(this.source, this.compiled, this.blockProblem)
    if (!editable || !this.plan || !objects(this.plan).some(el => el.id === this.selection)) this.selection = null
    this.updateLevels()
    this.showPage(false, keepView)
    this.updateControls()
  }

  updateLevels() {
    const pages = this.compiled?.pages ?? []
    this.viewport.level.replaceChildren(...pages.map(page =>
      new Option(page.name || this.language.t('level',{number:page.level}))))
    this.viewport.level.selectedIndex = pages.length ? this.levelIndex : -1
    this.viewport.level.hidden = pages.length < 2
  }

  showPage(reset = false, keepView = false) {
    const source = this.compiled?.pages?.[this.levelIndex]?.svg || this.compiled?.svg
    const svg = source && sanitizeSvg(source, {doc:this.ownerDocument, parser:new DOMParser()})
    if (svg) {
      correctRoomAreas(svg,this.plan,this.language.number.format)
      // An SVG title also creates a browser hover tooltip. Label the drawing
      // through ARIA while retaining the renderer's title for view-only plans.
      const title = svg.querySelector(':scope > title')
      this.renderedTitle = title?.textContent ?? ''
      title?.remove()
      svg.removeAttribute('aria-labelledby')
      const description = svg.querySelector(':scope > desc')
      if (description?.id) svg.setAttribute('aria-describedby',description.id)
    } else this.renderedTitle = ''
    this.svg = svg || null
    this.controls.drawing.replaceChildren(...(svg ? [svg] : []))
    const empty = this.plan && !this.plan.rooms.length && !this.plan.items.length
    this.viewport.mount(this.svg, empty, reset, keepView)
    this.printPlan.update()
  }

  updateControls() {
    const state = {svg:this.svg, plan:this.plan, editable:Boolean(this.views.mode === '2d' && this.editable && this.plan && !this.blockProblem),
      tool:this.tool, kind:this.kind, selection:this.selection, viewOnly:!this.plan, renderedTitle:this.renderedTitle, problem:this.problem,
      allowAddRoom:this.allowAddRoom, allowAddFurniture:this.allowAddFurniture}
    this.controls.container.toggleAttribute('data-empty',Boolean(this.plan && !this.plan.rooms.length && !this.plan.items.length))
    this.controls.update(state)
    if (this.svg) {
      const title = this.plan ? this.plan.title : this.renderedTitle
      this.svg.setAttribute('aria-label',title || this.language.t('floorPlaceholder'))
      const description = this.svg.querySelector(':scope > desc')
      if (this.plan && description) description.textContent = this.controls.summary.textContent
    }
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
      this.controls.notify('changed')
      return false
    }
    try {
      const localized = command.action === 'room' && command.label === undefined
        ? {...command,label:this.language.t('numberedRoom',{number:this.plan.rooms.length + 1})}
        : command
      const updated = applyEdit(this.plan, localized)
      const source = encodePlan(updated)
      if (source === this.source) return true
      if (/<(?:\/script|script|!--)/i.test(source)) throw new PlanError('invalidLabel')
      const result = compile(source, options)
      if (result.errors.length || !result.svg) throw new PlanError('measurements')
      const block = live.block || this.ownerDocument.createElement('script')
      if (!live.block) block.type = type
      this.dispatchEvent(new Event('ww-transactionstart',{bubbles:true,composed:true}))
      try {
        const current = snapshot(this)
        if (current.block !== live.block || current.source !== live.source || current.problem) {
          throw new PlanError('saveConflict')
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
        this.controls.notify('openingsRemoved',{count:removedOpenings})
      }
      if (command.action === 'opening') {
        const anchor = [...this.svg.querySelectorAll('[data-arch-id]')].find(el => el.dataset.archId === this.selection)
        this.inspect(this.selection, anchor)
      }
      return true
    } catch (error) {
      this.controls.notify(error instanceof PlanError ? error.key : 'editFailed')
      return false
    }
  }
}

if (!customElements.get('webwriter-floor-plan')) customElements.define('webwriter-floor-plan', WebwriterFloorPlan)
