// The WebWriter host handles its history once. Ordinary input belongs to the form.
export function keepWidgetInputLocal(event) {
  if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') return
  if (event.type === 'keydown' && !event.altKey && !event.isComposing && (event.ctrlKey || event.metaKey)) {
    const key = event.key.toLowerCase()
    if (key === 'z' || (key === 'y' && event.ctrlKey && !event.shiftKey)) return
  }
  event.stopPropagation()
}
