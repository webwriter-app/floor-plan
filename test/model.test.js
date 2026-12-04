import assert from "node:assert/strict";
import test from "node:test";
import { compile, lint } from "@chanmeng666/archlang";
import {
  applyEdit, decodePlan, defaultPlan, DOORS, encodePlan, FLOORS, ITEMS, openingOptions, WINDOWS,
} from "../src/model.js";

const empty = { rooms: [], openings: [], items: [] };

test("the furnished starter round-trips through ArchLang statements", () => {
  const plan = defaultPlan();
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

test("room names can contain literal braces, quotes, backslashes, and HTML delimiters", () => {
  const label = 'West "Studio" \\ {α}\n</ScRiPt> <!-- <SCRIPT #';
  const plan = applyEdit(defaultPlan(), { action: "rename", id: "room_1", label });
  const source = encodePlan(plan);
  assert.equal(decodePlan(source).rooms[0].label, label);
  assert.doesNotMatch(source, /<(?:\/?script|!--)/i);
  const rendered = compile(source);
  assert.deepEqual(rendered.errors, []);
  assert.ok(JSON.stringify(rendered.ast).includes(JSON.stringify(label)));
});

test("decode refuses additional statements or changed wall geometry", () => {
  const source = encodePlan(defaultPlan());
  assert.equal(decodePlan(source.replace("  units mm", "  units mm\n  north up")), null);
  assert.equal(decodePlan(source.replace("thickness 160", "thickness 180")), null);
  assert.equal(decodePlan(source.replace("  units mm", "  # Handwritten note\n  units mm")), null);
  assert.equal(decodePlan('plan "Arc" { room circle at (0,0) radius 2500 }'), null);
});

test("dragging a partly shared wall resizes each connected room", () => {
  const plan = defaultPlan();
  const next = applyEdit(plan, { action: "resize", id: "room_2", side: "left", value: 4600 });
  assert.equal(next.rooms[0].w, 4600);
  assert.deepEqual(next.rooms.slice(1).map(({ x, w }) => [x, w]), [[4600, 3400], [4600, 3400]]);
  assert.equal(plan.rooms[0].w, 4800);
  assert.deepEqual(decodePlan(encodePlan(next)), next);
  assert.throws(() => applyEdit(plan, { action: "resize", id: "room_1", side: "right", value: 4200 }),
    /opening must fit/);
});

test("room creation rejects overlaps and accepts negative coordinates", () => {
  const plan = applyEdit(empty, { action: "room", x: -1100, y: -600, w: 1900, h: 1000, floor: "stone" });
  assert.deepEqual(decodePlan(encodePlan(plan)), plan);
  assert.throws(() => applyEdit(plan, { action: "room", x: 700, y: -600, w: 1000, h: 1000 }), /cannot overlap/);
  const extended = applyEdit(plan, { action: "room", x: 800, y: -600, w: 1000, h: 1000 });
  assert.equal(extended.rooms.length, 2);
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
  const plan = defaultPlan();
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
