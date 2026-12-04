import {sanitizeSvg} from './svg-sanitize.ts'

// Keep screen navigation untouched. Paper uses the compiler's full sheet with
// its original north arrow and measured scale in the same vector coordinate space.
export class PrintPlan {
  constructor(host) {
    this.host = host
    const doc = host.ownerDocument
    this.figure = doc.createElement('figure')
    this.figure.className = 'floor-print'
    this.heading = doc.createElement('figcaption')
    const surface = doc.createElement('div')
    // Isolate pattern and mask IDs from the simultaneously mounted screen SVG.
    this.sheet = surface.attachShadow({mode:'open'})
    this.figure.append(this.heading,surface)
    host.shadowRoot.append(this.figure)
  }
  connect() {
    const win = this.host.ownerDocument.defaultView
    this.media = win.matchMedia('print')
    this.listeners = new AbortController()
    const options = {signal:this.listeners.signal}
    win.addEventListener('beforeprint', () => { this.printEvent=true; this.update() },options)
    win.addEventListener('afterprint', () => { this.printEvent=false; this.update() },options)
    this.media.addEventListener('change', () => this.update(),options)
    this.observer = new MutationObserver(() => this.update())
    this.observer.observe(this.host,{attributes:true,attributeFilter:['class']})
  }
  update() {
    const {host} = this
    if (!this.printEvent && !this.media?.matches && !host.classList.contains('ww-beforeprint')) {
      if (this.sheet.firstChild) this.sheet.replaceChildren()
      this.source = undefined
      return
    }
    const source = host.compiled?.pages?.[host.levelIndex]?.svg || host.compiled?.svg || ''
    if (source === this.source) return
    this.source = source
    const svg = source && sanitizeSvg(source,{doc:host.ownerDocument,parser:new DOMParser()})
    this.heading.textContent = host.plan?.title || (!host.plan && svg?.querySelector?.('title')?.textContent) || 'Floor plan'
    if (!svg) {
      this.sheet.replaceChildren(host.ownerDocument.createTextNode('This plan could not be drawn.'))
      return
    }
    svg.querySelector(':scope > rect')?.remove()
    svg.setAttribute('role','img')
    svg.setAttribute('aria-label',this.heading.textContent)
    for (const el of svg.querySelectorAll('[tabindex], [role="button"]')) {
      el.removeAttribute('tabindex')
      el.removeAttribute('role')
    }
    svg.style.cssText = 'display:block;width:100%;height:auto;max-height:180mm;background:transparent'
    this.sheet.replaceChildren(svg)
  }
  disconnect() {
    this.listeners?.abort()
    this.observer?.disconnect()
    this.sheet.replaceChildren()
    this.source = undefined
    this.printEvent = false
  }
}
