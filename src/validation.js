import { lint } from '@chanmeng666/archlang'
import { PlanLanguage } from './localization.js'

let nextStatusId = 0

function lineAndColumn(source, offset) {
  if (!Number.isFinite(offset)) return null
  const before = source.slice(0, Math.max(0, offset))
  const lines = before.split('\n')
  return {line: lines.length, column: lines.at(-1).length + 1}
}

function astNodeAt(compiled, offset) {
  if (!Number.isFinite(offset)) return null
  return compiled?.ast?.body
    ?.filter(node => Number.isFinite(node.span?.start) && node.span.start <= offset && node.span.end >= offset)
    .sort((a, b) => (a.span.end - a.span.start) - (b.span.end - b.span.start))[0] ?? null
}

function valueOfNumber(node) {
  return Number.isFinite(node?.value) ? node.value : null
}

function roomDescription(node, language) {
  const {t,number} = language
  if (node?.kind !== 'room') return node?.id ? `${t('element')} ${node.id}` : ''
  const name = node.label?.parts?.join('') || node.id || t('room')
  const x = valueOfNumber(node.at?.x)
  const y = valueOfNumber(node.at?.y)
  const position = x === null || y === null
    ? ''
    : ` · (${number.format(x / 1000)}, ${number.format(y / 1000)}) m`
  return t('roomContext',{name}) + position
}

function normalizeDiagnostic(source, compiled, value, fallbackSeverity, language) {
  if (!value) return null
  const severity = value.severity ?? fallbackSeverity
  if (!['error', 'warning'].includes(severity)) return null
  const message = typeof value === 'string' ? value : String(value.message ?? '')
  if (!message) return null
  const start = Number.isFinite(value.span?.start) ? value.span.start : null
  const position = start === null ? null : lineAndColumn(source, start)
  const line = Number.isFinite(value.line) ? value.line : position?.line
  const column = Number.isFinite(value.col) ? value.col : position?.column
  const node = astNodeAt(compiled, start)
  return {
    severity,
    code: typeof value.code === 'string' ? value.code : '',
    message,
    line,
    column,
    context: roomDescription(node,language),
  }
}

export function collectPlanDiagnostics(source = '', compiled = null, blockProblem = '', language = new PlanLanguage()) {
  const diagnostics = []
  const seen = new Set()
  const tileOwners = new Map(Array.from(source.matchAll(/^\s*room id=(\w+).* # ww-floor (\w+)$/gm),
    ([,tile,room]) => [tile,room]))
  const add = (value, severity) => {
    const diagnostic = normalizeDiagnostic(source, compiled, value, severity, language)
    if (!diagnostic) return
    const key = [diagnostic.severity, diagnostic.message, diagnostic.line ?? '', diagnostic.column ?? ''].join('\u0000')
    if (seen.has(key)) return
    seen.add(key)
    diagnostics.push(diagnostic)
  }

  if (blockProblem) add({severity: 'error', message: blockProblem})
  for (const diagnostic of compiled?.diagnostics ?? []) add(diagnostic)
  for (const diagnostic of compiled?.errors ?? []) add(diagnostic, 'error')
  for (const diagnostic of compiled?.warnings ?? []) add(diagnostic, 'warning')
  if (source) {
    try {
      const lintIssues = lint(source) ?? []
      const disconnected = new Set(lintIssues.filter(issue => issue.code === 'W_ROOM_DISCONNECTED')
        .map(issue => astNodeAt(compiled,issue.span?.start)?.id))
      for (const issue of lintIssues) {
        const roomId = astNodeAt(compiled,issue.span?.start)?.id
        const owner = tileOwners.get(roomId)
        if (issue.code === 'W_ROOM_DISCONNECTED' && owner && (
          owner !== roomId || [...tileOwners].some(([tile,room]) => room === owner && !disconnected.has(tile))
        )) continue
        if (issue.code === 'W_BOUNDARY_NO_WALL' && owner) {
          // ArchLang sees tile seams inside a room with a hole. They need no wall.
          const rooms = issue.hints?.map(hint => hint.match(/^The rooms are "([^"]+)" and "([^"]+)"/)).find(Boolean)
          if (rooms && tileOwners.get(rooms[1]) === owner && tileOwners.get(rooms[2]) === owner) continue
        }
        add(issue)
      }
    } catch {
      // Compilation errors already explain an invalid source; lint may not parse it.
    }
  }
  // An empty sheet is a valid starting point in the visual editor.
  return diagnostics.filter(issue => issue.code !== 'W_EMPTY_PLAN').sort((a, b) => {
    const severity = (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1)
    return severity || (a.line ?? Infinity) - (b.line ?? Infinity) || (a.column ?? Infinity) - (b.column ?? Infinity)
  })
}

const diagnosticKeys = {W_ROOM_DISCONNECTED:'roomDisconnected', W_BOUNDARY_NO_WALL:'missingWall'}

export class PlanStatus {
  constructor(workspace, language) {
    const document = workspace.ownerDocument
    const id = `plan-status-popover-${++nextStatusId}`
    this.workspace = workspace
    this.language = language
    this.root = document.createElement('div')
    this.root.className = 'plan-status'
    this.root.innerHTML = `
      <button class="plan-status-trigger" type="button" popovertarget="${id}" aria-controls="${id}">
        <span class="plan-status-symbol" aria-hidden="true"></span>
        <span class="plan-status-count" aria-hidden="true"></span>
      </button>
      <section class="plan-status-popover" id="${id}" popover="auto" aria-labelledby="${id}-heading">
        <h3 class="plan-status-heading" id="${id}-heading" data-i18n="diagnostics"></h3>
        <ul class="plan-status-list" data-i18n-label="diagnostics"></ul>
      </section>`
    workspace.append(this.root)
    this.button = this.root.querySelector('.plan-status-trigger')
    this.popover = this.root.querySelector('.plan-status-popover')
    this.list = this.root.querySelector('.plan-status-list')
    this.handleToggle = event => {
      if (event.newState === 'open') this.startPositionTracking()
      else this.stopPositionTracking()
    }
    this.popover.addEventListener('toggle', this.handleToggle)
  }

  update(source, compiled, blockProblem = '') {
    const {t, locale, number} = this.language
    const localizedBlockProblem = blockProblem && t(blockProblem)
    const diagnostics = collectPlanDiagnostics(source, compiled, localizedBlockProblem, this.language)
    const errors = diagnostics.filter(entry => entry.severity === 'error').length
    const warnings = diagnostics.length - errors
    const state = diagnostics.length ? 'warning' : 'valid'
    const accessibleName = t('status',{errors,warnings})
    this.button.dataset.state = state
    this.button.setAttribute('aria-label', accessibleName)
    this.button.querySelector('.plan-status-symbol').textContent = state === 'valid' ? '✓' : '⚠'
    this.button.querySelector('.plan-status-count').textContent = diagnostics.length ? number.format(diagnostics.length) : ''

    this.list.replaceChildren()
    if (!diagnostics.length) {
      const item = this.workspace.ownerDocument.createElement('li')
      item.className = 'plan-status-empty'
      item.textContent = t('noIssues')
      this.list.append(item)
      return
    }
    for (const diagnostic of diagnostics) {
      const item = this.workspace.ownerDocument.createElement('li')
      item.className = `plan-status-item plan-status-item-${diagnostic.severity}`
      const severity = this.workspace.ownerDocument.createElement('span')
      severity.className = 'plan-status-severity'
      severity.textContent = t(diagnostic.severity)
      const message = this.workspace.ownerDocument.createElement('span')
      message.className = 'plan-status-message'
      const localized = !locale.startsWith('en-') && diagnostic.message !== localizedBlockProblem
      message.textContent = localized
        ? t(diagnosticKeys[diagnostic.code] ?? (diagnostic.severity === 'error' ? 'rendererError' : 'rendererWarning'))
        : diagnostic.message
      item.append(severity, message)
      if (diagnostic.context || diagnostic.line) {
        const detail = this.workspace.ownerDocument.createElement('small')
        detail.className = 'plan-status-detail'
        const {line,column} = diagnostic
        detail.textContent = [diagnostic.context, line ? t(column ? 'lineColumn' : 'line',{line,column}) : ''].filter(Boolean).join(' · ')
        item.append(detail)
      }
      if (localized) {
        const details = this.workspace.ownerDocument.createElement('details')
        details.lang = 'en'
        const summary = this.workspace.ownerDocument.createElement('summary')
        summary.textContent = 'ArchLang'
        details.append(summary,diagnostic.message)
        item.append(details)
      }
      this.list.append(item)
    }
  }

  startPositionTracking() {
    const view = this.workspace.ownerDocument.defaultView
    this.positionPopover()
    view?.addEventListener('resize', this.handleViewportChange, {passive: true})
    view?.addEventListener('scroll', this.handleViewportChange, true)
    this.resizeObserver ??= new ResizeObserver(() => this.positionPopover())
    this.resizeObserver.observe(this.workspace)
    this.resizeObserver.observe(this.popover)
  }

  handleViewportChange = () => this.positionPopover()

  positionPopover() {
    const view = this.workspace.ownerDocument.defaultView
    if (!view || !this.popover.matches(':popover-open')) return
    const workspace = this.workspace.getBoundingClientRect()
    const trigger = this.button.getBoundingClientRect()
    const viewportWidth = view.innerWidth
    const viewportHeight = view.innerHeight
    const left = Math.max(8, Math.min(viewportWidth - 8, workspace.left + 8))
    const right = Math.max(left, Math.min(viewportWidth - 8, workspace.right - 8))
    const width = Math.min(360, right - left)
    const bottomY = Math.max(8, Math.min(viewportHeight - 8, trigger.top - 8))
    const topLimit = Math.max(8, Math.min(bottomY, workspace.top + 8))
    const maxHeight = Math.min(260, Math.max(0, bottomY - topLimit), Math.max(0, viewportHeight - 16))
    const usesAnchorPositioning = view.CSS?.supports('position-area: block-start') &&
      view.CSS?.supports('position-try-fallbacks: flip-block')
    const variables = {
      '--plan-status-width': `${width}px`,
      '--plan-status-height': `${maxHeight}px`,
    }
    if (!usesAnchorPositioning) {
      const bottom = Math.max(8, viewportHeight - bottomY)
      variables['--plan-status-left'] = `${left}px`
      variables['--plan-status-bottom'] = `${bottom}px`
    }
    for (const [name, value] of Object.entries(variables)) {
      if (this.popover.style.getPropertyValue(name) !== value) this.popover.style.setProperty(name, value)
    }
  }

  stopPositionTracking() {
    const view = this.workspace.ownerDocument.defaultView
    view?.removeEventListener('resize', this.handleViewportChange)
    view?.removeEventListener('scroll', this.handleViewportChange, true)
    this.resizeObserver?.disconnect()
  }

  disconnect() {
    this.stopPositionTracking()
    if (this.popover.matches(':popover-open')) this.popover.hidePopover()
  }
}
