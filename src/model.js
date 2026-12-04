const footprints = {
  sofa: [2100, 900],
  armchair: [850, 850],
  table: [1400, 800],
  coffee_table: [1000, 500],
  chair: [450, 450],
  bed: [1500, 2000],
  wardrobe: [1600, 600],
  desk: [1200, 600],
  bookshelf: [900, 350],
  counter: [1200, 600],
  fridge: [650, 650],
  stove: [600, 650],
  kitchen_sink: [850, 600],
  shower: [900, 900],
  basin: [560, 450],
  wc: [400, 650],
  rug: [2200, 1600],
};

const openingWidths = {
  door: { hinged: 900, sliding: 1400, barn: 1000, bifold: 1000, pocket: 900, garage: 2400, double: 1600, glazed_sliding: 1800 },
  window: { fixed: 1200, casement: 1200, tilt: 800, tilt_turn: 1000, sliding: 1500 },
  opening: { opening: 1000 },
};

export const ITEMS = Object.freeze(Object.keys(footprints));
export function itemSize(kind) {
  const [w, h] = footprints[kind];
  return {w, h};
}

export const FLOORS = Object.freeze(["timber", "tile", "carpeting", "stone", "paving", "deck", "concrete"]);
export const DOORS = Object.freeze(Object.keys(openingWidths.door));
export const WINDOWS = Object.freeze(Object.keys(openingWidths.window));

const doorOptions = {
  hinged: ["hinge", "swing"],
  sliding: ["slide"],
  barn: ["swing", "slide"],
  bifold: ["swing", "slide"],
  pocket: ["slide"],
  garage: [],
  double: ["swing"],
  glazed_sliding: ["slide"],
};
const optionalOpeningKeys = ["hinge", "swing", "slide"];

export function openingOptions(type, kind) {
  if (type === "door" && Object.hasOwn(doorOptions, kind)) return [...doorOptions[kind]];
  if (type === "window" && ["casement", "tilt_turn"].includes(kind)) return ["hinge"];
  return [];
}

function validateOpeningOption(key, value, supported) {
  if (!supported.includes(key)) throw new Error(`The selected opening style does not support ${key}.`);
  const choices = key === "swing" ? ["in", "out"] : ["left", "right"];
  if (!choices.includes(value)) throw new Error(`Choose ${choices.join(" or ")} for ${key}.`);
}

export function defaultPlan() {
  return {rooms: [], items: [], openings: []};
}

export function studioPlan() {
  const rooms = [
    { id: "room_1", x: 0, y: 0, w: 4800, h: 5300, label: "Living / Kitchen", floor: "timber" },
    { id: "room_2", x: 4800, y: 0, w: 3200, h: 3100, label: "Bedroom", floor: "carpeting" },
    { id: "room_3", x: 4800, y: 3100, w: 3200, h: 2200, label: "Bath", floor: "tile" },
  ];
  const items = [
    ["rug", 850, 1120], ["sofa", 900, 310], ["coffee_table", 1450, 1400],
    ["armchair", 350, 1900], ["table", 1700, 3950], ["chair", 1900, 3450], ["chair", 2720, 3450],
    ["counter", 145, 4540, 650, 540, 270], ["kitchen_sink", 145, 3690, 650, 800, 270], ["stove", 145, 3000, 650, 650, 270],
    ["bed", 6350, 300], ["wardrobe", 4990, 250, 1250, 600],
    ["shower", 6900, 3270], ["basin", 7300, 4510, 560, 450, 90], ["wc", 6670, 4500, 400, 650, 180],
  ].map(([kind, x, y, w = footprints[kind][0], h = footprints[kind][1], rotation = 0], i) => ({
    id: `item_${i + 1}`, kind, x, y, w, h, rotation,
  }));
  const openings = [
    ["door", "hinged", "room_1", "bottom", 3430, 900],
    ["door", "hinged", "room_2", "left", 1970, 850],
    ["door", "sliding", "room_3", "left", 590, 900],
    ["window", "casement", "room_1", "top", 900, 2100],
    ["window", "fixed", "room_1", "left", 450, 1300],
    ["window", "casement", "room_2", "right", 540, 1600],
    ["window", "tilt", "room_3", "bottom", 1420, 800],
  ].map(([type, kind, room, side, start, width], i) => ({ id: `gap_${i + 1}`, type, kind, room, side, offset: start + width / 2, width }));
  return { rooms, items, openings };
}

const sides = ["top", "bottom", "left", "right"];
const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" };
const overlap = (aStart, aEnd, bStart, bEnd) => Math.min(aEnd, bEnd) > Math.max(aStart, bStart);
const endClearance = 100;
const minimumRoom = 600;

function edge(room, side) {
  switch (side) {
    case "top": return { axis: "h", line: room.y, start: room.x, end: room.x + room.w };
    case "bottom": return { axis: "h", line: room.y + room.h, start: room.x, end: room.x + room.w };
    case "left": return { axis: "v", line: room.x, start: room.y, end: room.y + room.h };
    case "right": return { axis: "v", line: room.x + room.w, start: room.y, end: room.y + room.h };
  }
}

function sameLine(a, b) {
  return a.axis === b.axis && a.line === b.line;
}

function wallsFor(rooms) {
  const lines = new Map();
  for (const room of rooms) {
    for (const side of sides) {
      const e = edge(room, side);
      const key = `${e.axis}:${e.line}`;
      const line = lines.get(key) ?? [];
      line.push(e);
      lines.set(key, line);
    }
  }
  const walls = [];
  for (const edges of lines.values()) {
    const points = [...new Set(edges.flatMap(e => [e.start, e.end]))].sort((a, b) => a - b);
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1];
      const end = points[i];
      const count = edges.filter(e => e.start <= start && end <= e.end).length;
      if (count) walls.push({ ...edges[0], start, end, shared: count > 1, id: `wall_${walls.length + 1}` });
    }
  }
  return walls;
}

function openingSpan(rooms, opening) {
  const room = rooms.find(r => r.id === opening.room);
  if (!room || !sides.includes(opening.side)) throw new Error("Choose a room wall for the opening.");
  const e = edge(room, opening.side);
  const center = e.start + opening.offset;
  return { ...e, start: center - opening.width / 2, end: center + opening.width / 2 };
}

function hostsOpening(wall, span) {
  return sameLine(wall, span) && wall.start + endClearance <= span.start && span.end <= wall.end - endClearance;
}

function dimensionsValid(shape) {
  return [shape.x, shape.y, shape.w, shape.h].every(Number.isSafeInteger) && shape.w > 0 && shape.h > 0 &&
    Number.isSafeInteger(shape.x + shape.w) && Number.isSafeInteger(shape.y + shape.h);
}

function validate(plan, walls = wallsFor(plan.rooms)) {
  if (plan.title !== undefined && (typeof plan.title !== "string" || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(plan.title))) {
    throw new Error("The plan name contains unsupported characters.");
  }
  const ids = new Set(walls.map(wall => wall.id));
  for (const entry of [...plan.rooms, ...plan.items, ...plan.openings]) {
    if (typeof entry.id !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.id) || ids.has(entry.id)) {
      throw new Error("Each plan element needs a unique identifier.");
    }
    ids.add(entry.id);
  }

  for (const [i, room] of plan.rooms.entries()) {
    if (!dimensionsValid(room) || room.w < minimumRoom || room.h < minimumRoom) {
      throw new Error("Rooms must be at least 600 mm wide and tall.");
    }
    if (!FLOORS.includes(room.floor)) throw new Error("Choose a floor finish.");
    if (typeof room.label !== "string" || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(room.label)) {
      throw new Error("The room name contains unsupported characters.");
    }
    if (plan.rooms.slice(0, i).some(other =>
      overlap(room.x, room.x + room.w, other.x, other.x + other.w) &&
      overlap(room.y, room.y + room.h, other.y, other.y + other.h))) {
      throw new Error("Rooms cannot overlap.");
    }
  }

  for (const item of plan.items) {
    if (!dimensionsValid(item) || !ITEMS.includes(item.kind) || ![0, 90, 180, 270].includes(item.rotation)) {
      throw new Error("This furnishing has invalid dimensions, category, or rotation.");
    }
  }

  const spans = [];
  for (const opening of plan.openings) {
    if (defaultWidth(opening.type, opening.kind) === undefined || !Number.isSafeInteger(opening.offset) ||
        !Number.isSafeInteger(opening.width) || opening.width < 300) {
      throw new Error("Choose an opening type and a width of at least 300 mm.");
    }
    const supported = openingOptions(opening.type, opening.kind);
    for (const key of optionalOpeningKeys) {
      if (opening[key] !== undefined) validateOpeningOption(key, opening[key], supported);
    }
    const span = openingSpan(plan.rooms, opening);
    const roomEdge = edge(plan.rooms.find(room => room.id === opening.room), opening.side);
    if (!hostsOpening(roomEdge, span) || !walls.some(wall => hostsOpening(wall, span))) {
      throw new Error("The opening must fit on one wall segment, with 100 mm clearance at each end.");
    }
    if (spans.some(other => sameLine(other, span) && overlap(span.start, span.end, other.start, other.end))) {
      throw new Error("Openings cannot overlap.");
    }
    spans.push(span);
  }
  return plan;
}

function quoteLabel(label) {
  const escaped = label.replace(/[\\"{}\n]/g, character => character === "\n" ? "\\n" : `\\${character}`);
  // Preserve the text when ArchLang is serialized inside an HTML script data block.
  return `"${escaped.replace(/<(?=\/?script|!--)/gi, "<\\")}"`;
}

export function encodePlan(plan) {
  const walls = wallsFor(plan.rooms);
  validate(plan, walls);
  // Old drawings used this exact name for every untitled plan. Distinguish an
  // author explicitly choosing the same name without changing existing drawings.
  const named = plan.title === "Floor Plan" ? " # explicit title" : "";
  const source = [`plan ${quoteLabel(plan.title ?? "Floor Plan")} {${named}`, "  units mm", "  grid 1", "  theme rendered", "  dims auto overall"];
  for (const wall of walls) {
    const point = coordinate => wall.axis === "h" ? `(${coordinate},${wall.line})` : `(${wall.line},${coordinate})`;
    const style = wall.shared ? "partition thickness 100" : "exterior thickness 160";
    source.push(`  wall id=${wall.id} ${style} { ${point(wall.start)} ${point(wall.end)} }`);
  }
  for (const { id, x, y, w, h, label, floor } of plan.rooms) {
    source.push(`  room id=${id} at (${x},${y}) size ${w}x${h} label ${quoteLabel(label)} floor ${floor}`);
  }
  for (const opening of plan.openings) {
    const span = openingSpan(plan.rooms, opening);
    const wall = walls.find(candidate => hostsOpening(candidate, span));
    const { id, type, kind, width, room, side } = opening;
    const variant = type === "opening" ? "" : ` ${kind}`;
    const center = span.start - wall.start + width / 2;
    const { hinge, swing, slide } = opening;
    const hingeClause = hinge ? ` hinge ${hinge}` : "";
    const implicitSwing = type === "door" && ["hinged", "double"].includes(kind) ? ` swing into ${room}` : "";
    const swingClause = swing ? ` swing ${swing}` : implicitSwing;
    const slideClause = slide ? ` slide ${slide}` : "";
    source.push(`  ${type} id=${id}${variant} on ${wall.id} at ${center} width ${width}${hingeClause}${swingClause}${slideClause} # ${room}.${side}`);
  }
  for (const { id, kind, x, y, w, h, rotation } of plan.items) {
    source.push(`  furniture id=${id} ${kind} at (${x},${y}) size ${w}x${h} rotate ${rotation}`);
  }
  return [...source, "}", ""].join("\n");
}

const roomStatement = /^room id=(\w+) at \((-?\d+),(-?\d+)\) size (\d+)x(\d+) label "((?:[^"\\]|\\["\\n/!sS{}])*)" floor (\w+)$/;
const planStatement = /^plan "((?:[^"\\]|\\["\\n/!sS{}])*)" \{( # explicit title)?$/;
const openingStatement = /^(door|window|opening) id=(\w+)(?: (\w+))? on (wall_\d+) at (\d+(?:\.5)?) width (\d+)(?: hinge (left|right))?(?: swing (?:(in|out)|into \w+))?(?: slide (left|right))? # (\w+)\.(top|bottom|left|right)$/;
const itemStatement = /^furniture id=(\w+) (\w+) at \((-?\d+),(-?\d+)\) size (\d+)x(\d+) rotate (\d+)$/;
const normalizeSource = source => source.trim().split(/\r?\n/).map(line => line.trim());

export function decodePlan(source) {
  const lines = normalizeSource(source);
  const header = lines[0]?.match(planStatement);
  if (!header) return null;
  const plan = { rooms: [], items: [], openings: [] };
  const title = header[1].replace(/\\(["\\n/!sS{}])/g, (_, character) => character === "n" ? "\n" : character);
  if (title !== "Floor Plan" || header[2]) plan.title = title;
  for (const line of lines) {
    const roomMatch = line.match(roomStatement);
    const itemMatch = line.match(itemStatement);
    if (roomMatch) {
      const [, id, x, y, w, h, label, floor] = roomMatch;
      const decodedLabel = label.replace(/\\(["\\n/!sS{}])/g, (_, character) => character === "n" ? "\n" : character);
      plan.rooms.push({ id, x: +x, y: +y, w: +w, h: +h, label: decodedLabel, floor });
    } else if (itemMatch) {
      const [, id, kind, x, y, w, h, rotation] = itemMatch;
      plan.items.push({ id, kind, x: +x, y: +y, w: +w, h: +h, rotation: +rotation });
    }
  }

  const walls = wallsFor(plan.rooms);
  for (const line of lines) {
    const openingMatch = line.match(openingStatement);
    if (!openingMatch) continue;
    const [, type, id, kind, wallId, center, width, hinge, swing, slide, roomId, side] = openingMatch;
    const wall = walls.find(candidate => candidate.id === wallId);
    const room = plan.rooms.find(candidate => candidate.id === roomId);
    if (!wall || !room) return null;
    const offset = wall.start + Number(center) - edge(room, side).start;
    const opening = { id, type, kind: kind ?? "opening", room: roomId, side, offset, width: +width };
    for (const [key, value] of Object.entries({ hinge, swing, slide })) {
      if (value) opening[key] = value;
    }
    plan.openings.push(opening);
  }

  // Every statement must be reproducible so editing cannot erase unsupported source.
  try {
    return normalizeSource(encodePlan(plan)).join("\n") === lines.join("\n") ? plan : null;
  } catch {
    return null;
  }
}

function defaultWidth(type, kind) {
  const widths = Object.hasOwn(openingWidths, type) ? openingWidths[type] : undefined;
  return widths && Object.hasOwn(widths, kind) ? widths[kind] : undefined;
}

function nextId(plan, prefix) {
  const ids = new Set([...plan.rooms, ...plan.items, ...plan.openings].map(entry => entry.id));
  let i = 1;
  while (ids.has(`${prefix}_${i}`)) i++;
  return `${prefix}_${i}`;
}

function replaceById(list, id, update) {
  if (!list.some(entry => entry.id === id)) throw new Error("This plan element no longer exists.");
  return list.map(entry => entry.id === id ? update(entry) : entry);
}

export function fitOpening(plan, command) {
  const { type, kind = type, room: roomId, side, offset } = command;
  const room = plan.rooms.find(entry => entry.id === roomId);
  const preferredWidth = defaultWidth(type, kind);
  if (!room || !sides.includes(side) || preferredWidth === undefined || !Number.isFinite(offset)) {
    throw new Error("Choose a room wall and an opening style.");
  }

  const roomEdge = edge(room, side);
  const target = roomEdge.start + offset;
  const walls = wallsFor(plan.rooms).filter(wall => sameLine(wall, roomEdge) && wall.start <= target &&
    target <= wall.end && roomEdge.start <= wall.start && wall.end <= roomEdge.end);
  const occupied = plan.openings.map(opening => openingSpan(plan.rooms, opening))
    .filter(span => sameLine(span, roomEdge)).sort((a, b) => a.start - b.start);
  const choices = [];
  for (const wall of walls) {
    const end = wall.end - endClearance;
    let start = wall.start + endClearance;
    for (const span of [...occupied, { start: end, end }]) {
      const stop = Math.min(end, span.start);
      const available = stop - start;
      const width = Math.min(preferredWidth, Math.floor(available / 2) * 2);
      if (width >= 300) {
        const lower = Math.ceil(start + width / 2);
        const upper = Math.floor(stop - width / 2);
        const center = Math.max(lower, Math.min(upper, Math.round(target)));
        if (lower <= upper) choices.push({ center, width });
      }
      start = Math.max(start, span.end);
      if (start >= end) break;
    }
  }

  // Keep the selected width when there is space, and place the center nearest the pointer.
  choices.sort((a, b) => b.width - a.width || Math.abs(a.center - target) - Math.abs(b.center - target));
  const choice = choices[0];
  if (!choice) throw new Error("There is no space for another opening on that wall.");
  return {
    id: nextId(plan, "gap"), room: roomId, side, type, kind, offset: choice.center - roomEdge.start, width: choice.width,
  };
}

function changeOpening(opening, command) {
  const type = command.type ?? opening.type;
  if (!Object.hasOwn(openingWidths, type)) throw new Error("Choose an opening type and a width of at least 300 mm.");
  const typeDefault = { door: "hinged", window: "fixed", opening: "opening" }[type];
  const requestedKind = command.kind ?? opening.kind;
  const kind = command.kind === undefined && defaultWidth(type, requestedKind) === undefined
    ? typeDefault
    : requestedKind;
  const { offset = opening.offset, width = opening.width } = command;
  const next = { ...opening, type, kind, offset, width };
  const supported = openingOptions(next.type, kind);
  for (const key of optionalOpeningKeys) {
    const value = command[key];
    if (value === null || !supported.includes(key)) delete next[key];
    if (value !== undefined && value !== null) {
      validateOpeningOption(key, value, supported);
      next[key] = value;
    }
  }
  return next;
}

function rotateItem(item) {
  // ArchLang takes the placed footprint and rotates the symbol inside it.
  const shift = Math.trunc((item.w - item.h) / 2);
  return { ...item, x: item.x + shift, y: item.y - shift, w: item.h, h: item.w, rotation: (item.rotation + 90) % 360 };
}

function resizeRoom(plan, { id, side, value }) {
  const original = plan.rooms.find(room => room.id === id);
  if (!original || !sides.includes(side) || !Number.isSafeInteger(value)) {
    throw new Error("Choose a room wall to resize.");
  }

  // A wall shared along part of its run also moves touching rooms on the opposite side.
  const related = [{ room: original, side, edge: edge(original, side) }];
  const moved = new Map([[id, side]]);
  for (const current of related) {
    for (const room of plan.rooms) {
      if (moved.has(room.id)) continue;
      const neighborSide = opposite[current.side];
      const neighbor = edge(room, neighborSide);
      if (sameLine(current.edge, neighbor) && overlap(current.edge.start, current.edge.end, neighbor.start, neighbor.end)) {
        related.push({ room, side: neighborSide, edge: neighbor });
        moved.set(room.id, neighborSide);
      }
    }
  }

  const rooms = plan.rooms.map(room => {
    switch (moved.get(room.id)) {
      case "top": return { ...room, y: value, h: room.y + room.h - value };
      case "bottom": return { ...room, h: value - room.y };
      case "left": return { ...room, x: value, w: room.x + room.w - value };
      case "right": return { ...room, w: value - room.x };
      default: return room;
    }
  });

  const openings = plan.openings.map(opening => {
    if (!moved.has(opening.room)) return opening;
    const before = edge(plan.rooms.find(room => room.id === opening.room), opening.side);
    const after = edge(rooms.find(room => room.id === opening.room), opening.side);
    return { ...opening, offset: opening.offset + before.start - after.start };
  });
  return { ...plan, rooms, openings };
}

// Keep the rectangular drawing model. Both cuts cover exactly the remaining
// floor. Prefer fewer pieces, then the shorter length of new partitions.
function remainingFloor(room, placed) {
  const right = room.x + room.w, bottom = room.y + room.h;
  const x = Math.max(room.x, placed.x), y = Math.max(room.y, placed.y);
  const r = Math.min(right, placed.x + placed.w), b = Math.min(bottom, placed.y + placed.h);
  if (x >= r || y >= b) return [room];
  const rect = (x, y, r, b) => ({x, y, w:r-x, h:b-y});
  const cuts = [
    [rect(room.x,room.y,right,y), rect(room.x,b,right,bottom), rect(room.x,y,x,b), rect(r,y,right,b)],
    [rect(room.x,room.y,x,bottom), rect(r,room.y,right,bottom), rect(x,room.y,r,y), rect(x,b,r,bottom)],
  ].map(cut => cut.filter(piece => piece.w > 0 && piece.h > 0))
    .filter(cut => cut.every(piece => piece.w >= minimumRoom && piece.h >= minimumRoom));
  if (!cuts.length) throw new Error("This placement would leave a room narrower than 600 mm. Place it closer to the edge or leave more space.");
  const perimeter = cut => cut.reduce((n, p) => n + p.w + p.h, 0);
  cuts.sort((a,b) => a.length - b.length || perimeter(a) - perimeter(b));
  return cuts[0].sort((a,b) => b.w*b.h - a.w*a.h || a.y-b.y || a.x-b.x);
}

function placeRoom(plan, placed, original = null) {
  const {id, x, y} = placed;
  if (!dimensionsValid(placed)) throw new Error("Choose a valid room position.");
  if (placed.w < minimumRoom || placed.h < minimumRoom) throw new Error("Rooms must be at least 600 mm wide and tall.");
  if (original && x === original.x && y === original.y) return plan;

  const ids = new Set([...plan.rooms, ...plan.items, ...plan.openings].map(entry => entry.id));
  ids.add(id);
  let next = 1;
  const allocate = () => {
    while (ids.has(`room_${next}`)) next++;
    const id = `room_${next++}`;
    ids.add(id);
    return id;
  };
  const pieces = new Map();
  for (const room of plan.rooms) {
    if (room.id === id) { pieces.set(id,[placed]); continue; }
    const rest = remainingFloor(room, placed);
    pieces.set(room.id, rest.map((shape,i) => shape === room ? room : i === 0 ? {...room, ...shape}
      : {...room, ...shape, id:allocate(), label:`${room.label || 'Room'} ${i+1}`}));
  }
  const rooms = [...pieces.values()].flat();
  if (!original) rooms.push(placed);
  const dx = original ? x-original.x : 0, dy = original ? y-original.y : 0;
  const items = !original ? plan.items : plan.items.map(item => {
    const cx = item.x + item.w/2, cy = item.y + item.h/2;
    return original.x <= cx && cx < original.x+original.w && original.y <= cy && cy < original.y+original.h
      ? {...item, x:item.x+dx, y:item.y+dy} : item;
  });

  const walls = wallsFor(rooms);
  const openings = [];
  for (const opening of plan.openings) {
    const span = openingSpan(plan.rooms, opening);
    if (opening.room === id) {
      const along = span.axis === 'h' ? dx : dy;
      span.line += span.axis === 'h' ? dy : dx;
      span.start += along;
      span.end += along;
    }
    // Keep an intact fitting at its intended position. A cut through the
    // fitting, or removal of its wall, removes it together with that wall.
    if (!walls.some(wall => hostsOpening(wall,span))) continue;
    const side = opening.side;
    const heirs = pieces.get(opening.room);
    let owner = heirs.find(room => hostsOpening(edge(room,side),span));
    if (!owner) owner = rooms.find(room => hostsOpening(edge(room,side),span));
    const newSide = owner ? side : opposite[side];
    if (!owner) owner = rooms.find(room => hostsOpening(edge(room,newSide),span));
    if (!owner) continue;
    const next = {...opening, room:owner.id, side:newSide,
      offset:(span.start + span.end)/2 - edge(owner,newSide).start};
    // A fitted door stays on its original swing side if its owner changes sides.
    if (side !== newSide && openingOptions(opening.type,opening.kind).includes('swing')) {
      next.swing = opening.swing === 'out' ? 'in' : 'out';
    }
    openings.push(next);
  }
  return {...plan, rooms, items, openings};
}

export function applyEdit(plan, command) {
  const { action, id, x, y } = command;
  let updated;
  switch (action) {
    case "room": {
      const { w, h, floor = FLOORS[0] } = command;
      const room = { id: nextId(plan, "room"), x, y, w, h, label: `Room ${plan.rooms.length + 1}`, floor };
      updated = placeRoom(plan, room);
      break;
    }
    case "resize":
      updated = resizeRoom(plan, command);
      break;
    case "moveRoom": {
      const original = plan.rooms.find(room => room.id === id);
      if (!original) throw new Error("This room no longer exists.");
      updated = placeRoom(plan, {...original, x, y}, original);
      break;
    }
    case "rename":
      updated = { ...plan, rooms: replaceById(plan.rooms, id, room => ({ ...room, label: command.label })) };
      break;
    case "title":
      updated = { ...plan, title: command.title };
      if (command.title === "") delete updated.title;
      break;
    case "floor":
      updated = { ...plan, rooms: replaceById(plan.rooms, id, room => ({ ...room, floor: command.floor })) };
      break;
    case "item": {
      if (!ITEMS.includes(command.kind)) throw new Error("Choose a furniture category.");
      const item = { id: nextId(plan, "item"), kind: command.kind, x, y, ...itemSize(command.kind), rotation: 0 };
      updated = { ...plan, items: [...plan.items, item] };
      break;
    }
    case "move":
      updated = { ...plan, items: replaceById(plan.items, id, item => ({ ...item, x, y })) };
      break;
    case "rotate":
      updated = { ...plan, items: replaceById(plan.items, id, rotateItem) };
      break;
    case "opening":
      updated = { ...plan, openings: [...plan.openings, fitOpening(plan, command)] };
      break;
    case "changeOpening":
      updated = { ...plan, openings: replaceById(plan.openings, id, opening => changeOpening(opening, command)) };
      break;
    case "delete":
      updated = {
        ...plan,
        rooms: plan.rooms.filter(room => room.id !== id),
        items: plan.items.filter(item => item.id !== id),
        openings: plan.openings.filter(opening => opening.id !== id && opening.room !== id),
      };
      break;
    default:
      throw new Error("Unknown floor plan edit.");
  }
  return validate(updated);
}
