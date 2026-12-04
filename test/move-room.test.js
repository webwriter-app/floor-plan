import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "@chanmeng666/archlang";
import { adaptPlan } from "@chanmeng666/archlang-3d";
import { applyEdit, decodePlan, encodePlan, roomArea, roomContains, roomEdges } from "../src/model.js";

const empty = { rooms: [], items: [], openings: [] };
const room = (id, x, y, w, h, label, floor = "timber") => ({ id, x, y, w, h, label, floor });
const item = (id, x, y, kind = "desk") => ({ id, kind, x, y, w: 1200, h: 600, rotation: 0 });
const opening = (id, roomId, side, offset, width = 900) => ({
  id, type: "door", kind: "hinged", room: roomId, side, offset, width,
});
const moved = (plan, id, x, y) => applyEdit(plan, { action: "moveRoom", id, x, y });
const sharedPartitionLength = (a, b) => {
  const vertical = (a.x + a.w === b.x || b.x + b.w === a.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
  const horizontal = (a.y + a.h === b.y || b.y + b.h === a.y) && Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x);
  return vertical
    ? Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    : horizontal ? Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) : 0;
};
const intersectionArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const roundTrip = plan => assert.deepEqual(decodePlan(encodePlan(plan)), plan);

test("moving a room preserves its identity and properties, carries its furniture, and leaves neighbours in place", () => {
  const plan = {
    rooms: [room("studio", 0, 0, 4000, 3000, "Studio", "carpeting"), room("store", 6000, 0, 2500, 3000, "Store", "stone")],
    items: [item("studio_desk", 600, 700), item("store_shelf", 6700, 900, "bookshelf")],
    openings: [opening("studio_window", "studio", "top", 1200)],
  };
  const next = moved(plan, "studio", 1000, 500);
  const studio = next.rooms.find(({ id }) => id === "studio");
  assert.deepEqual(studio, room("studio", 1000, 500, 4000, 3000, "Studio", "carpeting"));
  assert.deepEqual(next.items.find(({ id }) => id === "studio_desk"), item("studio_desk", 1600, 1200));
  assert.deepEqual(next.items.find(({ id }) => id === "store_shelf"), item("store_shelf", 6700, 900, "bookshelf"));
  assert.deepEqual(next.openings.find(({ id }) => id === "studio_window"), opening("studio_window", "studio", "top", 1200));
  assert.deepEqual(plan.rooms[0], room("studio", 0, 0, 4000, 3000, "Studio", "carpeting"));
  roundTrip(next);
});

test("a destination spanning another room splits it without overlap and keeps its area, metadata, and wall geometry", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving room", "timber"), room("target", 2000, 0, 5000, 2000, "Long room", "tile")],
    items: [item("moving_desk", 400, 500), item("target_desk", 5200, 700)],
    openings: [],
  };
  const next = moved(plan, "moving", 3000, 0);
  const movingRoom = next.rooms.find(({ id }) => id === "moving");
  const remainders = next.rooms.filter(({ id }) => id !== "moving");
  assert.equal(next.rooms.length, 3);
  assert.equal(remainders.length, 2);
  assert.equal(remainders.filter(({ id }) => id === "target").length, 1);
  assert.deepEqual(movingRoom, room("moving", 3000, 0, 2000, 2000, "Moving room", "timber"));
  assert.ok(remainders.every(part => part.floor === "tile" && part.h === 2000));
  assert.equal(remainders.find(({ id }) => id === "target").label, "Long room");
  assert.equal(remainders.find(({ id }) => id !== "target").label, "Long room 2");
  assert.equal(remainders.reduce((area, part) => area + part.w * part.h, 0), 5000 * 2000 - 2000 * 2000);
  assert.equal(remainders.find(({ id }) => id === "target").w, 2000, "the original ID remains on the larger remainder");
  assert.equal(new Set(next.rooms.map(({ id }) => id)).size, next.rooms.length);
  for (let i = 0; i < next.rooms.length; i++) {
    for (let j = i + 1; j < next.rooms.length; j++) assert.equal(intersectionArea(next.rooms[i], next.rooms[j]), 0);
  }
  assert.equal(sharedPartitionLength(movingRoom, remainders.find(({ id }) => id === "target")), 2000);
  assert.equal(sharedPartitionLength(movingRoom, remainders.find(({ id }) => id !== "target")), 2000);
  assert.deepEqual(next.items.find(({ id }) => id === "moving_desk"), item("moving_desk", 3400, 500));
  assert.deepEqual(next.items.find(({ id }) => id === "target_desk"), item("target_desk", 5200, 700));
  roundTrip(next);
});

test("an opening follows the split piece that still supports it", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving", "timber"), room("target", 2000, 0, 5000, 2000, "Long room", "tile")],
    items: [],
    openings: [opening("left_window", "target", "top", 500, 600)],
  };
  const next = moved(plan, "moving", 3000, 0);
  assert.deepEqual(next.openings, [opening("left_window", "room_1", "top", 500, 600)]);
  assert.deepEqual(next.rooms.find(({ id }) => id === "room_1"), room("room_1", 2000, 0, 1000, 2000, "Long room 2", "tile"));
  roundTrip(next);
});

test("an opening is removed when a move cuts through its supporting wall", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving", "timber"), room("target", 2000, 0, 5000, 2000, "Long room", "tile")],
    items: [],
    openings: [opening("cut_window", "target", "top", 3000, 900)],
  };
  const next = moved(plan, "moving", 3000, 0);
  assert.deepEqual(next.openings, []);
  roundTrip(next);
});

test("a moved room can fully cover another room, and corner-only contact does not split it", () => {
  const coverPlan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "New use", "timber"), room("covered", 3000, 0, 2000, 2000, "Old use", "tile")],
    items: [item("desk", 400, 500)], openings: [],
  };
  const covered = moved(coverPlan, "moving", 3000, 0);
  assert.deepEqual(covered.rooms, [room("moving", 3000, 0, 2000, 2000, "New use", "timber")]);
  assert.deepEqual(covered.items, [item("desk", 3400, 500)]);
  roundTrip(covered);

  const cornerPlan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving", "timber"), room("corner", 4000, 2000, 2500, 2000, "Corner", "stone")],
    items: [], openings: [],
  };
  const corner = moved(cornerPlan, "moving", 2000, 0);
  assert.equal(corner.rooms.length, 2);
  assert.deepEqual(corner.rooms.find(({ id }) => id === "corner"), cornerPlan.rooms[1]);
  assert.equal(sharedPartitionLength(corner.rooms[0], corner.rooms[1]), 0);
  roundTrip(corner);
});

test("invalid moves leave their input plan unchanged", () => {
  const plan = { rooms: [room("one", 0, 0, 2000, 2000, "One")], items: [item("desk", 100, 100)], openings: [] };
  const before = structuredClone(plan);
  assert.throws(() => moved(plan, "missing", 3000, 0));
  assert.deepEqual(plan, before);
  assert.throws(() => moved(plan, "one", Number.NaN, 0));
  assert.deepEqual(plan, before);
});

test("moves that leave a sub-600 mm room sliver are rejected without changing the plan", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving", "timber"), room("target", 2000, 0, 5000, 2000, "Target", "tile")],
    items: [], openings: [],
  };
  const before = structuredClone(plan);
  assert.throws(() => moved(plan, "moving", 2500, 0), /narrower than 600 mm/);
  assert.deepEqual(plan, before);
});

test("a partial corner move keeps one L-shaped remainder without an extra wall", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 2000, 2000, "Moving", "timber"), room("target", 2000, 0, 5000, 4000, "Target", "tile")],
    items: [], openings: [],
  };
  const next = moved(plan, "moving", 5000, 3000);
  assert.equal(next.rooms.length,2);
  const target = next.rooms.find(({id}) => id === "target");
  assert.equal(target.label,"Target");
  assert.equal(target.floor,"tile");
  assert.equal(roomArea(target),18_000_000);
  assert.equal(roomContains(target,{x:3000,y:3500}),true);
  assert.equal(roomContains(target,{x:6000,y:3500}),false);
  assert.equal(roomEdges(target).length,6);
  assert.deepEqual(compile(encodePlan(next)).errors,[]);
  roundTrip(next);
});

test("rooms enclosed by another leave one editable room with a hole", () => {
  let plan = {rooms:[room("target", 0, 0, 6000, 6000, "Office", "tile")], items:[], openings:[]};
  plan = applyEdit(plan,{action:"room",x:2000,y:2000,w:2000,h:2000});
  assert.equal(plan.rooms.length,2);
  const target = plan.rooms[0];
  assert.equal(target.rings.length,2);
  assert.equal(roomArea(target),32_000_000);
  assert.equal(roomContains(target,{x:3000,y:3000}),false);
  assert.equal(roomContains(target,{x:4500,y:3000}),true);
  roundTrip(plan);
  const source = encodePlan(plan);
  assert.equal(source.match(/  wall id=/g).length,8);
  assert.deepEqual(compile(source).errors,[]);
  assert.equal(adaptPlan(source).ok,true);

  const edge = roomEdges(target).find(e => e.axis === "v" && e.line === 2000);
  plan = applyEdit(plan,{action:"opening",type:"door",kind:"hinged",room:target.id,side:edge.side,offset:1000});
  roundTrip(plan);
  assert.equal(compile(encodePlan(plan)).diagnostics.some(issue=>issue.code === "W_SWING_ROOM_NOT_ADJACENT"),false);
  plan = applyEdit(plan,{action:"resize",id:target.id,side:edge.side,value:1500});
  assert.equal(plan.rooms[1].x,1500,"The inner room shares the moved wall");
  assert.equal(roomArea(plan.rooms[0]),31_000_000);
  roundTrip(plan);
  assert.deepEqual(compile(encodePlan(plan)).errors,[]);
});

test("a narrow connection still belongs to one room until the next cut fully crosses it", () => {
  const plan = {rooms:[room("target",0,0,5000,4000,"Target")],items:[],openings:[]};
  const connected = applyEdit(plan,{action:"room",x:2000,y:0,w:1000,h:3800});
  assert.equal(connected.rooms.length,2);
  assert.equal(roomContains(connected.rooms[0],{x:2500,y:3900}),true);
  const separated = applyEdit(connected,{action:"room",x:2100,y:3800,w:800,h:1000});
  assert.equal(separated.rooms.length,4);
  assert.equal(roomArea(separated.rooms.find(r=>r.id==="target"))+
    roomArea(separated.rooms.find(r=>r.label==="Target 2")),16_040_000);
  roundTrip(separated);
});

test("moving an L-shaped room carries only the furniture on its floor", () => {
  const base = {rooms:[room("target",0,0,6000,6000,"Target")],items:[item("inside",300,300),item("notch",4700,4700)],openings:[]};
  const cut = applyEdit(base,{action:"room",x:4000,y:4000,w:3000,h:3000});
  const result = moved(cut,"target",-6000,-6000);
  assert.equal(roomArea(result.rooms[0]),32_000_000);
  assert.deepEqual(result.items,[item("inside",-5700,-5700),item("notch",4700,4700)]);
  roundTrip(result);
});

test("moving a room shifts its exterior openings and keeps a neighbour's surviving opening attached", () => {
  const plan = {
    rooms: [room("moving", 0, 0, 3000, 3000, "Moving", "timber"), room("neighbor", 3000, 0, 3000, 3000, "Neighbor", "tile")],
    items: [],
    openings: [
      opening("exterior", "moving", "top", 900),
      opening("neighbor_window", "neighbor", "right", 1400),
    ],
  };
  const next = moved(plan, "moving", 1000, 0);
  assert.deepEqual(next.openings.find(({ id }) => id === "exterior"), opening("exterior", "moving", "top", 900));
  assert.deepEqual(next.openings.find(({ id }) => id === "neighbor_window"), opening("neighbor_window", "neighbor", "right", 1400));
  assert.equal(next.rooms.find(({ id }) => id === "moving").x, 1000);
  roundTrip(next);
});

test("new room placement matches a move across a spanning split, keeps items in place, and allocates fresh IDs", () => {
  const placement = {
    rooms: [room("target", 2000, 0, 5000, 2000, "Long room", "tile")],
    items: [item("room_1", 3400, 500), item("far_item", 6000, 500)],
    openings: [opening("room_2", "target", "top", 500, 600)],
  };
  const placed = applyEdit(placement, { action: "room", x: 3000, y: 0, w: 2000, h: 2000, floor: "stone" });
  const moving = {
    rooms: [room("moving", 0, 0, 2000, 2000, "New room", "stone"), ...placement.rooms],
    items: [item("source_item", 400, 500), ...placement.items],
    openings: placement.openings,
  };
  const movedPlan = moved(moving, "moving", 3000, 0);
  const boxes = plan => plan.rooms.map(({ x, y, w, h }) => [x, y, w, h]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.deepEqual(boxes(placed), boxes(movedPlan));
  assert.deepEqual(placed.items.find(({ id }) => id === "room_1"), item("room_1", 3400, 500));
  assert.deepEqual(placed.items.find(({ id }) => id === "far_item"), item("far_item", 6000, 500));
  assert.ok(placed.rooms.some(({ id }) => id === "room_3"), "the inserted room skips IDs held by other element types");
  assert.deepEqual(placed.openings, [opening("room_2", "room_4", "top", 500, 600)]);
  assert.equal(placed.rooms.find(({ id }) => id === "room_4").label, "Long room 2");
  assert.equal(placed.rooms.find(({ x, w }) => x === 3000 && w === 2000).floor, "stone");
  assert.equal(new Set([...placed.rooms, ...placed.items, ...placed.openings].map(({ id }) => id)).size,
    placed.rooms.length + placed.items.length + placed.openings.length);
  assert.equal(placed.rooms.reduce((area, shape) => area + shape.w * shape.h, 0), 10_000_000);

  const adjacent = applyEdit(placed, { action: "room", x: 7000, y: 0, w: 1000, h: 2000 });
  assert.ok(adjacent.rooms.some(({ id }) => id === "room_5"), "IDs reserved by items, openings, and fragments cannot be reused");
  assert.equal(sharedPartitionLength(adjacent.rooms.find(({ id }) => id === "target"), adjacent.rooms.find(({ id }) => id === "room_5")), 2000);
  assert.equal(new Set([...adjacent.rooms, ...adjacent.items, ...adjacent.openings].map(({ id }) => id)).size,
    adjacent.rooms.length + adjacent.items.length + adjacent.openings.length);
  roundTrip(placed);
  roundTrip(adjacent);
});

test("a touching new room preserves the existing room and shared-wall length", () => {
  const plan = { rooms: [room("existing", -1000, 500, 2500, 1800, "Existing", "paving")], items: [], openings: [] };
  const next = applyEdit(plan, { action: "room", x: 1500, y: 500, w: 1200, h: 1800, floor: "deck" });
  assert.deepEqual(next.rooms[0], plan.rooms[0]);
  assert.equal(sharedPartitionLength(next.rooms[0], next.rooms[1]), 1800);
  assert.equal(next.rooms.reduce((area, shape) => area + shape.w * shape.h, 0), 6_660_000);
  roundTrip(next);
});

test("a new room can fully cover an old room while furniture stays put and unsupported openings disappear", () => {
  const plan = {
    rooms: [room("old", 1000, 1000, 2000, 2000, "Old room", "carpeting")],
    items: [item("desk", 1400, 1500)],
    openings: [opening("old_window", "old", "top", 1000, 900)],
  };
  const next = applyEdit(plan, { action: "room", x: 0, y: 0, w: 4000, h: 4000, floor: "stone" });
  assert.deepEqual(next.rooms, [room("room_1", 0, 0, 4000, 4000, "Room 2", "stone")]);
  assert.deepEqual(next.items, plan.items);
  assert.deepEqual(next.openings, []);
  assert.equal(next.rooms[0].w * next.rooms[0].h, 16_000_000);
  roundTrip(next);
});

test("new placement rejects sub-600 mm remnants atomically", () => {
  const plan = { rooms: [room("target", 2000, 0, 5000, 2000, "Target", "tile")], items: [], openings: [] };
  const before = structuredClone(plan);
  assert.throws(() => applyEdit(plan, { action: "room", x: 2500, y: 0, w: 2000, h: 2000 }), /narrower than 600 mm/);
  assert.deepEqual(plan, before);
});
