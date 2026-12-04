import { FLOORS, DOORS, WINDOWS, ITEMS, openingOptions } from './model.js'

const icons = {
  select: 'M6 3l12 9-6 1-3 6z',
  room: 'M4 4h16v16H4z M11 20h5',
  item: 'M5 10V6h14v4 M5 10H3v8h18v-8h-2v4H5z M5 18v2 M19 18v2',
  door: 'M5 20V4h13v16 M5 4l9 3v15l-9-2 M11 13h.1',
  window: 'M4 5h16v14H4z M12 5v14 M4 12h16',
  opening: 'M3 9h6v6H3 M21 9h-6v6h6 M9 12h6',
  bed: 'M3 18V7 M3 15h18v5 M3 10h6v5 M9 10h10l2 5',
  table: 'M4 9h16v5H4z M6 14v6 M18 14v6',
  chair: 'M7 4h10v10H7z M7 14L5 20 M17 14l2 6',
  desk: 'M3 7h18v8H3z M5 15v5 M19 15v5 M15 7v8',
  sink: 'M4 10h16v8H4z M8 10V6h4 M9 14h6',
  toilet: 'M7 4h10v7H7z M7 11h10c0 6-2 8-5 8s-5-2-5-8z',
  armchair: 'M7 10V6h10v4 M7 10H4v8h16v-8h-3v4H7z M6 18v2 M18 18v2',
  bookshelf: 'M6 4h12v16H6z M6 12h12 M9 7v3 M12 7v3 M15 7v3 M9 14v4 M12 14v4 M15 14v4',
  wardrobe: 'M5 4h14v16H5z M12 4v16 M9 11v2 M15 11v2',
  fridge: 'M7 3h10v18H7z M7 10h10 M10 6v2 M10 13v3',
  stove: 'M5 4h14v16H5z M5 10h14 M8 7h.1 M11 7h.1 M14 7h.1 M8 13h8v4H8z',
  shower: 'M4 4h16v16H4z M4 4l16 16 M12 9h3v3 M9 15h3v-3',
  rug: 'M3 9h2 M3 12h2 M3 15h2 M19 9h2 M19 12h2 M19 15h2 M5 7h14v10H5z M9 9l-2 3 2 3 M15 9l2 3-2 3',
}
const itemIcons = { coffee_table: 'table', counter: 'desk', kitchen_sink: 'sink', basin: 'sink', wc: 'toilet' }
const doorSymbols = {
  hinged: 'M4 20V4m0 16h16M4 4c9 0 16 7 16 16',
  sliding: 'M3 9h11v4H3z M10 13h11v4H10z M19 7h-5m3-2-3 2 3 2',
  barn: 'M3 5h18 M5 8h11v12H5z M5 8l11 12',
  bifold: 'M4 17h16 M4 17l5-8 6 8 5-8',
  pocket: 'M3 10h8v6H3z M11 12h10 M11 14h10 M16 6l-3 2 3 2',
  garage: 'M3 19V5h18v14 M3 9h18 M3 13h18 M3 17h18',
  double: 'M3 18V7m18 11V7M3 7c5 0 9 5 9 11 0-6 4-11 9-11',
  glazed_sliding: 'M3 5h11v13H3z M14 7h7v13H10 M5 15l7-7 M15 16l4-4',
}
const windowSymbols = {
  fixed: 'M4 6h16v12H4z M12 6v12',
  casement: 'M4 6h16v12H4z M4 6l16 6-16 6',
  tilt: 'M4 6h16v12H4z M4 18l8-12 8 12',
  tilt_turn: 'M4 6h16v12H4z M4 18l8-12 8 12 M4 6l16 6-16 6',
  sliding: 'M3 6h11v7H3z M10 11h11v7H10z',
}

const tools = [
  ['select', 'Select'], ['room', 'Room'], ['door', 'Door'],
  ['window', 'Window'], ['opening', 'Opening'], ['item', 'Furniture'],
]
const sides = ['top', 'right', 'bottom', 'left']
const kinds = { room: FLOORS, door: DOORS, window: WINDOWS, item: ITEMS }
const orientationFields = {
  swing: ['Swing', [['in', 'Into room'], ['out', 'Out of room']]],
  hinge: ['Hinge side', [['left', 'Left'], ['right', 'Right']]],
  slide: ['Slide direction', [['left', 'Left'], ['right', 'Right']]],
}
const hints = {
  select: 'Drag walls to resize rooms or drag furniture to move it. Double-click a room to rename it.',
  room: 'Drag to draw a room.',
  door: 'Choose a position along a wall.',
  window: 'Choose a position along a wall.',
  opening: 'Choose a position along a wall.',
  item: 'Choose where to place the furniture.',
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
        <h2>Floor plan</h2>
        <span class="floor-summary"></span>
      </div>
      <div class="floor-editor" hidden>
        <div class="tool-group" role="group" aria-label="Drawing tools">
          ${tools.map(([tool, title]) => `<button type="button" class="tool-button" data-tool="${tool}" aria-pressed="false">${icon(tool)}<span>${title}</span></button>`).join('')}
        </div>
        <div class="floor-palette" role="group" hidden></div>
      </div>
      <div class="floor-board"><div class="floor-drawing"></div></div>
      <div class="floor-message" role="status"></div>
      <div class="floor-inspector" hidden>
        <div class="floor-inspector-top">
          <p class="floor-hint"></p>
          <div class="floor-selection"></div>
        </div>
        <details class="floor-details">
          <summary>Precise editing</summary>
          <div class="floor-fields"></div>
        </details>
      </div>
    `
    root.append(this.shell)
    const find = selector => this.shell.querySelector(selector)
    this.container = find('.floor-board')
    this.drawing = find('.floor-drawing')
    this.editor = find('.floor-editor')
    this.toolbar = find('.tool-group')
    this.palette = find('.floor-palette')
    this.summary = find('.floor-summary')
    this.message = find('.floor-message')
    this.inspector = find('.floor-inspector')
    this.hint = find('.floor-hint')
    this.selection = find('.floor-selection')
    this.details = find('.floor-details')
    this.fields = find('.floor-fields')

    this.toolbar.addEventListener('click', event => {
      const button = event.target.closest('button[data-tool]')
      if (button) {
        const tool = button.dataset.tool
        callbacks.tool(tool, tool === this.tool ? this.kind : kinds[tool]?.[0])
      }
    })
    this.palette.addEventListener('click', event => {
      const button = event.target.closest('button[data-kind]')
      if (button) callbacks.tool(this.tool, button.dataset.kind)
    })
    for (const type of ['keydown', 'beforeinput', 'input']) {
      this.inspector.addEventListener(type, event => event.stopPropagation())
    }
  }

  notify(text) {
    this.message.textContent = text || ''
  }

  update({ plan, editable, tool, kind, selection, problem, viewOnly }) {
    const canEdit = Boolean(plan && editable && !viewOnly)
    this.editor.hidden = !canEdit
    this.inspector.hidden = !canEdit
    this.container.dataset.tool = canEdit ? tool : 'read'
    this.tool = tool
    this.kind = kind

    const rooms = plan?.rooms ?? []
    const area = rooms.reduce((sum, room) => sum + room.w * room.h / 1e6, 0)
    this.summary.textContent = plan ? `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} · ${number.format(area)} m² total room area` : ''
    if (problem || this.problem) this.notify(problem)
    this.problem = problem
    if (!canEdit) {
      this.details.open = false
      return
    }

    for (const button of this.toolbar.children) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool))
      button.disabled = ['door', 'window', 'opening'].includes(button.dataset.tool) && !rooms.length
    }

    const choices = kinds[tool] ?? []
    const currentKind = choices.includes(kind) ? kind : choices[0]
    this.palette.hidden = choices.length === 0
    if (this.paletteTool !== tool) {
      this.paletteTool = tool
      this.palette.setAttribute('aria-label', { room: 'Floor finish', item: 'Furniture', door: 'Door style', window: 'Window style' }[tool] ?? 'Styles')
      this.palette.replaceChildren(...choices.map(choice => {
        const button = this.root.ownerDocument.createElement('button')
        button.type = 'button'
        button.dataset.kind = choice
        if (tool === 'room') {
          const swatch = this.root.ownerDocument.createElement('span')
          swatch.className = 'floor-swatch'
          swatch.dataset.floor = choice
          swatch.setAttribute('aria-hidden', 'true')
          button.append(swatch)
        } else {
          const symbol = tool === 'door' ? doorSymbols[choice] : windowSymbols[choice]
          button.innerHTML = tool === 'item'
            ? icon(itemIcons[choice] ?? choice)
            : icon(tool, symbol)
        }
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
    this.hint.textContent = tool === 'select' && !rooms.length && !plan.items.length
      ? 'Choose Room to start drawing.'
      : hints[tool] ?? hints.select
    this.updateSelection(room, item, opening)
    const key = JSON.stringify([tool, currentKind, room, item, opening, rooms.map(({id, label}) => [id, label]), tool === 'select' && plan])
    if (this.fieldsKey !== key) {
      this.fieldsKey = key
      const active = this.root.activeElement
      const form = active?.closest('form')
      const activeFormIndex = [...this.fields.children].indexOf(form)
      this.buildFields(plan, tool, currentKind, room, item, opening)
      const nextForm = this.fields.children[activeFormIndex]
      if (nextForm && form?.querySelector('legend').textContent === nextForm.querySelector('legend').textContent) {
        const nextControl = active.name ? nextForm.elements.namedItem(active.name) : nextForm.querySelector('button')
        nextControl?.focus({ preventScroll: true })
      }
    }
  }

  updateSelection(room, item, opening) {
    const entry = room ?? item ?? opening
    const title = room?.label || label(item?.kind ?? opening?.type ?? 'Room')
    const metrics = room || item ? `${size(entry.w)} × ${size(entry.h)} m` : opening ? `${size(opening.width)} m wide` : ''
    const key = JSON.stringify([entry?.id, title, metrics, !!room])
    if (key === this.selectionKey) return
    this.selectionKey = key
    this.selection.replaceChildren()
    if (!entry) return
    const text = this.root.ownerDocument.createElement('span')
    text.textContent = `${title} · ${metrics}`
    this.selection.append(text)
    if (room) this.selection.append(this.action('Rename', () => this.callbacks.rename(room.id)))
    if (item) this.selection.append(this.action('Rotate', () => this.commit({ action: 'rotate', id: item.id })))
    this.selection.append(this.action('Delete', () => this.commit({ action: 'delete', id: entry.id })))
  }

  action(title, run) {
    const button = this.root.ownerDocument.createElement('button')
    button.type = 'button'
    button.textContent = title
    button.addEventListener('click', run)
    return button
  }

  commit(command) {
    if (this.callbacks.commit(command)) this.notify('')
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
    } else if (tool !== 'select') {
      if (roomOptions.length) {
        command(`Place ${tool}`, [
          ['room', 'Room', room?.id ?? roomOptions[0][0], roomOptions],
          ['side', 'Wall', sides[0], sides], ['offset', 'Center along wall (m)', 0.5],
        ], `Add ${tool}`, ({room, side, offset}) => ({action: 'opening', type: tool, kind: kind ?? tool, room, side, offset: millimetres(offset)}))
      }
    } else {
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
      command('Floor finish', [['floor', 'Finish', room.floor, FLOORS]], 'Apply finish', ({floor}) => ({action: 'floor', id: room.id, floor}))
      command('Resize room', [
        ['side', 'Wall', 'right', sides],
        ['value', 'Wall coordinate (m)', metres(room.x + room.w)],
      ], 'Resize', ({side, value}) => ({action: 'resize', id: room.id, side, value: millimetres(value)}))
      const form = this.fields.lastElementChild
      form.elements.side.addEventListener('change', () => {
        const coordinates = { top: room.y, right: room.x + room.w, bottom: room.y + room.h, left: room.x }
        form.elements.value.value = metres(coordinates[form.elements.side.value])
      })
    }
    if (item) {
      command('Move furniture', position(item.x, item.y), 'Move',
        ({x, y}) => ({action: 'move', id: item.id, x: millimetres(x), y: millimetres(y)}))
    }
    if (opening) {
      const variants = kinds[opening.type]
      const optionNames = [...new Set((variants ?? [opening.kind]).flatMap(kind => openingOptions(opening.type, kind)))]
      const form = command(`Edit ${opening.type}`, [
        ...(variants ? [['kind', 'Style', opening.kind, variants]] : []),
        ['width', 'Width (m)', metres(opening.width)],
        ['offset', 'Center along wall (m)', metres(opening.offset)],
        ...optionNames.map(name => {
          const [title, options] = orientationFields[name]
          return [name, title, opening[name] ?? '', [['', 'Automatic'], ...options], true]
        }),
      ], 'Apply', ({ kind = opening.kind, width, offset, ...orientation }) => ({
        action: 'changeOpening', id: opening.id, kind,
        width: millimetres(width), offset: millimetres(offset),
        ...Object.fromEntries(Object.entries(orientation).map(([name, value]) => [name, value || null])),
      }))
      const style = form.elements.namedItem('kind')
      const updateOptions = () => {
        const applicable = openingOptions(opening.type, style?.value ?? opening.kind)
        for (const name of optionNames) {
          const control = form.elements.namedItem(name)
          control.disabled = !applicable.includes(name)
          control.closest('.floor-field').hidden = control.disabled
        }
      }
      style?.addEventListener('change', updateOptions)
      updateOptions()
    }
  }
}
