// Native fullscreen is local to this instance. A top-layer fallback fills the
// containing window when an embedding frame does not grant screen access.
export class Fullscreen {
  constructor(shell, language) {
    this.shell = shell
    const doc = shell.ownerDocument
    const host = shell.getRootNode().host
    const button = doc.createElement('button')
    this.button = button
    button.type = 'button'
    button.className = 'floor-fullscreen'
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path></path></svg>'
    const sync = () => {
      const on = doc.fullscreenElement === host || shell.hasAttribute('data-expanded')
      button.setAttribute('aria-label', language.t(on ? 'exitFullscreen' : 'enterFullscreen'))
      button.title = button.getAttribute('aria-label')
      button.querySelector('path').setAttribute('d',on
        ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6'
        : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6')
    }
    this.sync = sync
    host.addEventListener('fullscreenchange',sync)
    shell.addEventListener('toggle', e => {
      if (e.target === shell && e.newState === 'closed') this.closeFallback()
    })
    shell.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented || !shell.hasAttribute('data-expanded')) return
      if (shell.querySelector(':popover-open, dialog[open]')) return
      e.preventDefault()
      this.closeFallback()
      button.focus({preventScroll:true})
    })
    button.addEventListener('click', async () => {
      if (this.busy) return
      this.busy = true
      try {
        if (doc.fullscreenElement === host) await doc.exitFullscreen()
        else if (shell.hasAttribute('data-expanded')) this.closeFallback()
        else {
          if (doc.fullscreenEnabled && host.requestFullscreen) {
            try { await host.requestFullscreen(); return } catch { /* The embedding page can deny fullscreen. */ }
          }
          if (shell.isConnected && shell.showPopover) {
            shell.setAttribute('popover','manual')
            shell.setAttribute('data-expanded','')
            shell.showPopover()
          }
        }
      } finally { this.busy = false; sync() }
    })
    sync()
  }

  closeFallback() {
    if (!this.shell.hasAttribute('data-expanded')) return
    if (this.shell.isConnected && this.shell.matches(':popover-open')) this.shell.hidePopover()
    this.shell.removeAttribute('popover')
    this.shell.removeAttribute('data-expanded')
    this.sync()
  }
}
