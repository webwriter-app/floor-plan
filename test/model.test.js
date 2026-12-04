import assert from "node:assert/strict";
import test from "node:test";
import { compile, lint } from "@chanmeng666/archlang";
import {
  applyEdit, decodePlan, studioPlan, DOORS, encodePlan, FLOORS, ITEMS, openingOptions, WINDOWS,
} from "../src/model.js";

const empty = { rooms: [], openings: [], items: [] };

test("the furnished starter round-trips through ArchLang statements", () => {
  const plan = studioPlan();
  const source = encodePlan(plan);
  assert.deepEqual(decodePlan(source), plan);
  assert.match(source, /wall id=wall_\d+ partition thickness 100 \{ \(4800,0\) \(4800,3100\) \}/);
  assert.equal(source.match(/\{ \(4800,0\) \(4800,3100\) \}/g).length, 1);
  const rendered = compile(source);
  assert.deepEqual(rendered.errors, []);
  assert.deepEqual(lint(source), []);
  assert.match(rendered.svg, /8160/);
  assert.match(rendered.svg, /25\.4 m²/);
  assert.equal(new Set(plan.rooms.map(room => room.floor)).size, 3);
  assert.match(source, /door id=gap_1 hinged on wall_\d+ at 3880 width 900/);
  assert.match(source, /window id=gap_4 casement on wall_\d+ at 1950 width 2100/);
});

test("plan titles round-trip, compile, and survive geometry edits", () => {
  const plan = applyEdit(studioPlan(), { action: "title", title: 'West "Studio" \\ {α}\n</ScRiPt> <!-- <SCRIPT #' });
  const source = encodePlan(plan);
  const header = source.split("\n", 1)[0];
  assert.ok(header.includes('<\\/ScRiPt> <\\!-- <\\SCRIPT'));
  assert.deepEqual(decodePlan(source), plan);
  assert.deepEqual(compile(source).errors, []);
  const edited = applyEdit(plan, { action: "move", id: "item_1", x: 900, y: 1200 });
  assert.equal(edited.title, plan.title);
  assert.deepEqual(decodePlan(encodePlan(edited)), edited);
  assert.deepEqual(compile(encodePlan(edited)).errors, []);
});

test("legacy plan headers remain title-less and unsupported headers are rejected", () => {
  const source = encodePlan(studioPlan());
  assert.match(source, /^plan "Floor Plan" \{/);
  assert.deepEqual(decodePlan(source), studioPlan());
  const named = applyEdit(studioPlan(), {action: "title", title: "Floor Plan"});
  assert.deepEqual(decodePlan(encodePlan(named)), named);
  assert.deepEqual(compile(encodePlan(named)).errors, []);
  assert.equal(encodePlan(applyEdit(named, {action: "title", title: ""})), source);
  assert.equal(decodePlan(source.replace('plan "Floor Plan" {', 'plan "Other" {').replace('  units mm', '  units mm\n  north up')), null);
});

test("room names can contain literal braces, quotes, backslashes, and HTML delimiters", () => {
  const label = 'West "Studio" \\ {α}\n</ScRiPt> <!-- <SCRIPT #';
  const plan = applyEdit(studioPlan(), { action: "rename", id: "room_1", label });
  const source = encodePlan(plan);
  assert.equal(decodePlan(source).rooms[0].label, label);
  assert.doesNotMatch(source, /<(?:\/?script|!--)/i);
  const rendered = compile(source);
  assert.deepEqual(rendered.errors, []);
  assert.ok(JSON.stringify(rendered.ast).includes(JSON.stringify(label)));
});

test("decode refuses additional statements or changed wall geometry", () => {
  const source = encodePlan(studioPlan());
  assert.equal(decodePlan(source.replace("  units mm", "  units mm\n  north up")), null);
  assert.equal(decodePlan(source.replace("thickness 160", "thickness 180")), null);
  assert.equal(decodePlan(source.replace("  units mm", "  # Handwritten note\n  units mm")), null);
  assert.equal(decodePlan('plan "Arc" { room circle at (0,0) radius 2500 }'), null);
});

test("dragging a partly shared wall resizes each connected room", () => {
  const plan = studioPlan();
  const next = applyEdit(plan, { action: "resize", id: "room_2", side: "left", value: 4600 });
  assert.equal(next.rooms[0].w, 4600);
  assert.deepEqual(next.rooms.slice(1).map(({ x, w }) => [x, w]), [[4600, 3400], [4600, 3400]]);
  assert.equal(plan.rooms[0].w, 4800);
  assert.deepEqual(decodePlan(encodePlan(next)), next);
  assert.throws(() => applyEdit(plan, { action: "resize", id: "room_1", side: "right", value: 4200 }),
    /opening must fit/);
});

test("room creation accepts negative coordinates and splits covered floor", () => {
  const plan = applyEdit(empty, { action: "room", x: -1100, y: -600, w: 1900, h: 1000, floor: "stone" });
  assert.deepEqual(decodePlan(encodePlan(plan)), plan);
  const placed = applyEdit(plan, { action: "room", x: 700, y: -600, w: 1000, h: 1000, floor: "tile" });
  assert.equal(placed.rooms.length, 2);
  assert.deepEqual(placed.rooms.find(({ id }) => id === "room_1"), {
    id: "room_1", x: -1100, y: -600, w: 1800, h: 1000, label: "Room 1", floor: "stone",
  });
  assert.deepEqual(placed.rooms.find(({ id }) => id === "room_2"), {
    id: "room_2", x: 700, y: -600, w: 1000, h: 1000, label: "Room 2", floor: "tile",
  });
  assert.equal(placed.rooms.reduce((area, room) => area + room.w * room.h, 0), 2_800_000);
  const extended = applyEdit(placed, { action: "room", x: 1700, y: -600, w: 1000, h: 1000 });
  assert.equal(extended.rooms.length, 3, "a new room may share a boundary without splitting its neighbour");
  assert.deepEqual(decodePlan(encodePlan(extended)), extended);
});

test("opening placement fits short walls, keeps ends clear, and avoids existing openings", () => {
  const plan = applyEdit(empty, { action: "room", x: 0, y: 0, w: 850, h: 2000 });
  const request = { action: "opening", type: "door", kind: "garage", room: "room_1", side: "top", offset: 20 };
  const attached = applyEdit(plan, request);
  assert.deepEqual(attached.openings[0], {
    id: "gap_1", room: "room_1", side: "top", type: "door", kind: "garage", offset: 425, width: 650,
  });
  assert.throws(() => applyEdit(attached, request), /no space/);
  assert.throws(() => applyEdit(attached, { action: "changeOpening", id: "gap_1", width: 700 }), /opening must fit/);
  const modified = applyEdit(attached, { action: "changeOpening", id: "gap_1", kind: "hinged", width: 550 });
  assert.deepEqual(decodePlan(encodePlan(modified)), modified);
  assert.deepEqual(applyEdit(attached, { action: "delete", id: "room_1" }), empty);
});

test("every supported finish, opening, and furnishing is represented by ArchLang", () => {
  let plan = applyEdit(empty, { action: "room", x: 0, y: 0, w: 50000, h: 15000 });
  for (const [i, floor] of FLOORS.entries()) {
    plan = applyEdit(plan, { action: "room", x: i * 4000, y: 15000, w: 4000, h: 2500, floor });
  }
  for (const [i, [type, kind]] of [
    ...DOORS.map(kind => ["door", kind]), ...WINDOWS.map(kind => ["window", kind]), ["opening", "opening"],
  ].entries()) {
    plan = applyEdit(plan, { action: "opening", type, kind, room: "room_1", side: "top", offset: 2000 + i * 3300 });
  }
  for (const [i, kind] of ITEMS.entries()) {
    plan = applyEdit(plan, { action: "item", kind, x: 200 + i * 2500, y: 2500 });
  }
  plan = applyEdit(plan, { action: "move", id: "item_1", x: 201, y: 502 });
  plan = applyEdit(plan, { action: "rotate", id: "item_1" });
  const source = encodePlan(plan);
  assert.deepEqual(decodePlan(source), plan);
  const rendered = compile(source);
  assert.deepEqual(rendered.errors, []);
  assert.ok(rendered.scene.nodes.length > 0);
  assert.match(source, /furniture id=item_1 sofa at \(801,-98\) size 900x2100 rotate 90/);
});

test("opening edits move the center and preserve or reset only compatible options", () => {
  const plan = studioPlan();
  const id = "gap_2";
  const edited = applyEdit(plan, { action: "changeOpening", id, offset: 2100, hinge: "right", swing: "out" });
  assert.equal(edited.openings[1].offset, 2100);
  assert.match(encodePlan(edited), /at 2100 width 850 hinge right swing out # room_2.left/);
  assert.deepEqual(decodePlan(encodePlan(edited)), edited);
  assert.equal(plan.openings[1].hinge, undefined);
  assert.throws(() => applyEdit(edited, { action: "changeOpening", id, offset: 15 }), /opening must fit/);
  assert.throws(() => applyEdit(edited, { action: "changeOpening", id, swing: "outside" }), /Choose in or out/);
  assert.throws(() => applyEdit(edited, { action: "changeOpening", id, kind: "sliding", hinge: "right" }), /does not support hinge/);

  const reset = applyEdit(edited, { action: "changeOpening", id, swing: null });
  assert.match(encodePlan(reset), /hinge right swing into room_2/);
  const sliding = applyEdit(reset, { action: "changeOpening", id, kind: "sliding", slide: "left" });
  assert.equal(sliding.openings[1].hinge, undefined);
  assert.equal(sliding.openings[1].swing, undefined);
  assert.match(encodePlan(sliding), /door id=gap_2 sliding .* slide left # room_2.left/);
});

test("opening types can change while preserving placement and round-trip through ArchLang", () => {
  const original = studioPlan();
  const door = original.openings.find(opening => opening.id === "gap_1");
  const asWindow = applyEdit(original, { action: "changeOpening", id: door.id, type: "window" });
  const window = asWindow.openings.find(opening => opening.id === door.id);
  assert.deepEqual(
    [window.id, window.room, window.side, window.offset, window.width],
    [door.id, door.room, door.side, door.offset, door.width],
  );
  assert.equal(window.kind, "fixed");
  assert.equal(window.swing, undefined);
  assert.equal(window.hinge, undefined);
  assert.deepEqual(decodePlan(encodePlan(asWindow)), asWindow);
  assert.deepEqual(compile(encodePlan(asWindow)).errors, []);

  const backToDoor = applyEdit(asWindow, { action: "changeOpening", id: door.id, type: "door", kind: "sliding", slide: "right" });
  const restoredDoor = backToDoor.openings.find(opening => opening.id === door.id);
  assert.deepEqual(
    [restoredDoor.id, restoredDoor.room, restoredDoor.side, restoredDoor.offset, restoredDoor.width],
    [door.id, door.room, door.side, door.offset, door.width],
  );
  assert.equal(restoredDoor.hinge, undefined);
  assert.equal(restoredDoor.swing, undefined);
  assert.deepEqual(decodePlan(encodePlan(backToDoor)), backToDoor);
  assert.deepEqual(compile(encodePlan(backToDoor)).errors, []);

  const plainOpening = applyEdit(original, { action: "changeOpening", id: door.id, type: "opening" });
  assert.equal(plainOpening.openings.find(opening => opening.id === door.id).kind, "opening");
  assert.deepEqual(compile(encodePlan(plainOpening)).errors, []);
  assert.throws(() => applyEdit(original, { action: "changeOpening", id: door.id, type: "window", offset: 100 }), /opening must fit/);
});

test("ArchLang compiles each combination of supported opening options", () => {
  const pairs = [
    ["door", "hinged", ["hinge", "swing"]],
    ["door", "sliding", ["slide"]],
    ["door", "barn", ["swing", "slide"]],
    ["door", "bifold", ["swing", "slide"]],
    ["door", "pocket", ["slide"]],
    ["door", "garage", []],
    ["door", "double", ["swing"]],
    ["door", "glazed_sliding", ["slide"]],
    ["window", "casement", ["hinge"]],
    ["window", "tilt_turn", ["hinge"]],
    ["window", "fixed", []],
    ["window", "sliding", []],
    ["window", "tilt", []],
    ["opening", "opening", []],
  ];
  const room = applyEdit(empty, { action: "room", x: 0, y: 0, w: 6000, h: 3000 });
  for (const [type, kind, expected] of pairs) {
    const plan = applyEdit(room, { action: "opening", type, kind, room: "room_1", side: "top", offset: 3000 });
    const options = openingOptions(type, kind);
    assert.deepEqual(options, expected);
    let combinations = [{}];
    for (const key of options) {
      const values = key === "swing" ? ["in", "out"] : ["left", "right"];
      combinations = combinations.flatMap(combination => [
        combination, ...values.map(value => ({ ...combination, [key]: value })),
      ]);
    }
    for (const combination of combinations) {
      const updated = applyEdit(plan, { action: "changeOpening", id: "gap_1", ...combination });
      const source = encodePlan(updated);
      assert.deepEqual(compile(source).errors, [], `${type} ${kind} ${JSON.stringify(combination)}`);
      assert.deepEqual(decodePlan(source), updated);
    }
  }
});

test('deleting a room preserves the plan title and unrelated rooms and openings', () => {
  const plan = applyEdit(studioPlan(), {action:'title', title:'West wing'});
  const next = applyEdit(plan, {action:'delete', id:'room_2'});
  assert.equal(next.title,'West wing');
  assert.deepEqual(next.rooms,plan.rooms.filter(room => room.id !== 'room_2'));
  assert.deepEqual(next.openings,plan.openings.filter(opening => opening.room !== 'room_2'));
  assert.deepEqual(decodePlan(encodePlan(next)),next);
});
