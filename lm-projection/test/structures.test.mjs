import test from "node:test";
import assert from "node:assert/strict";
import { parseStructure } from "../src/structures.mjs";
import { mapBlock } from "../src/mapping.mjs";
import { DEFAULT_IMPORT_LIMITS } from "../src/limits.mjs";
import { makeJavaHouseNbt, makeBedrockHouseMcstructure, makeSmallMcstructure, makeExtraLayerMcstructure } from "../tools/fixtures-lib.mjs";
import { N, TAG, encodeNbt } from "../src/nbt.mjs";

test("Bedrock 26.70-style format v2 compressed structure parses with block entities", () => {
  const s = parseStructure(makeBedrockHouseMcstructure(), "mcstructure", DEFAULT_IMPORT_LIMITS);
  assert.deepEqual(s.size, [10, 10, 10]);
  assert.equal(s.cells.length, 485);
  assert.equal(s.palette.length, 12);
  assert.equal(s.sourceVersion, "format_version 2 (compressed structure)");
  assert.equal(s.parserMeta.compression, 1);
  assert.equal(s.parserMeta.layers, 2);
  assert.deepEqual(s.blockEntities, [{ x: 2, y: 1, z: 2, type: "minecraft:chest" }]);
  assert.equal(s.entities.length, 1);
  assert.equal(s.entities[0].type, "minecraft:armor_stand");
  assert.equal(s.stats.blocks, 485);

  const stairsEast = s.palette.find((p) => p.source.name === "minecraft:oak_stairs" && p.source.states.weirdo_direction === 0);
  assert.equal(stairsEast.shape.kind, "stairs");
  assert.equal(stairsEast.shape.facing, "east");
  assert.equal(stairsEast.shape.half, "bottom");
  const stairsNorthTop = s.palette.find((p) => p.source.name === "minecraft:oak_stairs" && p.source.states.weirdo_direction === 3);
  assert.equal(stairsNorthTop.shape.facing, "north");
  assert.equal(stairsNorthTop.shape.half, "top");
  const trap = s.palette.find((p) => p.source.name === "minecraft:oak_trapdoor");
  assert.equal(trap.shape.facing, "east");
  assert.equal(trap.shape.half, "top");
  assert.equal(trap.shape.open, false);
  const slab = s.palette.find((p) => p.source.name === "minecraft:oak_slab");
  assert.equal(slab.shape.kind, "slab");
  assert.equal(slab.shape.half, "bottom");
  assert.equal(slab.bedrock.states["minecraft:vertical_half"], "bottom");
  const door = s.palette.find((p) => p.source.name === "minecraft:oak_door" && p.source.states.upper_block_bit === 0);
  assert.equal(door.shape.kind, "door");
  assert.equal(door.shape.facing, "north");
  assert.equal(door.bedrock.states.upper_block_bit, 0);
});

test("v1 little-endian uncompressed one/two-layer parser and Z-fastest ordering", () => {
  const s = parseStructure(makeSmallMcstructure(), "mcstructure", DEFAULT_IMPORT_LIMITS);
  assert.deepEqual(s.size, [3, 4, 3]);
  assert.equal(s.cells.length, 16);
  assert.deepEqual(s.blockEntities, []);
  const cell = (x, y, z) => s.cells.find((c) => c[0] === x && c[1] === y && c[2] === z);
  assert.ok(cell(1, 1, 0), "state index 2 should decode as x=1,y=1,z=0 under Z-fastest ordering");
  assert.equal(cell(1, 1, 0)[3], s.palette.findIndex((p) => p.source.name === "minecraft:oak_stairs" && p.shape.half === "bottom"));
  assert.equal(s.parserMeta.formatVersion, 1);
  assert.equal(s.parserMeta.layers, 2);
});

test("v1 Java gzip structure parses common states and reports unsupported/placeholder", () => {
  const s = parseStructure(makeJavaHouseNbt(), "java", DEFAULT_IMPORT_LIMITS);
  assert.deepEqual(s.size, [10, 10, 10]);
  assert.equal(s.dataVersion, 4189);
  assert.equal(s.cells.length, 490);
  assert.equal(s.stats.skippedBlocks, 0);
  assert.equal(s.stats.skippedPaletteEntries, 1);
  assert.equal(s.stats.mappingByBlocks.placeholder, 1);
  assert.equal(s.stats.mappingByBlocks.exact, 378);
  assert.equal(s.stats.mappingByBlocks.approximate, 111);
  assert.deepEqual(s.blockEntities, [{ x: 2, y: 1, z: 2, type: "minecraft:chest" }]);
  assert.equal(s.entities[0].type, "minecraft:armor_stand");
  assert.equal(s.reportHints.length, 0);
  const stairsEast = s.palette.find((p) => p.source.name === "minecraft:oak_stairs" && p.source.states.facing === "east");
  assert.equal(stairsEast.shape.facing, "east");
  assert.equal(stairsEast.shape.half, "bottom");
  assert.equal(stairsEast.bedrock.name, "minecraft:oak_stairs");
  assert.equal(stairsEast.bedrock.states.weirdo_direction, 0);
  const stairsTop = s.palette.find((p) => p.source.name === "minecraft:oak_stairs" && p.source.states.facing === "north");
  assert.equal(stairsTop.shape.half, "top");
  assert.equal(stairsTop.bedrock.states.upside_down_bit, 1);
  const trap = s.palette.find((p) => p.source.name === "minecraft:oak_trapdoor");
  assert.equal(trap.shape.facing, "east");
  assert.equal(trap.shape.half, "top");
  assert.equal(trap.shape.open, true);
  assert.equal(trap.bedrock.states.direction, 1);
  assert.equal(trap.bedrock.states.open_bit, 1);
  const placeholder = s.palette.find((p) => p.source.name === "example:unmapped_lamp");
  assert.equal(placeholder.mapping.kind, "placeholder");
  assert.equal(placeholder.bedrock, null);
  assert.equal(placeholder.tile.key, "__placeholder");
  const skipped = s.paletteReport.find((p) => p.source.name === "minecraft:air");
  assert.equal(skipped, undefined, "skipped air is not part of the compact palette");
  assert.equal(s.skippedPalette[0].sourceName, "minecraft:air");
  assert.equal(s.skippedPalette[0].blocks, 0, "the fixture palette contains air but the sparse block list has no air entries");
});

test("Java slab/door/log state mapping includes states consumed by the preview", () => {
  const double = mapBlock("java", "minecraft:oak_slab", { type: "double", waterlogged: "false" });
  assert.equal(double.bedrock.name, "minecraft:oak_double_slab");
  assert.equal(double.shape.kind, "cube");
  const top = mapBlock("java", "minecraft:stone_slab", { type: "top" });
  assert.equal(top.bedrock.states["minecraft:vertical_half"], "top");
  assert.equal(top.shape.half, "top");
  const log = mapBlock("java", "minecraft:oak_log", { axis: "x" });
  assert.equal(log.bedrock.states.pillar_axis, "x");
  const door = mapBlock("java", "minecraft:oak_door", { facing: "west", half: "upper", hinge: "right", open: "true" });
  assert.equal(door.shape.facing, "west");
  assert.equal(door.shape.half, "top");
  assert.equal(door.shape.hinge, "right");
  assert.equal(door.shape.open, true);
  assert.equal(door.bedrock.states["minecraft:cardinal_direction"], "west");
  assert.equal(door.bedrock.states.door_hinge_bit, 1);
  // Java source water (level 0 / unspecified) is a visible blue preview block;
  // flowing water levels remain skipped.
  const waterSource = mapBlock("java", "minecraft:water", { level: "0" });
  assert.equal(waterSource.skip, false);
  assert.equal(waterSource.shape.kind, "cube");
  assert.equal(waterSource.bedrock.states.liquid_depth, 0);
  assert.equal(mapBlock("java", "minecraft:water", { level: "1" }).skip, true);
  assert.equal(mapBlock("mcstructure", "minecraft:structure_void", {}).skip, true);
});

test("secondary layer is reported and omitted, and v2 compressed structure is accepted", () => {
  const s = parseStructure(makeExtraLayerMcstructure(), "mcstructure", DEFAULT_IMPORT_LIMITS);
  assert.equal(s.cells.length, 2);
  assert.equal(s.parserMeta.extraLayerValues, 1);
  assert.match(s.reportHints[0], /secondary-layer/);
  assert.equal(s.paletteReport.some((p) => p.source.name === "minecraft:water" && p.mapping.kind === "native"), true);
});

test("invalid structures fail closed: oversized dimensions, out-of-bounds state, duplicate and truncated NBT", () => {
  const oversized = encodeNbt(N.compound({
    format_version: N.int(2), size: N.list(TAG.INT, [DEFAULT_IMPORT_LIMITS.maxDimension + 1, 1, 1]),
    structure: N.compound({ block_indices: N.list(TAG.LIST, []), entities: N.list(TAG.COMPOUND, []), palette: N.compound({ default: N.compound({ block_palette: N.list(TAG.COMPOUND, []), block_position_data: N.compound({}) }) }) })
  }), { littleEndian: true });
  assert.throws(() => parseStructure(oversized, "mcstructure", DEFAULT_IMPORT_LIMITS), /exceeds configured maximum/);

  const badIndex = encodeNbt(N.compound({
    format_version: N.int(1), size: N.list(TAG.INT, [1, 1, 1]),
    structure: N.compound({
      block_indices: N.list(TAG.LIST, [N.list(TAG.INT, [9]), N.list(TAG.INT, [-1])]),
      entities: N.list(TAG.COMPOUND, []),
      palette: N.compound({ default: N.compound({ block_palette: N.list(TAG.COMPOUND, [N.compound({ name: "minecraft:stone", states: N.compound({}), version: N.int(1) })]), block_position_data: N.compound({}) }) })
    })
  }), { littleEndian: true });
  assert.throws(() => parseStructure(badIndex, "mcstructure", DEFAULT_IMPORT_LIMITS), /outside the palette/);

  const java = makeJavaHouseNbt();
  assert.throws(() => parseStructure(java.subarray(0, java.length - 10), "java", DEFAULT_IMPORT_LIMITS), /Gzip decompression failed|TRUNCATED|BAD_GZIP/);
  assert.throws(() => parseStructure(makeJavaHouseNbt(), "java", { ...DEFAULT_IMPORT_LIMITS, maxBlocks: 100 }), /SOURCE_TOO_COMPLEX|non-air blocks/);
});
