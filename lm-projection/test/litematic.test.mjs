import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { parseStructure } from "../src/structures.mjs";
import { DEFAULT_IMPORT_LIMITS } from "../src/limits.mjs";
import { N, TAG, encodeNbt } from "../src/nbt.mjs";

// Test-only encoder for Litematica's tight LSB-first stream. It deliberately
// differs from Minecraft's per-long padded BitStorage: entries may cross words.
function packTight(values, bits) {
  const words = new Array(Math.ceil((values.length * bits) / 64)).fill(0n);
  values.forEach((value, index) => {
    const offset = index * bits;
    const word = Math.floor(offset / 64);
    const shift = offset % 64;
    words[word] |= BigInt(value) << BigInt(shift);
    const spill = shift + bits - 64;
    if (spill > 0) words[word + 1] |= BigInt(value) >> BigInt(bits - spill);
  });
  return words.map((v) => BigInt.asIntN(64, v));
}

function paletteNbt(entries) {
  return entries.map(([name, properties]) => N.compound({ Name: name, ...(properties ? { Properties: N.compound(properties) } : {}) }));
}

function regionNbt({ position, size, palette, values, bits }) {
  const list = paletteNbt(palette);
  return N.compound({
    Position: N.compound({ x: N.int(position[0]), y: N.int(position[1]), z: N.int(position[2]) }),
    Size: N.compound({ x: N.int(size[0]), y: N.int(size[1]), z: N.int(size[2]) }),
    BlockStatePalette: N.list(TAG.COMPOUND, list),
    BlockStates: N.longArray(packTight(values, bits ?? Math.max(2, Math.ceil(Math.log2(palette.length))))),
    TileEntities: N.list(TAG.COMPOUND, []),
    Entities: N.list(TAG.COMPOUND, [])
  });
}

function makeLitematic(regions) {
  const root = N.compound({
    MinecraftDataVersion: N.int(3955),
    Version: N.int(6),
    Metadata: N.compound({ Name: N.string("LM synthetic projection"), Author: N.string("test"), Description: N.string("multi-region, negative size, tight bitstream"), RegionCount: N.int(regions.length) }),
    Regions: N.compound(regions)
  });
  return zlib.gzipSync(encodeNbt(root, { littleEndian: false }), { level: 9 });
}

const palette8 = [
  ["minecraft:air"], ["minecraft:stone"], ["minecraft:oak_stairs", { facing: "east", half: "bottom" }],
  ["minecraft:glass"], ["example:unmapped_lamp"], ["minecraft:dirt"], ["minecraft:oak_planks"], ["minecraft:oak_slab", { type: "bottom" }]
];
const values24 = Array.from({ length: 24 }, (_, i) => i % 8);
const palette3 = [["minecraft:air"], ["minecraft:stone"], ["minecraft:oak_planks"]];
const values8 = [0, 1, 2, 1, 2, 0, 1, 2];

test("Litematica: multi-region assembly, signed Size, x-fastest ordering, tight cross-word bitstream", () => {
  const bytes = makeLitematic({
    negative: regionNbt({ position: [10, 20, 30], size: [-6, 4, 1], palette: palette8, values: values24 }),
    positive: regionNbt({ position: [0, 0, 0], size: [2, 2, 2], palette: palette3, values: values8 })
  });
  const s = parseStructure(bytes, "auto", DEFAULT_IMPORT_LIMITS, { filename: "projection.litematic" });
  assert.equal(s.format, "litematic");
  assert.equal(s.sourceVersion, "Litematica format 6, Minecraft data 3955");
  assert.deepEqual(s.size, [11, 24, 31]);
  assert.equal(s.cells.length, 27);
  assert.equal(s.parserMeta.regionCount, 2);
  assert.deepEqual(s.parserMeta.regionNames, ["negative", "positive"]);
  assert.deepEqual(s.reportHints, []);
  const cell = (x, y, z) => s.cells.find((c) => c[0] === x && c[1] === y && c[2] === z);
  assert.ok(cell(6, 20, 30), "negative-size region starts from its computed minimum corner");
  assert.equal(s.palette[cell(6, 20, 30)[3]].source.name, "minecraft:stone");
  // Entry 21 starts at bit 63 and crosses into the next long; its value is 5 (dirt).
  assert.equal(s.palette[cell(8, 23, 30)[3]].source.name, "minecraft:dirt");
  assert.equal(s.palette[cell(6, 21, 30)[3]].source.name, "minecraft:oak_slab");
  assert.equal(s.palette[cell(1, 0, 0)[3]].source.name, "minecraft:stone");
  assert.equal(s.palette[cell(0, 0, 1)[3]].source.name, "minecraft:oak_planks");
  assert.equal(s.palette[cell(1, 1, 1)[3]].source.name, "minecraft:oak_planks");
  const stairs = s.palette.find((p) => p.source.name === "minecraft:oak_stairs");
  assert.equal(stairs.shape.kind, "stairs");
  assert.equal(stairs.shape.facing, "east");
  assert.equal(stairs.shape.half, "bottom");
  const placeholder = s.palette.find((p) => p.source.name === "example:unmapped_lamp");
  assert.equal(placeholder.mapping.kind, "placeholder");
  assert.equal(placeholder.tile.placeholder, true);
});

test("Litematica: later non-air region wins at overlaps and air never erases", () => {
  const p = [["minecraft:air"], ["minecraft:stone"]];
  const identical = makeLitematic({
    first: regionNbt({ position: [0, 0, 0], size: [2, 1, 1], palette: p, values: [0, 1] }),
    second: regionNbt({ position: [1, 0, 0], size: [2, 1, 1], palette: p, values: [1, 0] })
  });
  const s = parseStructure(identical, "litematic", DEFAULT_IMPORT_LIMITS);
  assert.equal(s.cells.length, 1);
  assert.deepEqual(s.cells[0].slice(0, 3), [1, 0, 0]);
  const conflict = makeLitematic({
    first: regionNbt({ position: [0, 0, 0], size: [2, 1, 1], palette: p, values: [0, 1] }),
    second: regionNbt({ position: [1, 0, 0], size: [2, 1, 1], palette: palette3, values: [2, 0] })
  });
  const merged = parseStructure(conflict, "litematic", DEFAULT_IMPORT_LIMITS);
  assert.equal(merged.cells.length, 1);
  assert.deepEqual(merged.cells[0].slice(0, 3), [1, 0, 0]);
  assert.equal(merged.palette[merged.cells[0][3]].source.name, "minecraft:oak_planks");
});

test("Litematica: short BlockStates and exploded volume fail boundedly", () => {
  const p = [["minecraft:air"], ["minecraft:stone"]];
  const r = regionNbt({ position: [0, 0, 0], size: [2, 1, 1], palette: p, values: [0, 1] });
  r.values.BlockStates.values = [];
  const bad = makeLitematic({ r });
  assert.throws(() => parseStructure(bad, "litematic", DEFAULT_IMPORT_LIMITS), /BlockStates is short/);
  const big = regionNbt({ position: [0, 0, 0], size: [-200, 200, 200], palette: p, values: [] });
  // The bit payload is intentionally invalid; size must be rejected before decoding.
  const oversized = makeLitematic({ big });
  assert.throws(() => parseStructure(oversized, "litematic", DEFAULT_IMPORT_LIMITS), /STRUCTURE_TOO_LARGE|too large|exceeds configured maximum/);
});
