import { fitOpening, itemSize } from './model.js';
import { dragThreshold } from './viewport.js';

const svgNamespace = "http://www.w3.org/2000/svg";
const sides = ["top", "right", "bottom", "left"];
const wallTolerance = 13;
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
.plan-canvas-wall-hover { opacity: .7; }
.plan-canvas-draft {
  stroke-dasharray: 6 4;
  fill: var(--accent);
  fill-opacity: .13;
}
.plan-canvas-handle {
  fill: var(--surface);
  pointer-events: all;
}
.plan-canvas-wall-x { cursor: ew-resize; }
.plan-canvas-wall-y { cursor: ns-resize; }
.plan-canvas-move { cursor: grab; }
.plan-canvas-measure, .plan-canvas-label-editor {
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
.plan-canvas-label-editor {
  transform: translate(-50%, -50%);
  display: flex;
  gap: .25rem;
  padding: .3rem;
  max-width: 100%;
}
.plan-canvas-label-editor input { min-width: 0; font: inherit; }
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
  const horizontal = side === "top" || side === "bottom";
  const x = room.x + (side === "right" ? room.w : 0);
  const y = room.y + (side === "bottom" ? room.h : 0);
  return {x, y, horizontal, length: horizontal ? room.w : room.h};
}

function wallLine(room, side, offset = 0, width) {
  const edge = wall(room, side);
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

export class PlanCanvas {
  constructor(container, {commit, select, notify, viewport}) {
    this.container = container;
    this.document = container.ownerDocument;
    this.commit = commit;
    this.select = select;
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
    container.addEventListener("dblclick", (event) => {
      if (!this.editable || this.tool !== "select" || this.labelEditor ||
        (event.target !== container && !this.svg?.contains(event.target))) return;
      const room = this.roomAt(event, this.worldPoint(event));
      if (room) this.editLabel(room.id);
    }, options);
    container.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && (this.gesture || this.labelEditor)) {
        event.preventDefault();
        event.stopPropagation();
        this.cancel(true);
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
    }
    if (svg !== this.svg || !svg?.contains(this.overlay)) {
      this.overlay?.remove();
      this.overlay = this.preview = this.selectionLayer = null;
    }
    Object.assign(this, {svg, plan, editable, tool, kind, selection, planVersion: nextVersion});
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

  cancel(restoreFocus = false) {
    const gesture = this.gesture;
    this.gesture = null;
    if (gesture && this.container.hasPointerCapture(gesture.pointerId)) {
      this.container.releasePointerCapture(gesture.pointerId);
    }
    this.clearPreview();
    this.closeLabel(restoreFocus);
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
      (point && this.plan.rooms.findLast((room) => includesPoint(room, point)));
  }

  wallAt(point) {
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return null;
    const scaleX = Math.hypot(matrix.a, matrix.b);
    const scaleY = Math.hypot(matrix.c, matrix.d);
    let closest = null;
    for (const room of this.plan.rooms) {
      for (const side of sides) {
        const edge = wall(room, side);
        const along = edge.horizontal ? point.x - edge.x : point.y - edge.y;
        const across = edge.horizontal ? point.y - edge.y : point.x - edge.x;
        const scaleAcross = edge.horizontal ? scaleY : scaleX;
        const scaleAlong = edge.horizontal ? scaleX : scaleY;
        const overflow = Math.max(0, -along, along - edge.length);
        const distance = Math.hypot(across * scaleAcross, overflow * scaleAlong);
        if (distance > wallTolerance || (closest && (distance > closest.distance ||
          (distance === closest.distance && room.id !== this.selection)))) continue;
        closest = {room, side, distance, offset: Math.max(0, Math.min(edge.length, snap(along)))};
      }
    }
    return closest;
  }

  start(event) {
    if (!this.editable || !this.svg || !this.plan || this.gesture || this.labelEditor ||
      !event.isPrimary || event.button !== 0 || !this.svg.contains(event.target)) return;
    const point = this.worldPoint(event);
    if (!point) return;
    const id = this.annotatedId(event);
    const handle = event.target.closest?.("[data-plan-room][data-plan-side]");
    const item = this.plan.items.find((candidate) => candidate.id === id);
    const opening = this.plan.openings.find((candidate) => candidate.id === id);
    let gesture = {pointerId: event.pointerId, point, clientX: event.clientX, clientY: event.clientY};
    if (this.tool === "select") {
      const room = handle && this.plan.rooms.find((candidate) => candidate.id === handle.dataset.planRoom);
      const edge = room ? {room, side: handle.dataset.planSide} : (!item && !opening && this.wallAt(point));
      if (edge) {
        const origin = wall(edge.room, edge.side);
        gesture = {...gesture, ...edge, action: "resize", origin};
      } else if (item) {
        gesture = {...gesture, item, action: "move"};
      } else {
        const selected = opening?.id ?? this.roomAt(event, point)?.id ?? null;
        this.clearPreview();
        this.viewport.startDrag(event, () => this.select(selected));
        return;
      }
    } else if (this.tool === "room") {
      gesture.action = "room";
    } else {
      const action = this.tool === "item" ? "item" : "opening";
      this.clearPreview();
      this.viewport.startDrag(event, () => {
        const command = this.commandAt(point, {action});
        if (command) this.commit(command);
        else if (action === "opening") this.notify("Choose a wall to place the opening.");
      });
      return;
    }
    event.preventDefault();
    this.container.focus({preventScroll: true});
    this.gesture = gesture;
    this.container.setPointerCapture(event.pointerId);
    if (gesture.room || gesture.item) this.select((gesture.room ?? gesture.item).id);
    if (this.gesture === gesture) this.previewAt(point, gesture);
  }

  move(event) {
    if (!this.editable || !this.svg || this.labelEditor || this.viewport.drag) return;
    const gesture = this.gesture;
    if (gesture && gesture.pointerId !== event.pointerId) return;
    const point = this.worldPoint(event);
    if (!point) return;
    if (gesture) {
      if (Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) >= dragThreshold) {
        gesture.dragged = true;
      }
      this.previewAt(point, gesture);
    } else if (this.tool === "item") {
      this.previewAt(point, {action: "item"});
    } else if (this.tool === "door" || this.tool === "window" || this.tool === "opening") {
      this.previewAt(point, {action: "opening"});
    } else if (this.tool === "select") {
      this.clearPreview();
      const id = this.annotatedId(event);
      if (this.plan.items.some((item) => item.id === id) || this.plan.openings.some((opening) => opening.id === id)) return;
      const edge = this.wallAt(point);
      if (edge) {
        this.preview.append(svgElement(this.document, "line", {
          ...wallLine(edge.room, edge.side), class: "plan-canvas-wall plan-canvas-wall-hover",
        }));
      }
    }
  }

  end(event) {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = this.worldPoint(event);
    const dragged = gesture.dragged || Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) >= dragThreshold;
    const command = point ? this.commandAt(point, {...gesture, dragged}) : null;
    this.cancel();
    if (command) this.commit(command);
  }

  commandAt(point, gesture) {
    const {action} = gesture;
    const x = snap(point.x);
    const y = snap(point.y);
    switch (action) {
      case "room": {
        if (!gesture.dragged) return null;
        const bounds = rectangle({x: snap(gesture.point.x), y: snap(gesture.point.y)}, {x, y});
        return {action, ...bounds, floor: this.kind};
      }
      case "item":
        return {action, kind: this.kind, x, y};
      case "move":
        if (!gesture.dragged) return null;
        return {action, id: gesture.item.id,
          x: gesture.item.x + snap(point.x - gesture.point.x),
          y: gesture.item.y + snap(point.y - gesture.point.y)};
      case "resize": {
        if (!gesture.dragged) return null;
        const {origin, room, side} = gesture;
        const value = origin.horizontal
          ? origin.y + point.y - gesture.point.y
          : origin.x + point.x - gesture.point.x;
        return {action, id: room.id, side, value: snap(value)};
      }
      case "opening": {
        const edge = this.wallAt(point);
        if (!edge) return null;
        const type = this.tool;
        const kind = this.kind;
        return {action, type, kind, room: edge.room.id, side: edge.side, offset: edge.offset};
      }
    }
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
      this.drawBounds(layer, room);
      const matrix = this.svg.getScreenCTM();
      const scaleX = matrix ? Math.hypot(matrix.a, matrix.b) : 0;
      const scaleY = matrix ? Math.hypot(matrix.c, matrix.d) : 0;
      for (const side of sides) {
        const edge = wall(room, side);
        const cursor = edge.horizontal ? "plan-canvas-wall-y" : "plan-canvas-wall-x";
        const handle = {"data-plan-room": room.id, "data-plan-side": side};
        if (scaleX && scaleY) {
          const center = {
            x: edge.x + (edge.horizontal ? edge.length / 2 : 0),
            y: edge.y + (edge.horizontal ? 0 : edge.length / 2),
          };
          const blocked = this.plan.openings.some((opening) => {
            const owner = this.plan.rooms.find((candidate) => candidate.id === opening.room);
            if (!owner) return false;
            const line = wallLine(owner, opening.side, opening.offset - opening.width / 2, opening.width);
            return center.x >= line.x1 && center.x <= line.x2 && center.y >= line.y1 && center.y <= line.y2;
          });
          if (blocked) continue;
          layer.append(svgElement(this.document, "ellipse", {
            cx: center.x, cy: center.y,
            rx: 4 / scaleX, ry: 4 / scaleY,
            ...handle, class: `plan-canvas-handle ${cursor}`,
          }));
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
    this.clearPreview();
    const command = this.commandAt(point, gesture);
    if (!command || !this.preview) return;
    if (command.action === "opening") {
      const room = this.plan.rooms.find((candidate) => candidate.id === command.room);
      let placement;
      try { placement = fitOpening(this.plan, command); }
      catch { return; } // A wall too short for this tool has no placement preview.
      this.preview.append(svgElement(this.document, "line", {
        ...wallLine(room, placement.side, placement.offset - placement.width/2, placement.width),
        class: "plan-canvas-wall",
      }));
      return;
    }
    const bounds = command.action === "resize" ? resized(gesture.room, command.side, command.value)
      : command.action === "move" ? {...gesture.item, x: command.x, y: command.y}
      : command.action === "item" ? {...command, ...itemSize(command.kind)}
      : command;
    this.drawBounds(this.preview, bounds, "plan-canvas-outline plan-canvas-draft");
    this.measure = this.document.createElement("p");
    this.measure.className = "plan-canvas-measure";
    this.measure.textContent = command.action === "move"
      ? `${bounds.x} mm, ${bounds.y} mm`
      : `${bounds.w} × ${bounds.h} mm`;
    this.container.append(this.measure);
  }

  editLabel(id) {
    const room = this.plan?.rooms.find((candidate) => candidate.id === id);
    const matrix = this.svg?.getScreenCTM();
    if (!this.editable || !room || !matrix) return false;
    this.cancel();
    this.select(id);
    const label = [...this.svg.querySelectorAll("text[data-arch-id]")]
      .find((node) => node.getAttribute("data-arch-id") === id && node.textContent === room.label);
    const client = label?.getBoundingClientRect();
    const center = client ? new DOMPoint(client.x + client.width / 2, client.y + client.height / 2)
      : new DOMPoint(room.x + room.w / 2, room.y + room.h / 2).matrixTransform(matrix);
    const bounds = this.container.getBoundingClientRect();
    const form = this.document.createElement("div");
    form.className = "plan-canvas-label-editor";
    form.style.left = `${center.x - bounds.x + this.container.scrollLeft - this.container.clientLeft}px`;
    form.style.top = `${center.y - bounds.y + this.container.scrollTop - this.container.clientTop}px`;
    const input = this.document.createElement("input");
    input.type = "text";
    input.value = room.label;
    input.setAttribute("aria-label", "Room label");
    const save = this.document.createElement("button");
    save.type = "button";
    save.textContent = "Save";
    const cancel = this.document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    const lastFocus = this.container.getRootNode().activeElement;
    this.labelEditor = {form, lastFocus};
    form.append(input, save, cancel);
    const saveLabel = () => {
      if (input.value !== room.label && !this.commit({action: "rename", id, label: input.value})) return;
      this.closeLabel();
      this.restoreFocus(lastFocus);
    };
    save.addEventListener("click", saveLabel);
    // The editor iframe permits widget controls but blocks native form submission.
    form.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.closeLabel(true);
      } else if (event.target === input && event.key === "Enter") {
        event.preventDefault();
        saveLabel();
      }
    });
    form.addEventListener("beforeinput", (event) => event.stopPropagation());
    form.addEventListener("input", (event) => event.stopPropagation());
    cancel.addEventListener("click", () => this.closeLabel(true));
    this.container.append(form);
    const editorWidth = form.getBoundingClientRect().width;
    if (editorWidth) {
      const availableWidth = this.container.clientWidth;
      const position = center.x - bounds.x - this.container.clientLeft;
      const left = Math.max(editorWidth / 2, Math.min(availableWidth - editorWidth / 2, position));
      form.style.left = `${left + this.container.scrollLeft}px`;
    }
    input.focus({preventScroll: true});
    input.select();
    return true;
  }

  closeLabel(restoreFocus) {
    if (!this.labelEditor) return;
    const {form, lastFocus} = this.labelEditor;
    this.labelEditor = null;
    form.remove();
    if (restoreFocus) this.restoreFocus(lastFocus);
  }

  restoreFocus(previous) {
    const target = previous?.isConnected && previous !== this.document.body ? previous : this.container;
    target.focus({preventScroll: true});
  }
}
