import {adaptPlan, buildMesh} from '@chanmeng666/archlang-3d'
import {mountReplay, replayPayload} from '@chanmeng666/archlang-3d/browser'

// Use the original viewer's completed model and orbit camera. No replay loop
// runs while the viewer is idle, and leaving 3D releases its WebGL context.
export function mountPlan(canvas, source, svg, camera) {
  const adapted = adaptPlan(source)
  if (!adapted.ok) throw Error(adapted.refusal.code === 'E3D_NO_WALLS'
    ? 'This plan has no walls to display in 3D.' : 'This plan could not be displayed in 3D.')
  const size = () => {
    const {width:w, height:h} = canvas.parentElement.getBoundingClientRect()
    const ratio = Math.min(canvas.ownerDocument.defaultView.devicePixelRatio || 1, 2, Math.sqrt(2400000/Math.max(1,w*h)))
    return [Math.max(1,Math.round(w*ratio)), Math.max(1,Math.round(h*ratio))]
  }
  let [width,height] = size()
  const payload = replayPayload(buildMesh(adapted.scene), {title:adapted.scene.meta.name, svg, width, height})
  const view = mountReplay(canvas,payload,undefined,{interactive:true})
  try {
    view.seek(1)
    if (camera) view.view?.restore(camera)
    const resize = new ResizeObserver(() => {
      const [w,h] = size()
      if (w !== width || h !== height) {
        width = w
        height = h
        view.resize(w,h)
      }
    })
    resize.observe(canvas.parentElement)
    return {camera:() => view.view?.state(), dispose:() => { resize.disconnect(); view.dispose() }}
  } catch (error) {
    view.dispose()
    throw error
  }
}
