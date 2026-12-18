import { applyEdit, fitOpening, itemSize, roomEdges, roomContains } from './model.js';
import { dragThreshold } from './viewport.js';
import { furniturePreview } from './furniture-preview.js';
import { PlanError } from './localization.js';

const svgNamespace = "http://www.w3.org/2000/svg";
const grid = 100;
const snap = (value) => Math.round(value / grid) * grid;

export const canvasStyles = `
[data-canvas-tool] {
  position: relative;
  -webkit-user-select: none;
  user-select: none;
}
.plan-canvas-outline, .plan-canvas-wall, .plan-canvas-handle {
  stroke: var(--accent);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
  fill: none;
}
.plan-canvas-outline, .plan-canvas-wall {
  pointer-events: none;
}
.plan-canvas-wall { stroke-width: 5px; }
[data-opening-preview] { cursor: pointer; }
.plan-gap-paper, .plan-gap-dash { vector-effect: non-scaling-stroke; stroke-width: 7px; pointer-events: stroke; }
.plan-gap-paper { stroke: var(--surface); }
.plan-gap-dash { stroke: var(--accent); stroke-width: 4px; stroke-dasharray: 4 3; }
.plan-canvas-draft {
  stroke-dasharray: 6 4;
  fill: var(--accent);
  fill-opacity: .13;
}
.plan-canvas-draft[data-invalid] { stroke: #b42318; fill: #b42318; }
[data-furniture-preview] { opacity: .8; pointer-events: none; }
[data-furniture-preview] [fill]:not([fill="none"]) {
  fill: color-mix(in srgb, var(--accent) 45%, var(--original-fill));
}
[data-furniture-preview] [stroke]:not([stroke="none"]) { stroke: var(--accent); }
.plan-canvas-handle {
  fill: var(--surface);
  pointer-events: all;
}
.plan-canvas-wall-x { cursor: ew-resize; }
.plan-canvas-wall-y { cursor: ns-resize; }
.plan-canvas-move { cursor: grab; }
.plan-canvas-measure {
  position: absolute;
  z-index: 1;
  box-sizing: border-box;
  font: inherit;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: var(--sl-border-radius-small, 4px);
}
.plan-canvas-measure {
  inset-block-start: .55rem;
  inset-inline-end: .55rem;
  margin: 0;
  padding: .2rem .45rem;
  pointer-events: none;
}
[data-room-name] { cursor: pointer; pointer-events: bounding-box; }
[data-room-name]:is(:focus-visible, :hover) { text-decoration: underline; }
`;

function svgElement(document, name, attributes) {
  const node = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function rectangle(start, end) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(start.x - end.x),
    h: Math.abs(start.y - end.y),
  };
}

function wall(room, side) {
  const polygonEdge = roomEdges(room).find(edge => edge.side === side);
  if (polygonEdge) return {x: polygonEdge.axis === 'v' ? polygonEdge.line : polygonEdge.start,
    y: polygonEdge.axis === 'h' ? polygonEdge.line : polygonEdge.start,
    horizontal: polygonEdge.axis === 'h', length: polygonEdge.end - polygonEdge.start, ...polygonEdge};
  const horizontal = side === "top" || side === "bottom";
  const x = room.x + (side === "right" ? room.w : 0);
  const y = room.y + (side === "bottom" ? room.h : 0);
  return {x, y, horizontal, length: horizontal ? room.w : room.h};
}

function wallLine(room, side, offset = 0, width) {
  const edge = wall(room, side);
  if (edge.axis) {
    const a = edge.start + offset, b = a + (width ?? edge.length);
    return edge.axis === 'h' ? {x1:a,y1:edge.line,x2:b,y2:edge.line} : {x1:edge.line,y1:a,x2:edge.line,y2:b};
  }
  const start = edge.horizontal ? {x: edge.x + offset, y: edge.y} : {x: edge.x, y: edge.y + offset};
  const length = width ?? edge.length;
  return {x1: start.x, y1: start.y, x2: start.x + (edge.horizontal ? length : 0), y2: start.y + (edge.horizontal ? 0 : length)};
}

function resized(room, side, value) {
  switch (side) {
    case "top": return {...room, y: value, h: room.y + room.h - value};
    case "left": return {...room, x: value, w: room.x + room.w - value};
    case "bottom": return {...room, h: value - room.y};
    case "right": return {...room, w: value - room.x};
  }
}

function includesPoint(rect, point) {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

function roomPath(room) {
  return room.rings?.length ? room.rings.map(ring => `M${ring.map(([x,y])=>`${x},${y}`).join('L')}Z`).join('') : null;
}

export class PlanCanvas {
  constructor(container, {commit, select, inspect, notify, viewport}, language) {
    this.language = language;
    this.container = container;
    this.document = container.ownerDocument;
    this.commit = commit;
    this.select = select;
    this.inspect = inspect;
    this.notify = notify;
    this.viewport = viewport;
    this.events = new AbortController();
    const options = {signal: this.events.signal};
    container.addEventListener("pointerdown", (event) => this.start(event), options);
    container.addEventListener("pointermove", (event) => this.move(event), options);
    container.addEventListener("pointerup", (event) => this.end(event), options);
    container.addEventListener("pointercancel", (event) => this.cancelPointer(event), options);
    container.addEventListener("lostpointercapture", (event) => this.cancelPointer(event), options);
    container.addEventListener("pointerleave", () => {
      if (!this.gesture) this.clearPreview();
    }, options);
    container.addEventListener("keydown", (event) => {
      const label = event.target.closest?.("[data-room-name]");
      if (this.editable && label && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        event.stopPropagation();
        this.inspect(label.dataset.roomName, label);
      } else if (event.key === "Escape" && (this.gesture || this.pendingOpening)) {
        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      }
    }, options);
    if (!container.hasAttribute("tabindex")) container.tabIndex = -1;
    this.resizeObserver = new ResizeObserver(() => this.drawSelection());
    this.resizeObserver.observe(container);
  }

  update({svg, plan, editable, tool, kind, selection}) {
    const nextVersion = JSON.stringify(plan);
    if (svg !== this.svg || nextVersion !== this.planVersion || editable !== this.editable ||
      tool !== this.tool || kind !== this.kind) {
      this.cancel();
      this.furnitureGhost = null;
    }
    if (svg !== this.svg || !svg?.contains(this.overlay)) {
      this.overlay?.remove();
      this.overlay = this.preview = this.selectionLayer = null;
    }
    if (svg && (svg !== this.svg || editable !== this.editable)) {
      svg.setAttribute("role", editable ? "group" : "img");
      for (const group of svg.querySelectorAll("g[data-room-name]")) group.replaceWith(group.querySelector("text"));
      // Read mode exposes a single image. The renderer marks individual shapes
      // as focusable for editing, which would expose controls inside that image.
      if (!editable) for (const shape of svg.querySelectorAll("[tabindex]")) shape.removeAttribute("tabindex");
      if (editable) for (const text of svg.querySelectorAll("text[data-arch-id]")) {
        const room = plan?.rooms.find(room => room.id === text.dataset.archId && room.label === text.textContent);
        if (!room) continue;
        const {x,y,width,height} = text.getBBox();
        const group = svgElement(this.document, "g", {
          "data-room-name": room.id, tabindex: 0, role: "button", "aria-haspopup": "dialog",
          "aria-label": this.language.t("editRoom",{name:room.label}),
        });
        text.replaceWith(group);
        // Wrapped room names should also respond between their lines and glyphs.
        group.append(svgElement(this.document, "rect", {x,y,width,height,fill:"transparent","pointer-events":"all"}), text);
      }
    }
    if (svg && this.locale !== this.language.locale) {
      for (const group of svg.querySelectorAll("g[data-room-name]")) {
        group.setAttribute("aria-label",this.language.t("editRoom",{name:group.querySelector("text").textContent}));
      }
    }
    Object.assign(this, {svg, plan, editable, tool, kind, selection, planVersion: nextVersion, locale:this.language.locale});
    if (editable && svg && plan) {
      this.container.dataset.canvasTool = tool;
      if (!this.overlay) {
        this.overlay = svgElement(this.document, "g", {"data-editor-overlay": "", "aria-hidden": "true", "pointer-events": "none"});
        this.selectionLayer = svgElement(this.document, "g", {});
        this.preview = svgElement(this.document, "g", {});
        this.overlay.append(this.selectionLayer, this.preview);
        svg.append(this.overlay);
      }
      this.drawSelection();
    } else {
      delete this.container.dataset.canvasTool;
      this.overlay?.remove();
    }
  }

  destroy() {
    this.cancel();
    this.events.abort();
    this.resizeObserver.disconnect();
    this.overlay?.remove();
    delete this.container.dataset.canvasTool;
  }

  cancel() {
    const gesture = this.gesture;
    this.gesture = null;
    if (gesture) this.viewport.cancelPress();
    if (gesture && this.container.hasPointerCapture(gesture.pointerId)) {
      this.container.releasePointerCapture(gesture.pointerId);
    }
    this.clearPreview();
    this.clearOpening();
  }

  cancelPointer(event) {
    if (this.gesture?.pointerId === event.pointerId) this.cancel();
  }

  worldPoint(event) {
    const matrix = this.svg?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
  }

  annotatedId(event) {
    const node = event.target.closest?.("[data-arch-id]");
    return node && this.svg.contains(node) ? node.getAttribute("data-arch-id") : null;
  }

  roomAt(event, point) {
    const id = this.annotatedId(event);
    return this.plan.rooms.find((room) => room.id === id) ??
      (point && this.plan.rooms.findLast((room) => roomContains(room, point)));
  }

  wallAt(point, pointerType) {
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return null;
    const scaleX = Math.hypot(matrix.a, matrix.b);
    const scaleY = Math.hypot(matrix.c, matrix.d);
    let closest = null;
    for (const room of this.plan.rooms) {
      for (const side of roomEdges(room)) {
        const edge = wall(room, side.side);
        const along = edge.horizontal ? point.x - edge.x : point.y - edge.y;
        const across = edge.horizontal ? point.y - edge.y : point.x - edge.x;
        const scaleAcross = edge.horizontal ? scaleY : scaleX;
        const scaleAlong = edge.horizontal ? scaleX : scaleY;
        const overflow = Math.max(0, -along, along - edge.length);
        const distance = Math.hypot(across * scaleAcross, overflow * scaleAlong);
        // Scale the wall hit area with its drawn thickness, plus a small pointer allowance.
        const tolerance = 80 * scaleAcross + (pointerType === "touch" ? 6 : 2);
        if (distance > tolerance || (closest && (distance > closest.distance ||
          (distance === closest.distance && room.id !== this.selection)))) continue;
        closest = {room, side: side.side, distance, offset: Math.max(0, Math.min(edge.length, snap(along)))};
      }
    }
    return closest;
  }

  openingAt(point) {
    // A plain gap has no visible leaf or frame to hit. Measure from its wall in screen pixels.
    const m = this.svg.getScreenCTM();
    if (!m) return null;
    let nearest = null, distance = Infinity;
    for (const opening of this.plan.openings) {
      const room = this.plan.rooms.find(room => room.id === opening.room);
      if (!room) continue;
      const edge = wall(room, opening.side);
      const along = edge.horizontal ? point.x - edge.x : point.y - edge.y;
      const across = edge.horizontal ? Math.abs(point.y-edge.y)*Math.hypot(m.c,m.d) : Math.abs(point.x-edge.x)*Math.hypot(m.a,m.b);
      if (Math.abs(along-opening.offset) > opening.width/2 || across > 6 || across >= distance) continue;
      nearest = opening;
      distance = across;
    }
    return nearest;
  }

  clearOpening() {
    this.pendingOpening?.group.remove();
    this.pendingOpening = null;
  }

  previewOpening(edge, confirm = false) {
    const command = {action:"opening", type:"opening", kind:"opening", room:edge.room.id, side:edge.side, offset:edge.offset};
    const pending = this.pendingOpening;
    // Near a junction the fitted gap may shift. Both its painted span and a repeat
    // click on the original point confirm the exact preview the user saw.
    if (pending && (confirm || (pending.command.room === command.room && pending.command.side === command.side &&
      pending.command.offset === command.offset))) {
      this.clearOpening();
      this.commit(pending.command);
      return;
    }
    this.clearOpening();
    let fitted;
    try { fitted = fitOpening(this.plan, command); }
    catch (error) { this.notify(error instanceof PlanError ? error.key : "editFailed"); return; }
    const group = svgElement(this.document, "g", {"data-opening-preview":""});
    const line = wallLine(edge.room, edge.side, fitted.offset - fitted.width / 2, fitted.width);
    for (const className of ["plan-gap-paper","plan-gap-dash"]) {
      group.append(svgElement(this.document,"line",{...line, class:className}));
    }
    this.selectionLayer.before(group);
    this.pendingOpening = {group,command};
    this.notify("");
  }

  start(event) {
    if (!this.editable || !this.svg || !this.plan || this.gesture ||
      !event.isPrimary || event.button !== 0 || !this.svg.contains(event.target)) return;
    const point = this.worldPoint(event);
    if (!point) return;
    if (this.tool === "item") {
      this.clearOpening();
      this.previewAt(point, {action:"item"});
      this.viewport.startDrag(event, up => {
        this.commit(this.commandAt(this.worldPoint(up) ?? point, {action:"item"}));
      });
      return;
    }
    const id = this.annotatedId(event);
    const handle = event.target.closest?.("[data-plan-room][data-plan-side]");
    const item = this.plan.items.find((candidate) => candidate.id === id);
    const opening = this.plan.openings.find(candidate => candidate.id === id) ?? (!item && this.openingAt(point));
    const label = event.target.closest?.("[data-room-name]");
    const anchor = event.target.closest?.("[data-arch-id]");
    const inspect = label ? () => this.inspect(label.dataset.roomName, label)
      : opening && this.tool === "select" ? () => this.inspect(opening.id, anchor?.dataset.archId === opening.id ? anchor : null) : null;
    const edge = !item && this.wallAt(point,event.pointerType);
    const confirm = Boolean(event.target.closest?.("[data-opening-preview]"));
    const offerOpening = edge && !handle && !opening && !label;
    let gesture = {pointerId: event.pointerId, point, clientX: event.clientX, clientY: event.clientY};
    if (this.tool === "select" && handle) {
      this.clearOpening();
      const room = this.plan.rooms.find(room => room.id === handle.dataset.planRoom);
      if (!room) return;
      const side = handle.dataset.planSide;
      gesture = {...gesture, room, side, action:"resize", origin:wall(room, side)};
    } else if (this.tool === "room") {
      // Room boxes can still start on a wall. Only a tap places an opening preview.
      gesture.action = "room";
      gesture.onTap = inspect ?? (offerOpening ? () => this.previewOpening(edge,confirm) : null);
      if (!offerOpening) this.clearOpening();
    } else if (offerOpening) {
      this.clearPreview();
      this.viewport.startDrag(event, () => this.previewOpening(edge,confirm));
      return;
    } else if (this.tool === "select" && !item && !opening) {
      const room = this.roomAt(event, point);
      if (room) {
        if (room.id === this.selection) {
          this.clearOpening();
          gesture = {...gesture, room, action:"moveRoom", onTap: inspect};
        } else {
          this.clearOpening();
          this.clearPreview();
          this.viewport.startDrag(event, () => {
            this.select(room.id);
            inspect?.();
          });
          return;
        }
      } else {
        this.clearOpening();
        this.clearPreview();
        this.viewport.startDrag(event, () => this.select(null));
        return;
      }
    } else {
      this.clearOpening();
      if (inspect) {
        this.clearPreview();
        this.viewport.startDrag(event, inspect);
        return;
      }
      if (this.tool === "select" && item) gesture = {...gesture, item, action:"move"};
      else {
        const selected = this.roomAt(event, point)?.id ?? null;
        this.clearPreview();
        this.viewport.startDrag(event, () => {
          this.select(selected);
        });
        return;
      }
    }
    event.preventDefault();
    this.viewport.beginPress();
    this.gesture = gesture;
    this.container.setPointerCapture(event.pointerId);
    if (gesture.room || gesture.item) this.select((gesture.room ?? gesture.item).id);
    if (this.gesture === gesture) this.previewAt(point, gesture);
  }

  move(event) {
    if (!this.editable || !this.svg || this.viewport.drag) return;
    const gesture = this.gesture;
    if (gesture && gesture.pointerId !== event.pointerId) return;
    if (!gesture && !this.svg.contains(event.target)) { this.clearPreview(); return; }
    const point = this.worldPoint(event);
    if (!point) return;
    if (gesture) {
      if (Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) >= dragThreshold) {
        if (!gesture.dragged) this.viewport.activatePress();
        gesture.dragged = true;
      }
      this.previewAt(point, gesture);
    } else if (this.tool === "item") {
      this.previewAt(point, {action: "item"});
    } else {
      this.clearPreview();
    }
  }

  end(event) {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = this.worldPoint(event);
    const dragged = gesture.dragged || Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) >= dragThreshold;
    const command = point ? this.commandAt(point, {...gesture, dragged}) : null;
    if (command || (!dragged && (gesture.onTap || gesture.item))) this.viewport.activatePress();
    else this.viewport.cancelPress();
    this.gesture = null;
    if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
    this.clearPreview();
    let completed = false;
    if (command) { this.clearOpening(); completed = this.commit(command); }
    else if (!dragged && gesture.onTap) { gesture.onTap(); completed = true; }
    else if (!dragged && gesture.item) { this.inspect(gesture.item.id); completed = true; }
    if (completed) this.viewport.focusCanvas({preserveInspector: true});
  }

  commandAt(point, gesture) {
    const {action} = gesture;
    const x = snap(point.x);
    const y = snap(point.y);
    switch (action) {
      case "room": {
        if (!gesture.dragged) return null;
        const bounds = this.alignRoomEndpoint(
          {x:snap(gesture.point.x), y:snap(gesture.point.y)},
          rectangle({x: snap(gesture.point.x), y: snap(gesture.point.y)}, {x, y}),
        );
        return {action, ...bounds, floor: this.kind};
      }
      case "item": {
        const {w,h} = itemSize(this.kind);
        // The source stores the upper-left corner in whole millimetres.
        return {action, kind: this.kind, x:Math.round(point.x-w/2), y:Math.round(point.y-h/2)};
      }
      case "move":
        if (!gesture.dragged) return null;
        return {action, id: gesture.item.id,
          x: gesture.item.x + snap(point.x - gesture.point.x),
          y: gesture.item.y + snap(point.y - gesture.point.y)};
      case "moveRoom":
        if (!gesture.dragged) return null;
        return {action, id: gesture.room.id, ...this.roomMovePosition(gesture.room, gesture.point, point)};
      case "resize": {
        if (!gesture.dragged) return null;
        const {origin, room, side} = gesture;
        const value = origin.horizontal
          ? origin.y + point.y - gesture.point.y
          : origin.x + point.x - gesture.point.x;
        return {action, id: room.id, side, value: snap(value)};
      }

    }
  }

  roomMovePosition(room, start, point) {
    const target = {
      x: room.x + snap(point.x - start.x),
      y: room.y + snap(point.y - start.y),
    };
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return target;
    const scaleX = Math.hypot(matrix.a, matrix.b), scaleY = Math.hypot(matrix.c, matrix.d);
    target.x = this.nearestWall("x", target.x, target.y, target.y + room.h, scaleX, room);
    target.y = this.nearestWall("y", target.y, target.x, target.x + room.w, scaleY, room);
    return target;
  }

  nearestWall(axis, value, projectionStart, projectionEnd, scale, movingRoom) {
    // When translating a whole room, either parallel edge can meet the wall.
    const offsets = movingRoom ? [0, axis === "x" ? movingRoom.w : movingRoom.h] : [0];
    let nearest = value, distance = 6;
    for (const room of this.plan.rooms) {
      if (room.id === movingRoom?.id) continue;
      const projection = axis === "x" ? [room.y,room.y+room.h] : [room.x,room.x+room.w];
      if (Math.min(projectionEnd,projection[1])-Math.max(projectionStart,projection[0]) <= 0) continue;
      const edges = axis === "x" ? [room.x,room.x+room.w] : [room.y,room.y+room.h];
      for (const edge of edges) {
        for (const offset of offsets) {
          const aligned = edge - offset;
          const pixels = Math.abs(aligned-value)*scale;
          if (pixels < distance) { nearest = aligned; distance = pixels; }
        }
      }
    }
    return nearest;
  }

  alignRoomEndpoint(start, bounds) {
    const end = {x:bounds.x === start.x ? bounds.x + bounds.w : bounds.x,
      y:bounds.y === start.y ? bounds.y + bounds.h : bounds.y};
    const a = {...start}, b = {...end};
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return bounds;
    const scaleX = Math.hypot(matrix.a,matrix.b), scaleY = Math.hypot(matrix.c,matrix.d);
    const initial = rectangle(a,b);
    a.x = this.nearestWall("x",a.x,initial.y,initial.y+initial.h,scaleX);
    a.y = this.nearestWall("y",a.y,initial.x,initial.x+initial.w,scaleY);
    const afterStart = rectangle(a,b);
    b.x = this.nearestWall("x",b.x,afterStart.y,afterStart.y+afterStart.h,scaleX);
    b.y = this.nearestWall("y",b.y,afterStart.x,afterStart.x+afterStart.w,scaleY);
    return rectangle(a,b);
  }

  clearPreview() {
    this.preview?.replaceChildren();
    this.measure?.remove();
    this.measure = null;
  }

  drawBounds(layer, bounds, className = "plan-canvas-outline") {
    if (!layer || bounds.w < 0 || bounds.h < 0) return;
    const {x, y, w, h} = bounds;
    layer.append(svgElement(this.document, "rect", {x, y, width: w, height: h, class: className}));
  }

  drawSelection() {
    const layer = this.selectionLayer;
    layer?.replaceChildren();
    if (!layer || !this.selection || this.tool !== "select") return;
    const room = this.plan.rooms.find((candidate) => candidate.id === this.selection);
    if (room) {
      const footprint = roomPath(room);
      if (footprint) layer.append(svgElement(this.document, 'path', {d: footprint, 'fill-rule':'evenodd', class:'plan-canvas-outline'}));
      else this.drawBounds(layer, room);
      const matrix = this.svg.getScreenCTM();
      const scaleX = matrix ? Math.hypot(matrix.a, matrix.b) : 0;
      const scaleY = matrix ? Math.hypot(matrix.c, matrix.d) : 0;
      for (const edgeData of roomEdges(room)) {
        const side = edgeData.side;
        const edge = wall(room, side);
        const cursor = edge.horizontal ? "plan-canvas-wall-y" : "plan-canvas-wall-x";
        const handle = {"data-plan-room": room.id, "data-plan-side": side};
        if (scaleX && scaleY) {
          const spans = [];
          for (const opening of this.plan.openings) {
            const owner = this.plan.rooms.find(candidate => candidate.id === opening.room);
            if (!owner) continue;
            const line = wallLine(owner, opening.side, opening.offset-opening.width/2, opening.width);
            const same = edge.horizontal ? line.y1 === edge.y && line.y2 === edge.y : line.x1 === edge.x && line.x2 === edge.x;
            if (same) spans.push(edge.horizontal ? [line.x1-edge.x,line.x2-edge.x] : [line.y1-edge.y,line.y2-edge.y]);
          }
          let along = edge.length/2;
          if (spans.some(([a,b]) => a <= along && along <= b)) {
            let from = 0, longest = 0;
            for (const [a,b] of [...spans.sort((a,b) => a[0]-b[0]),[edge.length,edge.length]]) {
              const end = Math.min(a,edge.length);
              if (end-from > longest) { longest = end-from; along = (end+from)/2; }
              from = Math.max(from,b);
            }
          }
          const target = svgElement(this.document,"g",{...handle, class:cursor});
          const center = {cx:edge.x+(edge.horizontal ? along : 0), cy:edge.y+(edge.horizontal ? 0 : along)};
          target.append(svgElement(this.document,"ellipse",{...center,rx:9/scaleX,ry:9/scaleY,fill:"transparent","pointer-events":"all"}),
            svgElement(this.document,"ellipse",{...center,rx:4/scaleX,ry:4/scaleY,class:"plan-canvas-handle"}));
          layer.append(target);
        }
      }
      return;
    }
    const item = this.plan.items.find((candidate) => candidate.id === this.selection);
    if (item) {
      this.drawBounds(layer, item);
      layer.append(svgElement(this.document, "rect", {
        x: item.x, y: item.y, width: item.w, height: item.h, fill: "transparent",
        "pointer-events": "all", "data-arch-id": item.id, class: "plan-canvas-move",
      }));
      const matrix = this.svg.getScreenCTM();
      const scaleX = matrix ? Math.hypot(matrix.a, matrix.b) : 0;
      const scaleY = matrix ? Math.hypot(matrix.c, matrix.d) : 0;
      if (scaleX && scaleY) {
        layer.append(svgElement(this.document, "ellipse", {
          cx: item.x + item.w, cy: item.y, rx: 5 / scaleX, ry: 5 / scaleY,
          "data-arch-id": item.id, class: "plan-canvas-handle plan-canvas-move",
        }));
      }
      return;
    }
    const opening = this.plan.openings.find((candidate) => candidate.id === this.selection);
    const owner = opening && this.plan.rooms.find((candidate) => candidate.id === opening.room);
    if (owner) {
      layer.append(svgElement(this.document, "line", {
        ...wallLine(owner, opening.side, opening.offset - opening.width / 2, opening.width),
        class: "plan-canvas-wall",
      }));
    }
  }

  previewAt(point, gesture) {
    const command = this.commandAt(point, gesture);
    if (!command || !this.preview) { this.clearPreview(); return; }
    if (command.action === "room" || command.action === "moveRoom" || command.action === "resize") {
      let updated;
      try {
        updated = applyEdit(this.plan, command);
      } catch {
        const bounds = command.action === "room" ? command : command.action === 'resize'
          ? resized(gesture.room, command.side, command.value) : {...gesture.room, x:command.x, y:command.y};
        this.preview.replaceChildren();
        const path = roomPath(bounds);
        if (path) this.preview.append(svgElement(this.document, 'path', {d:path,'fill-rule':'evenodd',class:'plan-canvas-outline plan-canvas-draft'}));
        else this.drawBounds(this.preview, bounds, "plan-canvas-outline plan-canvas-draft");
        this.preview.firstElementChild?.setAttribute("data-invalid", "");
        this.measurement(command.action === "room"
          ? `${bounds.w} × ${bounds.h} mm` : command.action === 'resize'
            ? `${command.value} mm` : `${command.x} mm, ${command.y} mm`);
        return;
      }
      this.preview.replaceChildren();
      for (const room of updated.rooms) {
        const before = this.plan.rooms.find(candidate => candidate.id === room.id);
        if (before === room) continue;
        const path = roomPath(room);
        if (path) this.preview.append(svgElement(this.document, 'path', {d:path,'fill-rule':'evenodd',class:'plan-canvas-outline plan-canvas-draft'}));
        else this.drawBounds(this.preview, room, "plan-canvas-outline plan-canvas-draft");
      }
      this.measurement(command.action === "room"
        ? `${command.w} × ${command.h} mm` : command.action === 'resize'
          ? `${command.value} mm` : `${command.x} mm, ${command.y} mm`);
      return;
    }
    const bounds = command.action === "resize" ? resized(gesture.room, command.side, command.value)
      : command.action === "move" ? {...gesture.item, x: command.x, y: command.y}
      : command.action === "item" ? {...command, ...itemSize(command.kind)}
      : command;
    if (command.action === "item" || command.action === "move") {
      const item = gesture.item;
      const key = item?.id ?? command.kind;
      if (this.furnitureGhost?.key !== key) {
        const group = furniturePreview(this.document, this.svg, this.plan, item?.kind ?? command.kind, item);
        this.furnitureGhost = {key, group};
      }
      const {group} = this.furnitureGhost;
      if (group.parentNode !== this.preview) this.preview.replaceChildren(group);
      group.setAttribute("transform", `translate(${command.x-(item?.x ?? 0)} ${command.y-(item?.y ?? 0)})`);
    } else {
      this.preview.replaceChildren();
      const path = roomPath(bounds);
      if (path) this.preview.append(svgElement(this.document, 'path', {d:path,'fill-rule':'evenodd',class:'plan-canvas-outline plan-canvas-draft'}));
      else this.drawBounds(this.preview, bounds, "plan-canvas-outline plan-canvas-draft");
    }
    const measurement = command.action === "move"
      ? `${bounds.x} mm, ${bounds.y} mm`
      : `${bounds.w} × ${bounds.h} mm`;
    this.measurement(measurement);
  }

  measurement(measurement) {
    if (!this.measure) {
      this.measure = this.document.createElement("p");
      this.measure.className = "plan-canvas-measure";
      this.container.append(this.measure);
    }
    if (this.measure.textContent !== measurement) this.measure.textContent = measurement;
  }

}
