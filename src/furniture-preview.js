import { compile } from '@chanmeng666/archlang'
import { applyEdit, encodePlan } from './model.js'
import { sanitizeSvg } from './svg-sanitize.ts'

// Keep the compiler's paths, strokes and furniture details. Only their paint
// and position change for the preview. No preview node belongs to authored HTML.
export function furniturePreview(doc, svg, plan, kind, existing) {
  let drawing = svg, id = existing?.id
  if (!existing) {
    const candidate = applyEdit(plan, {action:'item', kind, x:0, y:0})
    id = candidate.items.at(-1).id
    const compiled = compile(encodePlan(candidate), {annotate:true})
    drawing = sanitizeSvg(compiled.svg, {doc, parser:new DOMParser()})
  }
  const group = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
  group.setAttribute('data-furniture-preview', kind)
  group.setAttribute('aria-hidden', 'true')
  for (const primitive of drawing?.querySelectorAll(`[data-arch-kind="furniture"][data-arch-id="${CSS.escape(id)}"]`) ?? []) {
    const shape = primitive.cloneNode(true)
    for (const attr of [...shape.attributes]) {
      if (/^(?:data-|aria-|role$|tabindex$|id$)/.test(attr.name)) shape.removeAttribute(attr.name)
    }
    const fill = shape.getAttribute('fill')
    if (fill && fill !== 'none') shape.style.setProperty('--original-fill', fill)
    group.append(shape)
  }
  return group
}
