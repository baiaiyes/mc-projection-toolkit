import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { convertToPack } from "../src/catalog.mjs";
import { parseStructure } from "../src/structures.mjs";
import { mapBlock } from "../src/mapping.mjs";
import { DEFAULT_IMPORT_LIMITS } from "../src/limits.mjs";
import { makeSmallMcstructure } from "../tools/fixtures-lib.mjs";
import {
  transformPoint, transformCellOffset, transformBounds, effectiveGeometry, buildCanonicalGeometry
} from "../src/geometry.mjs";
import { placementGeometry, planProjection, getOrientation, roleStyleIndex, transformCellOffset as runtimeCell, visibleLayerSpecs, centerPreservingTransform } from "../src/runtime/pure.js";

function defaultP(overrides = {}) {
  return {
    id: "p1", owner: "x", structure: "spike", dimension: "minecraft:overworld",
    x: 10, y: 64, z: 20, anchor: [0, 0, 0], rotation: 0, mirror: "none", axis: "y", mode: "full",
    current: 0, range: [0, 3], hidden: false, distance: 48, maxBlocks: 16384, border: false,
    style: { color: "cyan", opacity: "60", accent: "gold", currentOpacity: "80", builtOpacity: "25", futureOpacity: "25", future: "ghost", builtDim: true },
    ...overrides
  };
}

let catalogDir, CATALOG, rawSmall;
test.before(() => {
  catalogDir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-geo-"));
  convertToPack(catalogDir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike", { axes: "xyz" });
  rawSmall = parseStructure(makeSmallMcstructure(), "mcstructure", DEFAULT_IMPORT_LIMITS);
});
test.after(() => fs.rmSync(catalogDir, { recursive: true, force: true }));

test("D4 transforms: mirror, quarter-turn rotation and bounds", () => {
  assert.deepEqual(transformCellOffset(1, 2, 3, "none", 0), [1, 2, 3]);
  assert.deepEqual(transformCellOffset(1, 2, 3, "none", 90), [-3, 2, 1]);
  assert.deepEqual(transformCellOffset(1, 2, 3, "none", 180), [-1, 2, -3]);
  assert.deepEqual(transformCellOffset(1, 2, 3, "none", 270), [3, 2, -1]);
  assert.deepEqual(transformCellOffset(1, 2, 3, "x", 0), [-1, 2, 3]);
  assert.deepEqual(transformCellOffset(1, 2, 3, "z", 0), [1, 2, -3]);
  // Anchor cell stays at index zero.
  for (const mirror of ["none", "x", "z"]) for (const rotation of [0, 90, 180, 270]) {
    assert.deepEqual(transformCellOffset(0, 0, 0, mirror, rotation), [0, 0, 0]);
  }
  const b = transformBounds([10, 6, 8], [0, 0, 0], "none", 90);
  assert.deepEqual(b.size, [8, 6, 10]);
  assert.deepEqual(b.min, [-7, 0, 0]);
  assert.deepEqual(b.edgeMax, [1, 6, 10]);
  assert.equal(b.min[0] + b.size[0], b.edgeMax[0]);
  // Mirror z is the same transform as mirror x plus a 180 degree turn.
  const p = transformPoint(2.25, 4, -1.5, "z", 90);
  const q = transformPoint(2.25, 4, -1.5, "x", 270);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(p[i] - q[i]) < 1e-9);
  assert.equal(effectiveGeometry("z", 90).key, "x_270");
  // All rotations are baked into axis-aligned geometry; actors never rotate.
  assert.equal(effectiveGeometry("z", 90).yaw, 0);
  assert.equal(effectiveGeometry("none", 90).yaw, 0);
  assert.equal(effectiveGeometry("x", 0).yaw, 0);
});

test("anchor placement composes mirror/rotation about the requested local cell", () => {
  const struct = JSON.parse(fs.readFileSync(path.join(catalogDir, "catalog.json"), "utf8")).structures.spike;
  // Build a runtime-like structure from the catalog by importing the generated module.
  return import(pathToFileURL(path.join(catalogDir, "behavior_pack/scripts/generated_catalog.js")).href + `?t=${Date.now()}`).then(({ CATALOG }) => {
    const c = CATALOG.structures.spike;
    for (const mirror of ["none", "x", "z"]) for (const rotation of [0, 90, 180, 270]) for (const anchor of [[0, 0, 0], [1, 2, 1], [2, 3, 2]]) {
      const p = defaultP({ mirror, rotation, anchor, x: 10, y: 64, z: 20 });
      const placement = placementGeometry(p, c);
      const ori = getOrientation(c, mirror, rotation);
      assert.ok(ori.data, `orientation ${mirror}/${rotation} missing`);
      // No geometry cells are adjacent to the anchor cell when rotation or mirror moves
      // a cell across a negative boundary, so check world bounds against source extents.
      const anchorOffset = runtimeCell(anchor[0], anchor[1], anchor[2], mirror, rotation);
      assert.deepEqual(placement.cell0, [10 - anchorOffset[0], 64 - anchorOffset[1], 20 - anchorOffset[2]]);
      assert.equal(placement.min[0], placement.cell0[0] + ori.data.bounds.min[0]);
      assert.equal(placement.min[1], placement.cell0[1] + ori.data.bounds.min[1]);
      assert.equal(placement.min[2], placement.cell0[2] + ori.data.bounds.min[2]);
      // Every source cell must be inside the computed bounds and the anchor source cell maps to W.
      for (const cell of struct.cells) {
        const d = runtimeCell(cell[0], cell[1], cell[2], mirror, rotation);
        const world = [placement.cell0[0] + d[0], placement.cell0[1] + d[1], placement.cell0[2] + d[2]];
        for (let i = 0; i < 3; i++) {
          assert.ok(world[i] >= placement.min[i] && world[i] <= placement.max[i], `cell outside bounds at ${mirror}/${rotation}/${anchor}`);
        }
        if (cell[0] === anchor[0] && cell[1] === anchor[1] && cell[2] === anchor[2]) assert.deepEqual(world, [10, 64, 20]);
      }
      assert.deepEqual(placement.size, ori.data.bounds.size);
    }
  });
});

test("pure runtime transform agrees with geometry transform", () => {
  for (const mirror of ["none", "x", "z"]) for (const rotation of [0, 90, 180, 270]) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
    assert.deepEqual(transformCellOffset(x, 4, z, mirror, rotation), runtimeCell(x, 4, z, mirror, rotation));
  }
});

test("canonical geometry bakes both mirrors and all requested axes with non-empty layers", () => {
  const built = buildCanonicalGeometry(rawSmall, { anchor: [0, 0, 0], axes: ["x", "y", "z"], maxGeometryCubes: 100000 });
  assert.ok(built.geometries.length > 10);
  assert.equal(built.geometries.length, 2 * (3 + 4 + 3));
  assert.ok(built.cubeCount > rawSmall.cells.length, "stairs use multiple cuboids");
  for (const g of built.geometries) {
    assert.ok(g.cubes.length > 0);
    for (const cube of g.cubes) {
      assert.ok(cube.size.every((v) => v > 0));
      assert.ok(Number.isInteger(cube.tileIndex));
      assert.ok(cube.origin.every(Number.isFinite));
    }
  }
  // Mirror x maps an x-positive cell to a negative canonical offset.
  const someMirror = built.geometries.filter((g) => g.mirror === "x");
  assert.ok(someMirror.some((g) => g.cubes.some((c) => c.origin[0] < 0)));
  // Every mirrored cube must be the single-reflected copy, including full-cube
  // greedy groups and complex stair/slab boxes. A double transform used to leave
  // mirrored layer geometry at the original positive coordinates.
  const extents = (geos) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const g of geos) for (const c of g.cubes) {
      minX = Math.min(minX, c.origin[0]); maxX = Math.max(maxX, c.origin[0] + c.size[0]);
      minZ = Math.min(minZ, c.origin[2]); maxZ = Math.max(maxZ, c.origin[2] + c.size[2]);
    }
    return [minX, maxX, minZ, maxZ];
  };
  const normalExtents = extents(built.geometries.filter((g) => g.mirror === "none"));
  const mirroredExtents = extents(built.geometries.filter((g) => g.mirror === "x"));
  assert.equal(mirroredExtents[0], -normalExtents[1], "mirrored minX must equal negated normal maxX");
  assert.equal(mirroredExtents[1], -normalExtents[0], "mirrored maxX must equal negated normal minX");
  assert.equal(mirroredExtents[2], normalExtents[2], "mirror x must not change Z extents");
  assert.equal(mirroredExtents[3], normalExtents[3], "mirror x must not change Z extents");
});

test("FULL, LAYER, PROGRESSIVE and RANGE produce the requested visible layers and roles", async () => {
  const { CATALOG } = await import(pathToFileURL(path.join(catalogDir, "behavior_pack/scripts/generated_catalog.js")).href);
  const s = CATALOG.structures.spike;
  const full = planProjection(defaultP(), s, { maxActorsPerProjection: 96 });
  assert.equal(full.error, undefined);
  assert.deepEqual(full.visibleLayers.map((l) => l.layer), [0, 1, 2, 3]);
  assert.ok(full.visibleLayers.every((l) => l.role === "normal"));
  assert.ok(full.actors.length > 0);
  assert.ok(full.actors.every((a) => a.role !== "border"));

  const one = planProjection(defaultP({ mode: "layer", current: 2 }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(one.visibleLayers.map((l) => l.layer), [2]);
  assert.equal(one.visibleLayers[0].role, "current");
  assert.ok(one.actors.every((a) => a.layer === 2 && a.role === "current"));

  const next = planProjection(defaultP({ mode: "layer", current: 1 }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(next.visibleLayers.map((l) => l.layer), [1]);
  const range = planProjection(defaultP({ mode: "range", range: [1, 2] }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(range.visibleLayers.map((l) => l.layer), [1, 2]);
  assert.ok(range.actors.every((a) => a.role === "normal"));

  const prog = planProjection(defaultP({ mode: "progressive", current: 2 }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(prog.visibleLayers.map((l) => `${l.layer}:${l.role}`), ["0:built", "1:built", "2:current", "3:future"]);
  const noFuture = planProjection(defaultP({ mode: "progressive", current: 2, style: { ...defaultP().style, future: "hidden", builtDim: false } }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(noFuture.visibleLayers.map((l) => `${l.layer}:${l.role}`), ["0:normal", "1:normal", "2:current"]);
  const clamped = planProjection(defaultP({ mode: "layer", current: 99 }), s, { maxActorsPerProjection: 96 });
  assert.deepEqual(clamped.visibleLayers.map((l) => l.layer), [3]);
});

test("border actor, finite style indices, block budget and actor cap", async () => {
  const { CATALOG } = await import(pathToFileURL(path.join(catalogDir, "behavior_pack/scripts/generated_catalog.js")).href);
  const s = CATALOG.structures.spike;
  const withBorder = planProjection(defaultP({ border: true }), s, { maxActorsPerProjection: 96 });
  const border = withBorder.actors.find((a) => a.role === "border");
  assert.ok(border);
  assert.equal(border.geo, s.borderGeo.none);
  assert.equal(border.tex, s.textureBase + roleStyleIndex(defaultP().style, "current"));

  const capped = planProjection(defaultP(), s, { maxActorsPerProjection: 2 });
  assert.equal(capped.actors.length, 2);
  assert.equal(capped.truncated, true);
  const tiny = planProjection(defaultP({ maxBlocks: 1 }), s, { maxActorsPerProjection: 96 });
  assert.ok(tiny.actors.length <= 1, "only a final tile that fits the strict budget may remain");
  assert.equal(tiny.blockBudgetUsed, 1);
  assert.equal(tiny.truncated, true);
  const enough = planProjection(defaultP({ maxBlocks: 10 }), s, { maxActorsPerProjection: 96 });
  assert.ok(enough.blockBudgetUsed <= 10);
  assert.ok(enough.actors.length > 0);

  const xAxis = planProjection(defaultP({ axis: "x" }), s, { maxActorsPerProjection: 96 });
  assert.equal(xAxis.layerCount, 3);
  assert.deepEqual(xAxis.visibleLayers.map((l) => l.layer), [0, 1, 2]);
  const xHidden = planProjection(defaultP({ axis: "z", mirror: "x" }), s, { maxActorsPerProjection: 96 });
  assert.equal(xHidden.layerCount, 3);
  assert.ok(xHidden.yaw === 0);

  assert.equal(roleStyleIndex({ ...defaultP().style, color: "cyan", opacity: "60" }, "normal"), 2);
  assert.equal(roleStyleIndex({ ...defaultP().style, accent: "gold", currentOpacity: "80" }, "current"), 3 * 4 + 3);
  assert.ok(roleStyleIndex({ ...defaultP().style, builtDim: true, builtOpacity: "25" }, "built") < roleStyleIndex(defaultP().style, "normal"));
});

test("rotate and mirror keep the world bounding box centred (including even-sized, non-zero anchors)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-center-"));
  try {
    convertToPack(dir, path.resolve("examples/structures/bedrock_house_10x10x10.mcstructure"), "house", { axes: "y" });
    const { CATALOG: houseCatalog } = await import(pathToFileURL(path.join(dir, "behavior_pack/scripts/generated_catalog.js")).href);
    const s = houseCatalog.structures.house;
    for (const anchor of [[0, 0, 0], [5, 5, 5]]) {
      const base = defaultP({ structure: "house", x: 2, y: 77, z: 19, anchor });
      const before = placementGeometry(base, s);
      for (const mirror of ["none", "x", "z"]) for (const rotation of [0, 90, 180, 270]) {
        const next = centerPreservingTransform(base, { ...base, mirror, rotation }, s);
        const after = placementGeometry(next, s);
        assert.deepEqual(after.center, before.center, `centre drifted for ${mirror}/${rotation} at ${anchor}`);
        assert.deepEqual(after.min, before.min, `minimum corner drifted for ${mirror}/${rotation} at ${anchor}`);
        assert.deepEqual(after.max, before.max, `maximum corner drifted for ${mirror}/${rotation} at ${anchor}`);
        // Re-applying from the centred result is stable (no accumulating drift).
        const again = centerPreservingTransform(next, { ...next, mirror, rotation }, s);
        assert.deepEqual(placementGeometry(again, s).min, before.min);
        assert.deepEqual(placementGeometry(again, s).max, before.max);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
