import {Fullscreen} from './fullscreen.js'
import {PlanError} from './localization.js'

// Only these controls and the empty stage ship with the initial drawing.
export class ViewMode {
  constructor(shell, onChange, language) {
    const doc = shell.ownerDocument
    this.mode = '2d'
    this.onChange = onChange
    this.language = language
    this.generation = 0
    this.switcher = doc.createElement('div')
    this.switcher.className = 'floor-mode-switch'
    this.switcher.setAttribute('role','group')
    this.switcher.dataset.i18nLabel = 'viewMode'
    for (const mode of ['2d','3d']) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.textContent = mode.toUpperCase()
      button.setAttribute('aria-pressed',String(mode === this.mode))
      button.addEventListener('click', () => this.setMode(mode))
      this.switcher.append(button)
    }
    this.board = shell.querySelector('.floor-board')
    const actions = doc.createElement('div')
    actions.className = 'floor-view-actions'
    this.fullscreen = new Fullscreen(shell,language)
    actions.append(this.switcher,this.fullscreen.button)
    shell.querySelector('.floor-header').append(actions)
    this.stage = doc.createElement('div')
    this.stage.className = 'floor-3d'
    this.stage.hidden = true
    this.canvas = doc.createElement('canvas')
    this.canvas.tabIndex = 0
    this.canvas.dataset.i18nLabel = 'floorPlan3D'
    this.message = doc.createElement('span')
    this.message.setAttribute('role','status')
    this.stage.append(this.canvas,this.message)
    shell.querySelector('.floor-workspace').append(this.stage)
  }

  setEnabled(enabled) {
    this.switcher.hidden = !enabled
    if (!enabled) this.setMode('2d')
  }

  setMode(mode) {
    if (mode === this.mode || (mode === '3d' && this.switcher.hidden)) return
    this.mode = mode
    for (const button of this.switcher.children) button.setAttribute('aria-pressed',String(button.textContent === mode.toUpperCase()))
    this.stage.hidden = mode !== '3d'
    this.board.hidden = mode === '3d'
    this.disconnect()
    this.onChange()
  }

  async update(source, compiled) {
    if (this.mode !== '3d' || !this.stage.isConnected || this.source === source) return
    const camera = this.handle?.camera()
    this.disconnect()
    this.source = source
    const generation = this.generation
    this.notify('loading3D')
    this.canvas.hidden = true
    try {
      if (!compiled?.svg || compiled.errors.length) throw new PlanError('failed3D')
      const {mountPlan} = await import('./view3d.js')
      if (this.generation !== generation || !this.stage.isConnected) return
      this.canvas.hidden = false
      this.handle = mountPlan(this.canvas, source, compiled.svg, camera)
      this.stage.dataset.ready = ''
      this.notify('')
    } catch (error) {
      if (this.generation !== generation) return
      this.canvas.hidden = true
      this.notify(error instanceof PlanError ? error.key : 'unavailable3D')
    }
  }

  notify(key) {
    this.messageKey = key
    this.message.textContent = key ? this.language.t(key) : ''
  }

  refreshLanguage() {
    this.fullscreen.sync()
    this.notify(this.messageKey)
  }

  disconnect() {
    this.generation++
    this.handle?.dispose()
    this.handle = null
    this.source = undefined
    delete this.stage.dataset.ready
  }
}
