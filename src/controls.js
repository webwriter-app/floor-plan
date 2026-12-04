import { keepWidgetInputLocal } from './history.js'
import { FLOORS, DOORS, WINDOWS, ITEMS, openingOptions, roomEdges, roomArea } from './model.js'

const icons = {
  room: 'M4 4h16v16H4z M11 20h5',
  item: 'M5 10V6h14v4 M5 10H3v8h18v-8h-2v4H5z M5 18v2 M19 18v2',
  sofa: 'M6 10V7q0-2 2-2h8q2 0 2 2v3 M4 10h3v4h10v-4h3v8H4z M6 18v2m12-2v2',
  armchair: 'M7 11V7q0-3 5-3t5 3v4 M5 10h3v4h8v-4h3v8H5z M7 18v2m10-2v2',
  table: 'M3 7h18v6H3z M5 13v7m14-7v7',
  coffee_table: 'M3 10q0-3 9-3t9 3q0 3-9 3t-9-3z M5 12v5m14-5v5',
  chair: 'M7 3h10v9H7z M6 12h12v3H6z M8 15l-2 6m10-6 2 6',
  bed: 'M3 5v15m0-4h18v4 M3 9h6v5H3m6-4h9q3 0 3 4v2',
  wardrobe: 'M4 3h16v17H4z M12 3v17m-3-10v3m6-3v3 M6 20v1m12-1v1',
  desk: 'M3 7h18v4H3z M5 11v9m14-9v9 M13 11v5h6m-4-3h2',
  bookshelf: 'M4 3h16v18H4z M4 12h16 M7 6v4m3-5v5m3-4 2 4m-7 5v4m4-4v4m3-3 2 3',
  counter: 'M3 6h18v3H3z M4 9v11h16V9 M12 9v11m-2-8v2m4-2v2',
  fridge: 'M6 2h12v20H6z M6 10h12 M9 5v2m0 6v4',
  stove: 'M4 3h16v18H4z M4 9h16 M7 14h10v4H7z M8 6h1m6 0h1',
  kitchen_sink: 'M3 8h18v11H3z M6 11h7v5H6z M8 8V5q0-3 4-2m4 8h2m-2 3h2',
  shower: 'M5 19V6a3 3 0 0 1 6 0v1 M8 10a3 3 0 0 1 6 0z M9 13l-1 2m4-2-1 2m4-2-1 2 M3 18v3h18v-3',
  basin: 'M3 11h18q-1 7-9 7t-9-7z M10 11V6a2 2 0 0 1 4 0v1 M11 18v3h3',
  wc: 'M5 3h6v8H5z M5 11h15q-1 6-7 6l2 4H8l1-5q-4-2-4-5z',
  rug: 'M5 6h14v12H5z M3 7h2m-2 4h2m-2 5h2m14-9h2m-2 4h2m-2 5h2 M8 12l4-3 4 3-4 3z',
}
const sides = ['top', 'right', 'bottom', 'left']
const orientationFields = {
  swing: ['Swing', [['in', 'Into room'], ['out', 'Out of room']]],
  hinge: ['Hinge side', [['left', 'Left'], ['right', 'Right']]],
  slide: ['Slide direction', [['left', 'Left'], ['right', 'Right']]],
}
const label = key => String(key).replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase())
const metres = mm => mm / 1000
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const size = mm => number.format(metres(mm))
const icon = (name, path = icons[name] ?? icons.item) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`

export class Controls {
  constructor(root, callbacks) {
    this.root = root
    this.callbacks = callbacks
    this.shell = root.ownerDocument.createElement('div')
    this.shell.className = 'floor-shell'
    this.shell.contentEditable = 'false'
    this.shell.innerHTML = `
      <div class="floor-header">
        <div class="floor-authoring">
          <h2 class="floor-plan-title">
            <span class="floor-title-text"></span>
            <input class="floor-title-input" aria-label="Plan title" placeholder="Floor plan" type="text" size="1" autocomplete="off" hidden>
          </h2>
          <div class="tool-group" role="group" aria-label="Drawing tools" hidden>
            <button type="button" class="tool-button" data-tool="room" aria-pressed="false">${icon('room')}<span>Add room</span></button>
            <select class="floor-furniture-select" name="furniture" aria-label="Add furniture">
              <button type="button">${icon('item')}<span>Add furniture</span></button>
              <option value="" class="furniture-placeholder">Add furniture</option>
              ${ITEMS.map(kind => `<option value="${kind}">${icon(kind)}<span>${label(kind)}</span></option>`).join('')}
            </select>
          </div>
        </div>
        <span class="floor-summary"></span>
      </div>
      <div class="floor-workspace">
        <div class="floor-palette" role="group" hidden></div>
        <div class="floor-board" tabindex="0" role="group" aria-label="Floor plan canvas" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown">
          <div class="floor-drawing" tabindex="-1"></div>
          <p class="floor-empty-hint" hidden>Click “Add room” to get started.</p>
          <button type="button" class="floor-delete-room" hidden>Delete room</button>
          <dialog id="floor-inspector" class="floor-inspector" aria-labelledby="inspector-title">
            <div class="inspector-header">
              <h3 id="inspector-title">Precise editing</h3>
              <button type="button" class="inspector-close" aria-label="Close precise editing">×</button>
            </div>
            <div class="inspector-body">
              <div class="floor-fields"></div>
              <div class="floor-selection"></div>
            </div>
          </dialog>
        </div>
      </div>
      <div class="floor-message" role="status"></div>
    `
    root.append(this.shell)
    const find = selector => this.shell.querySelector(selector)
    this.container = find('.floor-board')
    this.drawing = find('.floor-drawing')
    this.deleteRoomButton = find('.floor-delete-room')
    this.toolbar = find('.tool-group')
    this.furnitureSelect = find('.floor-furniture-select')
    this.addRoom = find('button[data-tool="room"]')
    this.emptyHint = find('.floor-empty-hint')
    this.palette = find('.floor-palette')
    this.summary = find('.floor-summary')
    this.planTitle = find('.floor-plan-title')
    this.message = find('.floor-message')
    this.inspector = find('.floor-inspector')
    this.selection = find('.floor-selection')
    this.titleField = find('.floor-title-input')
    this.titleText = find('.floor-title-text')
    this.deleteRoomButton.addEventListener('click', () => this.deleteSelected())
    this.shell.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if ((event.target !== this.container && !this.drawing.contains(event.target)) || !['Backspace', 'Delete'].includes(event.key)) return
      if (!this.deletableSelection()) return
      event.preventDefault()
      event.stopPropagation()
      this.deleteSelected()
    })
    this.shell.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented && this.tool !== 'select' && !this.inspector.open && !this.titleEdit) {
        event.preventDefault()
        event.stopPropagation()
        callbacks.tool('select')
      }
    })
    this.heading = find('#inspector-title')
    this.container.addEventListener('keydown', event => {
      if (event.target !== this.container || event.key !== 'Enter' || !this.state?.editable) return
      event.preventDefault()
      event.stopPropagation()
      this.openInspector(this.tool === 'select' ? this.state.selection : null)
    })
    find('.inspector-close').addEventListener('click', () => this.closeInspector(true))
    this.shell.addEventListener('pointerdown', event => {
      if (this.inspector.open && !this.inspector.contains(event.target)) this.closeInspector()
    }, true)
    this.inspector.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        this.closeInspector(true)
      }
    })
    this.fields = find('.floor-fields')
    this.titleField.addEventListener('focus', () => { this.titleEdit = true })
    this.titleField.addEventListener('input', () => { this.titleEdit = true })
    for (const type of ['keydown', 'beforeinput', 'input']) this.titleField.addEventListener(type, keepWidgetInputLocal)
    this.titleField.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault()
        this.finishPlanTitle(event.key === 'Enter')
        this.container.focus({preventScroll:true})
      }
    })
    this.titleField.addEventListener('blur', () => this.finishPlanTitle(true))
    for (const type of ['keydown', 'beforeinput', 'input']) this.furnitureSelect.addEventListener(type, keepWidgetInputLocal)
    this.furnitureSelect.addEventListener('change', () => {
      const kind = this.furnitureSelect.value
      if (!kind) {
        if (this.tool === 'item') callbacks.tool('select')
        return
      }
      callbacks.tool('item', kind)
      this.container.focus({preventScroll: true})
    })

    this.toolbar.addEventListener('click', event => {
      const button = event.target.closest('button[data-tool]')
      if (button) {
        const tool = button.dataset.tool
        if (button.getAttribute('aria-pressed') === 'true') callbacks.tool('select')
        else callbacks.tool(tool, FLOORS[0])
      }
    })
    this.palette.addEventListener('click', event => {
      const button = event.target.closest('button[data-kind]')
      if (button) callbacks.tool(this.tool, button.dataset.kind)
    })
    for (const type of ['keydown', 'beforeinput', 'input']) {
      this.inspector.addEventListener(type, keepWidgetInputLocal)
    }
  }

  openInspector(id = null, anchor = null) {
    if (!this.state?.editable || !this.state?.plan) return
    this.contextId = id
    this.update(this.state)
    const panel = this.inspector
    if (!panel.open) panel.show()
    this.inspectorAnchor = anchor
    this.positionInspector()
    this.panelObserver ??= new ResizeObserver(() => this.positionInspector())
    this.panelObserver.observe(this.container)
    this.panelObserver.observe(panel)
    const field = this.fields.querySelector('input,select')
    field?.focus({preventScroll: true})
    if (field?.name === 'label') field.select()
  }

  positionInspector() {
    const panel = this.inspector
    if (!panel.open) return
    const board = this.container.getBoundingClientRect()
    const anchor = this.inspectorAnchor?.isConnected ? this.inspectorAnchor : this.contextId && (
      this.drawing.querySelector(`[data-room-name="${CSS.escape(this.contextId)}"]`) ??
      this.drawing.querySelector(`[data-arch-id="${CSS.escape(this.contextId)}"]`))
    const bounds = anchor ? anchor.getBoundingClientRect() : null
    const gap = 6, w = panel.offsetWidth, h = panel.offsetHeight
    const x = bounds && bounds.right - board.left + gap + w <= board.width
      ? bounds.right - board.left + gap : bounds ? bounds.left - board.left - gap - w : board.width - w - gap
    const y = bounds ? (bounds.top + bounds.bottom - h) / 2 - board.top : gap
    panel.style.left = Math.max(gap, Math.min(board.width - w - gap, x)) + 'px'
    panel.style.top = Math.max(gap, Math.min(board.height - h - gap, y)) + 'px'
  }

  closeInspector(returnFocus = false) {
    if (!this.inspector.open) return
    const anchor = [...this.drawing.querySelectorAll('[data-room-name]')].find(node => node.dataset.roomName === this.contextId)
    this.panelObserver?.disconnect()
    this.inspectorAnchor = null
    this.inspector.close()
    this.contextId = null
    if (returnFocus) (anchor ?? this.container).focus({preventScroll: true})
  }

  notify(text) {
    this.message.textContent = text || ''
  }

  update(state) {
    this.state = state
    const {plan, editable, tool, kind, selection, problem, viewOnly} = state
    const canEdit = Boolean(plan && editable && !viewOnly)
    this.toolbar.hidden = !canEdit || (!state.allowAddRoom && !state.allowAddFurniture)
    this.addRoom.hidden = !state.allowAddRoom
    this.furnitureSelect.hidden = !state.allowAddFurniture
    this.emptyHint.hidden = !(canEdit && state.allowAddRoom && tool === 'select' && !plan.rooms.length && !plan.items.length)
    this.container.setAttribute('aria-keyshortcuts', (canEdit ? 'Enter ' : '') + 'ArrowLeft ArrowRight ArrowUp ArrowDown')
    this.renderPlanTitle(plan, canEdit)
    this.tool = tool
    this.kind = kind

    const rooms = plan?.rooms ?? []
    const area = rooms.reduce((sum, room) => sum + roomArea(room) / 1e6, 0)
    this.summary.textContent = plan ? `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} · ${number.format(area)} m²` : ''
    if (problem || this.problem) this.notify(problem)
    this.problem = problem
    if (!canEdit) {
      this.furnitureSelect.value = ''
      this.furnitureSelect.removeAttribute('data-active')
      this.deleteRoomButton.hidden = true
      this.closeInspector()
      this.palette.hidden = true
      return
    }

    for (const button of this.toolbar.children) {
      if (button.localName !== 'button') continue
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool))
    }
    this.furnitureSelect.toggleAttribute('data-active', tool === 'item')
    if (tool !== 'item' && this.furnitureSelect.value) this.furnitureSelect.value = ''

    const choices = tool === 'room' ? FLOORS : []
    const currentKind = tool === 'item' ? kind : choices.includes(kind) ? kind : choices[0]
    this.palette.hidden = choices.length === 0
    if (this.paletteTool !== tool) {
      this.paletteTool = tool
      this.palette.setAttribute('aria-label', 'Floor finish')
      this.palette.replaceChildren(...choices.map(choice => {
        const button = this.root.ownerDocument.createElement('button')
        button.type = 'button'
        button.dataset.kind = choice
        const swatch = this.root.ownerDocument.createElement('span')
        swatch.className = 'floor-swatch'
        swatch.dataset.floor = choice
        swatch.setAttribute('aria-hidden', 'true')
        button.append(swatch)
        button.append(label(choice))
        return button
      }))
    }
    for (const button of this.palette.children) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === currentKind))
    }

    const id = typeof selection === 'object' ? selection?.id : selection
    const room = rooms.find(entry => entry.id === id)
    const item = plan.items.find(entry => entry.id === id)
    const opening = plan.openings.find(entry => entry.id === id)
    this.deleteRoomButton.hidden = !canEdit || !room
    if (this.contextId && this.contextId !== id) this.closeInspector()
    this.heading.textContent = this.contextId ? (room?.label ?? label(item?.kind ?? opening?.type ?? 'Opening')) : 'Precise editing'
    this.updateSelection(room, item, opening)
    const key = JSON.stringify([this.contextId, tool, currentKind, room, item, opening, rooms.map(({id, label}) => [id, label]), tool === 'select' && plan])
    if (this.fieldsKey !== key) {
      this.fieldsKey = key
      const active = this.root.activeElement
      const form = active?.closest('form')
      const activeFormIndex = [...this.fields.children].indexOf(form)
      this.buildFields(plan, this.contextId ? 'select' : tool, currentKind, room, item, opening)
      const nextForm = this.fields.children[activeFormIndex]
      if (nextForm && form?.querySelector('legend').textContent === nextForm.querySelector('legend').textContent) {
        const nextControl = active.name ? nextForm.elements.namedItem(active.name) : nextForm.querySelector('button')
        nextControl?.focus({ preventScroll: true })
      }
    }
  }

  renderPlanTitle(plan, canEdit) {
    const saved = plan?.title ?? (this.state.viewOnly ? this.drawing.querySelector('svg > title')?.textContent : '') ?? ''
    if (!canEdit || this.savedTitle !== saved) this.titleEdit = false
    this.savedTitle = saved
    this.titleField.hidden = !canEdit
    if (!this.titleEdit && this.titleField.value !== saved) this.titleField.value = saved
    const text = saved || this.titleField.placeholder
    if (this.titleText.textContent !== text) this.titleText.textContent = text
    this.planTitle.toggleAttribute('data-editable', canEdit)
    this.planTitle.toggleAttribute('data-placeholder', !saved)
    if (canEdit) this.titleText.setAttribute('aria-hidden', 'true')
    else this.titleText.removeAttribute('aria-hidden')
  }

  finishPlanTitle(save) {
    if (!this.titleEdit) return
    this.titleEdit = false
    const title = this.titleField.value.trim()
    if (save && this.state.editable && title !== this.savedTitle) this.commit({action:'title',title})
    this.titleField.value = this.savedTitle
  }

  updateSelection(room, item, opening) {
    const entry = room ?? item ?? opening
    const title = room?.label || label(item?.kind ?? opening?.type ?? 'Room')
    const metrics = room ? `${number.format(roomArea(room) / 1e6)} m²` : item ? `${size(entry.w)} × ${size(entry.h)} m` : opening ? `${size(opening.width)} m wide` : ''
    const key = JSON.stringify([entry?.id, title, metrics, !!room])
    if (key === this.selectionKey) return
    this.selectionKey = key
    this.selection.replaceChildren()
    if (!entry) return
    const text = this.root.ownerDocument.createElement('span')
    text.textContent = `${title} · ${metrics}`
    this.selection.append(text)
    if (item) this.selection.append(this.action('Rotate', () => this.commit({ action: 'rotate', id: item.id })))
    if (!room) this.selection.append(this.action('Delete', () => this.commit({ action: 'delete', id: entry.id })))
  }

  action(title, run) {
    const button = this.root.ownerDocument.createElement('button')
    button.type = 'button'
    button.textContent = title
    button.addEventListener('click', run)
    return button
  }

  commit(command) {
    this.notify('')
    this.callbacks.commit(command)
  }

  deletableSelection() {
    const {plan, editable, viewOnly, selection} = this.state ?? {}
    if (!plan || !editable || viewOnly) return null
    const id = typeof selection === 'object' ? selection?.id : selection
    return plan.rooms.find(room => room.id === id) ?? plan.items.find(item => item.id === id)
  }

  deleteSelected() {
    const selection = this.deletableSelection()
    if (selection) this.commit({action: 'delete', id: selection.id})
  }

  form(title, fields, submit, run) {
    const document = this.root.ownerDocument
    const form = document.createElement('form')
    const legend = document.createElement('legend')
    legend.textContent = title
    const group = document.createElement('fieldset')
    group.append(legend)
    const row = document.createElement('div')
    row.className = 'floor-form-row'

    for (const [name, title, value, options, optional = false] of fields) {
      const field = document.createElement('div')
      field.className = 'floor-field'
      const caption = document.createElement('label')
      const input = document.createElement(options ? 'select' : 'input')
      input.id = `floor-field-${this.fields.children.length}-${name}`
      caption.htmlFor = input.id
      caption.textContent = title
      input.name = name
      input.required = name !== 'id' && !optional
      if (options) {
        for (const option of options) {
          if (!Array.isArray(option) && option.options) {
            const group = document.createElement('optgroup')
            group.label = option.label
            for (const [value, text] of option.options) {
              const node = document.createElement('option')
              node.value = value
              node.textContent = text
              group.append(node)
            }
            input.append(group)
            continue
          }
          const [value, text] = Array.isArray(option) ? option : [option, label(option)]
          const node = document.createElement('option')
          node.value = value
          node.textContent = text
          input.append(node)
        }
      } else if (typeof value === 'number') {
        input.type = 'number'
        input.step = '0.001'
        input.inputMode = 'decimal'
      }
      input.value = value
      field.append(caption, input)
      row.append(field)
    }
    const button = document.createElement('button')
    button.type = 'submit'
    button.textContent = submit
    row.append(button)
    group.append(row)
    form.append(group)
    const activate = event => {
      event.preventDefault()
      if (!form.reportValidity()) return
      const fields = Object.fromEntries(new FormData(form))
      run(fields)
    }
    // WebWriter's sandbox blocks form submission, including the submit event.
    button.addEventListener('click', activate)
    form.addEventListener('submit', activate)
    form.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && event.target.localName === 'input') {
        activate(event)
      }
    })
    this.fields.append(form)
    return form
  }

  buildFields(plan, tool, kind, room, item, opening) {
    this.fields.replaceChildren()
    const command = (title, fields, submit, make) =>
      this.form(title, fields, submit, fields => this.commit(make(fields)))
    const position = (x, y) => [['x', 'X (m)', metres(x)], ['y', 'Y (m)', metres(y)]]
    const millimetres = value => Math.round(Number(value) * 1000)
    const roomOptions = plan.rooms.map(({id, label}) => [id, label || 'Room'])
    if (tool === 'room') {
      const outside = plan.rooms.reduce((last, room) => !last || room.x + room.w > last.x + last.w ? room : last, null)
      command('Draw room', [...position(outside ? outside.x + outside.w : 0, outside?.y ?? 0), ['w', 'Width (m)', 4], ['h', 'Depth (m)', 3]], 'Add room',
        ({x, y, w, h}) => ({action: 'room', x: millimetres(x), y: millimetres(y), w: millimetres(w), h: millimetres(h), floor: kind}))
    } else if (tool === 'item') {
      command('Place furniture', position(0, 0), 'Add furniture',
        ({x, y}) => ({action: 'item', kind, x: millimetres(x), y: millimetres(y)}))
    } else if (!this.contextId) {
      const options = [['', 'No selection'], ...roomOptions,
        ...plan.items.map(({id, kind}) => [id, label(kind)]),
        ...plan.openings.map(({id, type, room}) => [id, `${label(type)} · ${plan.rooms.find(entry => entry.id === room)?.label || 'Room'}`]),
      ]
      this.form('Selection', [['id', 'Element', room?.id ?? item?.id ?? opening?.id ?? '', options]], 'Select',
        ({id}) => this.callbacks.select(id || null))
    }

    if (tool !== 'select') return
    if (room) {
      command('Room name', [['label', 'Name', room.label]], 'Rename', ({label}) => ({action: 'rename', id: room.id, label}))
      command('Room position', position(room.x,room.y), 'Move room',
        ({x,y}) => ({action:'moveRoom', id:room.id, x:millimetres(x), y:millimetres(y)}))
      command('Floor finish', [['floor', 'Finish', room.floor, FLOORS]], 'Apply finish', ({floor}) => ({action: 'floor', id: room.id, floor}))
      const edges = roomEdges(room)
      const edgeOptions = edges.map(({side}, index) => [side, sides.includes(side) ? label(side) : `Wall ${index + 1}`])
      const initialEdge = edges.find(edge => edge.side === 'right') ?? edges[0]
      command('Walls', [
        ['side', 'Wall', initialEdge?.side ?? 'right', edgeOptions],
        ['value', 'Wall coordinate (m)', metres(initialEdge?.line ?? room.x + room.w)],
      ], 'Move wall', ({side, value}) => ({action: 'resize', id: room.id, side, value: millimetres(value)}))
      const form = this.fields.lastElementChild
      form.elements.side.addEventListener('change', () => {
        const edge = edges.find(entry => entry.side === form.elements.side.value)
        if (edge) form.elements.value.value = metres(edge.line)
      })
    }
    if (!this.contextId && !item && !opening && roomOptions.length) {
      const openingRoom = plan.rooms.find(entry => entry.id === (room?.id ?? roomOptions[0][0]))
      const openingSides = roomEdges(openingRoom).map(({side}, index) => [side, sides.includes(side) ? label(side) : `Wall ${index + 1}`])
      const placeOpening = command('Place opening', [
        ['room', 'Room', room?.id ?? roomOptions[0][0], roomOptions],
        ['side', 'Wall', openingSides[0]?.[0] ?? 'top', openingSides], ['offset', 'Center along wall (m)', 0.5],
      ], 'Add opening', ({room, side, offset}) => ({action:'opening', type:'opening', kind:'opening', room, side, offset:millimetres(offset)}))
      placeOpening.elements.room.addEventListener('change', () => {
        const selectedRoom = plan.rooms.find(entry => entry.id === placeOpening.elements.room.value)
        const select = placeOpening.elements.side
        const previous = select.value
        select.replaceChildren(...roomEdges(selectedRoom).map(({side}, index) => {
          const option = this.root.ownerDocument.createElement('option')
          option.value = side
          option.textContent = sides.includes(side) ? label(side) : `Wall ${index + 1}`
          return option
        }))
        if ([...select.options].some(option => option.value === previous)) select.value = previous
      })
    }
    if (item) {
      command('Move furniture', position(item.x, item.y), 'Move',
        ({x, y}) => ({action: 'move', id: item.id, x: millimetres(x), y: millimetres(y)}))
    }
    if (opening) {
      const optionNames = ['hinge', 'swing', 'slide']
      const openingChoice = (type, kind) => `${type}:${kind}`
      const choices = [
        { label: 'Plain opening', options: [[openingChoice('opening', 'opening'), 'Plain opening']] },
        { label: 'Doors', options: DOORS.map(kind => [openingChoice('door', kind), `${label(kind)} door`]) },
        { label: 'Windows', options: WINDOWS.map(kind => [openingChoice('window', kind), `${label(kind)} window`]) },
      ]
      const selectedChoice = openingChoice(opening.type, opening.kind)
      const form = command('Edit opening', [
        ['choice', 'Fitting', selectedChoice, choices],
        ['width', 'Width (m)', metres(opening.width)],
        ['offset', 'Center along wall (m)', metres(opening.offset)],
        ...optionNames.map(name => {
          const [title, options] = orientationFields[name]
          return [name, title, opening[name] ?? '', [['', 'Automatic'], ...options], true]
        }),
      ], 'Apply', ({ choice, width, offset, ...orientation }) => {
        const [type, kind] = choice.split(':')
        return ({
          action: 'changeOpening', id: opening.id, type, kind,
          width: millimetres(width), offset: millimetres(offset),
          ...Object.fromEntries(Object.entries(orientation).map(([name, value]) => [name, value || null])),
        })
      })
      const style = form.elements.namedItem('choice')
      const updateOptions = () => {
        const [type, kind] = (style?.value ?? selectedChoice).split(':')
        const applicable = openingOptions(type, kind)
        for (const name of optionNames) {
          const control = form.elements.namedItem(name)
          control.disabled = !applicable.includes(name)
          control.closest('.floor-field').hidden = control.disabled
          if (control.disabled) control.value = ''
        }
      }
      style?.addEventListener('change', updateOptions)
      updateOptions()
    }
  }
}
