import test from "node:test";
import assert from "node:assert/strict";
import { boxesForShape } from "../src/shapes.mjs";
import { mapBlock } from "../src/mapping.mjs";

const volume = (b) => (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]);
test("chain and end rod are thin detailed shapes rather than full cubes", () => {
  const chain = boxesForShape(mapBlock("java", "minecraft:chain", { axis: "y", waterlogged: "false" }).shape);
  assert.equal(chain.length, 5);
  assert.equal(chain[0][1], 0, "continuous core starts at block bottom");
  assert.equal(chain[0][4], 1, "continuous core reaches block top");
  for (let i = 1; i < chain.length; i++) {
    const b = chain[i];
    assert.ok(volume(b) < 0.06);
    assert.ok(b[1] >= 0 && b[4] <= 1);
    if (i > 1) assert.ok(b[1] > chain[i - 1][1], "link sleeves are distributed through the block");
  }
  // Adjacent sleeves overlap the continuous core; visible gaps are gone.
  assert.ok(chain[1][0] < chain[0][0] && chain[1][3] > chain[0][3], "first sleeve surrounds the core on X");
  assert.ok(chain[2][2] < chain[0][2] && chain[2][5] > chain[0][5], "second sleeve surrounds the core on Z");
  const down = boxesForShape(mapBlock("java", "minecraft:end_rod", { facing: "down" }).shape);
  assert.equal(down.length, 2);
  assert.ok(down[0][3] - down[0][0] === 2 / 16 && down[0][2] === down[0][0]);
  assert.ok(down[1][4] === 1 && down[1][1] > 0.8, "down-facing cap is at the ceiling end");
  const up = boxesForShape(mapBlock("java", "minecraft:end_rod", { facing: "up" }).shape);
  assert.ok(up[1][1] === 0 && up[1][4] < 0.2, "up-facing cap is at the floor end");
});

test("stairs retain straight/top/bottom and distinct inner/outer corner boxes", () => {
  const top = mapBlock("java", "minecraft:quartz_stairs", { facing: "east", half: "top", shape: "straight" }).shape;
  assert.equal(top.shape, "straight");
  const straight = boxesForShape(top);
  assert.equal(straight.length, 2);
  assert.equal(straight[0][1], 0.5);
  const outer = boxesForShape(mapBlock("java", "minecraft:quartz_stairs", { facing: "east", half: "bottom", shape: "outer_right" }).shape);
  const inner = boxesForShape(mapBlock("java", "minecraft:quartz_stairs", { facing: "east", half: "bottom", shape: "inner_right" }).shape);
  assert.equal(outer.length, 2);
  assert.ok(volume(outer[1]) < volume(straight[1]), "outer corner upper part is a quarter, not a straight half");
  assert.equal(inner.length, 3);
  assert.ok(inner.slice(1).reduce((n, b) => n + volume(b), 0) > volume(straight[1]));
  assert.notDeepEqual(inner, straight);
});

test("doors keep orientation/open/hinge and render a thin full-height slab", () => {
  for (const facing of ["north", "south", "east", "west"]) for (const open of ["false", "true"]) for (const hinge of ["left", "right"]) {
    const shape = mapBlock("java", "minecraft:oak_door", { facing, half: "lower", open, hinge }).shape;
    const boxes = boxesForShape(shape);
    assert.equal(boxes.length, 1);
    assert.ok(Math.abs(volume(boxes[0]) - 3 / 16) < 1e-9);
  }
});

test("water source and nether portal get translucent-able shapes; flowing water stays skipped", () => {
  const water = mapBlock("java", "minecraft:water", { level: "0" });
  assert.equal(water.skip, false);
  assert.equal(water.tile.key, "water");
  assert.equal(mapBlock("java", "minecraft:water", { level: "1" }).skip, true);
  const x = mapBlock("java", "minecraft:nether_portal", { axis: "x" });
  const z = mapBlock("java", "minecraft:nether_portal", { axis: "z" });
  assert.equal(x.shape.kind, "portal");
  assert.deepEqual(boxesForShape(x.shape), [[0, 0, 7 / 16, 1, 1, 9 / 16]]);
  assert.deepEqual(boxesForShape(z.shape), [[7 / 16, 0, 0, 9 / 16, 1, 1]]);
});
