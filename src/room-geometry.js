const cardinalSides = ["top", "bottom", "left", "right"];

export function roomRings({x, y, w, h, rings}) {
  return rings ?? [[[x,y], [x+w,y], [x+w,y+h], [x,y+h]]];
}

function signedArea(ring) {
  const [x0,y0] = ring[0];
  return ring.reduce((area, [x,y], index) => {
    const [nextX,nextY] = ring[(index+1) % ring.length];
    return area + (x-x0)*(nextY-y0) - (nextX-x0)*(y-y0);
  }, 0) / 2;
}

export function roomArea(room) {
  return room.rings ? room.rings.reduce((area,ring) => area + signedArea(ring), 0) : room.w*room.h;
}

export function roomContains(room, {x,y}) {
  if (x < room.x || x >= room.x+room.w || y < room.y || y >= room.y+room.h) return false;
  if (!room.rings) return true;
  let inside = false;
  for (const ring of room.rings) {
    for (let i = 0; i < ring.length; i++) {
      const [a,top] = ring[i], [b,bottom] = ring[(i+1) % ring.length];
      if (a === b && x < a && (top > y) !== (bottom > y)) inside = !inside;
    }
  }
  return inside;
}

export function roomEdges(room) {
  const edges = [];
  for (const [ringIndex,ring] of roomRings(room).entries()) {
    for (const [index,[x,y]] of ring.entries()) {
      const [nextX,nextY] = ring[(index+1) % ring.length];
      const horizontal = y === nextY;
      const facing = horizontal ? nextX > x ? "top" : "bottom" : nextY > y ? "right" : "left";
      edges.push({
        side: room.rings ? "edge_" + edges.length : facing,
        facing, ringIndex, index, axis: horizontal ? "h" : "v",
        line: horizontal ? y : x,
        start: horizontal ? Math.min(x,nextX) : Math.min(y,nextY),
        end: horizontal ? Math.max(x,nextX) : Math.max(y,nextY)
      });
    }
  }
  return room.rings ? edges : cardinalSides.map(side => edges.find(edge => edge.side === side));
}

const ordered = values => [...new Set(values)].sort((a,b) => a-b);
const key = (x,y) => x + "," + y;

function roomGrid(room, other) {
  const points = [...roomRings(room), ...(other ? roomRings(other) : [])].flat();
  const xs = ordered(points.map(point => point[0]));
  const ys = ordered(points.map(point => point[1]));
  const cells = new Map();
  let intersection = false;
  for (let row = 0; row < ys.length-1; row++) {
    for (let col = 0; col < xs.length-1; col++) {
      // At the lower-coordinate corner, half-open containment reads the cell
      // to the right and below it without rounding large integer coordinates.
      const point = {x:xs[col], y:ys[row]};
      if (!roomContains(room,point)) continue;
      if (other && roomContains(other,point)) { intersection = true; continue; }
      cells.set(key(col,row),[col,row]);
    }
  }
  return {xs, ys, cells, intersection};
}

function canonicalRing(points) {
  const ring = points.filter(([x,y],i) => {
    const [px,py] = points[(i+points.length-1) % points.length];
    const [nx,ny] = points[(i+1) % points.length];
    return (x !== px || x !== nx) && (y !== py || y !== ny);
  });
  const start = ring.reduce((best,[x,y],i) =>
    y < ring[best][1] || (y === ring[best][1] && x < ring[best][0]) ? i : best, 0);
  return [...ring.slice(start), ...ring.slice(0,start)];
}

const neighbours = [[0,-1], [1,0], [0,1], [-1,0]];
function traceRings(component, xs, ys) {
  const boundary = new Map();
  for (const [col,row] of component.values()) {
    const corners = [[col,row], [col+1,row], [col+1,row+1], [col,row+1]];
    for (const [dir,[dx,dy]] of neighbours.entries()) {
      if (component.has(key(col+dx,row+dy))) continue;
      const start = key(...corners[dir]), end = key(...corners[(dir+1) % 4]);
      const edges = boundary.get(start) ?? new Map();
      edges.set(dir,{point:corners[dir],end});
      boundary.set(start,edges);
    }
  }
  const rings = [];
  while (boundary.size) {
    const [start,edges] = boundary.entries().next().value;
    let at = start, dir = edges.keys().next().value;
    const ring = [];
    do {
      const next = boundary.get(at);
      const {point:[col,row],end} = next.get(dir);
      ring.push([xs[col],ys[row]]);
      next.delete(dir);
      if (!next.size) boundary.delete(at);
      at = end;
      const outgoing = boundary.get(at);
      // A concave corner can touch another boundary at a vertex. Follow
      // the filled cells on the right, with edge contact as connectivity.
      dir = [(dir+1)%4, dir, (dir+3)%4].find(turn => outgoing?.has(turn));
    } while (at !== start);
    rings.push(canonicalRing(ring));
  }
  return rings.sort((a,b) => signedArea(b)-signedArea(a) || a[0][1]-b[0][1] || a[0][0]-b[0][0]);
}

function shapeFromRings(rings) {
  const xs = rings[0].map(point => point[0]), ys = rings[0].map(point => point[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const shape = {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
  if (rings.length > 1 || rings[0].length !== 4) shape.rings = rings;
  return shape;
}

export function roomsOverlap(a,b) {
  const boundsOverlap = Math.max(a.x,b.x) < Math.min(a.x+a.w,b.x+b.w) &&
    Math.max(a.y,b.y) < Math.min(a.y+a.h,b.y+b.h);
  return boundsOverlap && (!a.rings && !b.rings || roomGrid(a,b).intersection);
}

export function remainingFloor(room, placed) {
  if (!roomsOverlap(room,placed)) return [room];
  const {xs,ys,cells} = roomGrid(room,placed);
  const rooms = [];
  while (cells.size) {
    const [first,point] = cells.entries().next().value;
    const component = new Map([[first,point]]);
    const queue = [point];
    cells.delete(first);
    for (const [col,row] of queue) {
      for (const [dx,dy] of neighbours) {
        const name = key(col+dx,row+dy);
        const neighbour = cells.get(name);
        if (!neighbour) continue;
        cells.delete(name);
        component.set(name,neighbour);
        queue.push(neighbour);
      }
    }
    const {rings:oldRings, ...metadata} = room;
    rooms.push({...metadata,...shapeFromRings(traceRings(component,xs,ys))});
  }
  return rooms.sort((a,b) => roomArea(b)-roomArea(a) || a.y-b.y || a.x-b.x);
}

export function polygonRoom(metadata, rings) {
  return {...metadata,...shapeFromRings(rings)};
}

export function translatedRoom(room, x, y) {
  if (!room.rings) return {...room,x,y};
  const dx = x-room.x, dy = y-room.y;
  return {...room,x,y,rings:room.rings.map(ring => ring.map(([x,y]) => [x+dx,y+dy]))};
}

// ArchLang has no room with holes. Merge adjacent grid cells into rectangular
// floor tiles for rendering that case. These do not define room boundaries.
export function roomTiles(room) {
  const {xs,ys,cells} = roomGrid(room);
  const tiles = [];
  let previous = new Map();
  for (let row = 0; row < ys.length-1; row++) {
    const current = new Map();
    for (let col = 0; col < xs.length-1;) {
      const first = col++;
      if (!cells.has(key(first,row))) continue;
      while (cells.has(key(col,row))) col++;
      const span = key(first,col);
      const old = previous.get(span);
      if (old) old.h = ys[row+1] - old.y;
      const tile = old ?? {x:xs[first],y:ys[row],w:xs[col]-xs[first],h:ys[row+1]-ys[row]};
      if (!old) tiles.push(tile);
      current.set(span,tile);
    }
    previous = current;
  }
  return tiles.sort((a,b) => roomArea(b)-roomArea(a));
}

export function needsRoomTiles(room) {
  return room.rings && (room.rings.length > 1 ||
    new Set(room.rings[0].map(point => key(...point))).size !== room.rings[0].length);
}
