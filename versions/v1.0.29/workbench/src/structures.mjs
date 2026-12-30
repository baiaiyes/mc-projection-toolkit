import {entity,isCart} from './visual27.mjs';
import { fail, assert } from "./errors.mjs";
import { decodeNbt, decompressNbtFile } from "./nbt.mjs";
import { mapBlock, paletteKey } from "./mapping.mjs";
import { checkedInt } from "./util.mjs";
import zlib from "node:zlib";

// Java DataVersions that were used by the fixture suite are deliberately explicit.
// Unknown versions are still parsed, but marked unverified in the report.
export const VERIFIED_JAVA_DATA_VERSIONS = new Set([3953, 3955, 4189, 4325]);

function asCompound(v, what) {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("BAD_STRUCTURE", `${what} must be an NBT compound`);
  return v;
}

function asList(v, what) {
  if (!Array.isArray(v)) fail("BAD_STRUCTURE", `${what} must be an NBT list`);
  return v;
}

function asInt(v, what) {
  return checkedInt(v, what);
}

function sizeFrom(value, limits) {
  asList(value, "size");
  assert(value.length === 3, "BAD_SIZE", "size must contain exactly three integers");
  const size = value.map((n, i) => asInt(n, `size[${i}]`));
  for (const n of size) {
    assert(n > 0, "BAD_SIZE", "All structure dimensions must be positive");
    assert(n <= limits.maxDimension, "STRUCTURE_TOO_LARGE", `Dimension ${n} exceeds configured maximum ${limits.maxDimension}`);
  }
  const volume = size[0] * size[1] * size[2];
  assert(Number.isSafeInteger(volume) && volume <= limits.maxVolume, "STRUCTURE_TOO_LARGE", `Volume ${volume} exceeds configured maximum ${limits.maxVolume}`);
  return { size, volume };
}

function indexToPos(index, size) {
  // Bedrock mcstructure order is X-major, then Y, then Z (Z changes fastest).
  const z = index % size[2];
  const y = Math.floor(index / size[2]) % size[1];
  const x = Math.floor(index / (size[2] * size[1]));
  return [x, y, z];
}

function parseJava(bytes, limits) {
  const raw = decompressNbtFile(bytes, limits);
  const nbt = decodeNbt(raw, { littleEndian: false, limits });
  const root = asCompound(nbt.value, "Java root");
  const { size, volume } = sizeFrom(root.size, limits);
  const dataVersion = asInt(root.DataVersion ?? root.dataVersion ?? 0, "DataVersion");
  const paletteRaw = asList(root.palette, "palette");
  assert(paletteRaw.length > 0 && paletteRaw.length <= limits.maxPalette, "BAD_PALETTE", "palette is empty or too large");
  const palette = paletteRaw.map((entry, i) => {
    asCompound(entry, `palette[${i}]`);
    assert(typeof entry.Name === "string" && entry.Name.length > 0, "BAD_PALETTE", `palette[${i}].Name must be a string`);
    const states = entry.Properties == null ? {} : asCompound(entry.Properties, `palette[${i}].Properties`);
    return { name: entry.Name, states };
  });
  const blocksRaw = asList(root.blocks ?? [], "blocks");
  assert(blocksRaw.length <= volume, "TOO_MANY_BLOCKS", "Java block list is larger than the structure volume");
  const seen = new Set();
  const blocks = [];
  const blockEntities = [];
  for (let i = 0; i < blocksRaw.length; i++) {
    const b = asCompound(blocksRaw[i], `blocks[${i}]`);
    const pos = asList(b.pos, `blocks[${i}].pos`);
    assert(pos.length === 3, "BAD_BLOCK_POSITION", `blocks[${i}].pos must have three entries`);
    const [x, y, z] = pos.map((n, j) => asInt(n, `blocks[${i}].pos[${j}]`));
    assert(x >= 0 && y >= 0 && z >= 0 && x < size[0] && y < size[1] && z < size[2], "BLOCK_OUT_OF_BOUNDS", `Block position ${x},${y},${z} is outside the structure`);
    const state = asInt(b.state, `blocks[${i}].state`);
    assert(state >= 0 && state < palette.length, "BAD_PALETTE_INDEX", `blocks[${i}].state ${state} is outside the palette`);
    const key = x + "," + y + "," + z;
    assert(!seen.has(key), "DUPLICATE_BLOCK", `Java structure contains two blocks at ${key}`);
    seen.add(key);
    
    blocks.push({ x, y, z, paletteIndex: state });
    if (b.nbt && typeof b.nbt === "object") {
      const id = typeof b.nbt.id === "string" ? b.nbt.id : typeof b.nbt.Id === "string" ? b.nbt.Id : "unknown";
      blockEntities.push({ x, y, z, type: id });
    }
  }
  assert(blockEntities.length <= limits.maxBlockEntities, "TOO_MANY_BLOCK_ENTITIES", "Block entity count exceeds configured maximum");
  const entitiesRaw = asList(root.entities ?? [], "entities");
  assert(entitiesRaw.length <= limits.maxEntities, "TOO_MANY_ENTITIES", "Entity count exceeds configured maximum");
  const entities = entitiesRaw.map((e, i) => {
    if (!e || typeof e !== "object") return { type: "unknown", pos: null };
    const id = e.nbt && typeof e.nbt.id === "string" ? e.nbt.id : "unknown";
    let pos = null;
    if (Array.isArray(e.pos) && e.pos.length >= 3 && e.pos.slice(0, 3).every((n) => typeof n === "number" && Number.isFinite(n))) {
      pos = e.pos.slice(0, 3).map((n) => Math.round(n * 1000) / 1000);
    }
    return entity(id,pos,e.nbt?.Rotation?.[0],null,size);
  });
  return {
    format: "java", sourceVersion: `DataVersion ${dataVersion}`, dataVersion,
    size, palette, blocks, blockEntities, entities,
    meta: { dataVersion, blockCountInFile: blocks.length, volume, compressed: raw !== bytes }
  };
}

function vector3Int(value, what) {
  const v = asCompound(value, what);
  return [asInt(v.x, `${what}.x`), asInt(v.y, `${what}.y`), asInt(v.z, `${what}.z`)];
}

function litematicPalette(raw, regionName, limits) {
  const list = asList(raw, `${regionName}.BlockStatePalette`);
  assert(list.length > 0 && list.length <= limits.maxPalette, "BAD_PALETTE", `${regionName}: palette is empty or too large`);
  return list.map((entry, i) => {
    asCompound(entry, `${regionName}.BlockStatePalette[${i}]`);
    assert(typeof entry.Name === "string" && entry.Name.length > 0, "BAD_PALETTE", `${regionName}: palette[${i}].Name must be a string`);
    const states = entry.Properties == null ? {} : asCompound(entry.Properties, `${regionName}.palette[${i}].Properties`);
    return { name: entry.Name, states };
  });
}

function isLitematicAir(name) {
  return name === "minecraft:air" || name === "minecraft:cave_air" || name === "minecraft:void_air";
}

/**
 * Tight Litematica bit array: palette identifiers are packed LSB-first into
 * big-endian signed 64-bit longs, with entries allowed to straddle two longs.
 * Width is at least two bits (unlike Minecraft's padded BitStorage).
 */
function readLitematicIndex(longs, bits, index, mask) {
  const bitOffset = index * bits;
  const wordIndex = Math.floor(bitOffset / 64);
  const shift = bitOffset - wordIndex * 64;
  let value = longs[wordIndex] >> BigInt(shift);
  if (shift + bits > 64) value |= longs[wordIndex + 1] << BigInt(64 - shift);
  return Number(value & mask);
}

/**
 * Adapter for Litematica `.litematic` (Java projection mod). One file may hold
 * several Regions with signed Position/Size and independently packed palettes.
 * They are assembled into one canonical structure in the union bounding box.
 */
function parseLitematic(bytes, limits) {
  const raw = decompressNbtFile(bytes, limits);
  const nbt = decodeNbt(raw, { littleEndian: false, limits });
  const root = asCompound(nbt.value, "Litematica root");
  const regionsRaw = asCompound(root.Regions, "Litematica Regions");
  const regionNames = Object.keys(regionsRaw);
  assert(regionNames.length > 0, "BAD_LITEMATIC", "Litematica file has no Regions");
  const version = asInt(root.Version ?? 0, "Litematica Version");
  const dataVersion = asInt(root.MinecraftDataVersion ?? 0, "MinecraftDataVersion");
  const metadata = root.Metadata && typeof root.Metadata === "object" && !Array.isArray(root.Metadata) ? root.Metadata : {};
  const regions = [];
  const unionMin = [Infinity, Infinity, Infinity];
  const unionMax = [-Infinity, -Infinity, -Infinity];
  for (const regionName of regionNames) {
    const r = asCompound(regionsRaw[regionName], `Regions.${regionName}`);
    const position = vector3Int(r.Position, `${regionName}.Position`);
    const signed = vector3Int(r.Size, `${regionName}.Size`);
    const dims = signed.map((n) => Math.abs(n));
    for (let i = 0; i < 3; i++) assert(dims[i] > 0, "BAD_LITEMATIC", `${regionName}: Region Size must be non-zero on all axes`);
    // Negative Size means the region extends from Position toward the negative
    // direction. Litematica stores blocks relative to this minimum corner.
    const min = signed.map((s, i) => (s < 0 ? position[i] + s + 1 : position[i]));
    const max = min.map((v, i) => v + dims[i] - 1);
    for (let i = 0; i < 3; i++) { unionMin[i] = Math.min(unionMin[i], min[i]); unionMax[i] = Math.max(unionMax[i], max[i]); }
    regions.push({ regionName, min, position, dims, raw: r });
  }
  const size = unionMin.map((v, i) => unionMax[i] - v + 1);
  for (const n of size) assert(n <= limits.maxDimension, "STRUCTURE_TOO_LARGE", `Litematica assembled dimension ${size.join("x")} exceeds configured maximum per axis ${limits.maxDimension}`);
  const volume = size[0] * size[1] * size[2];
  assert(Number.isSafeInteger(volume) && volume <= limits.maxVolume, "STRUCTURE_TOO_LARGE", `Litematica assembled volume ${volume} exceeds configured maximum ${limits.maxVolume}`);

  // Original global palette order is irrelevant to rendering. Keep the first
  // occurrence of each state in region/file order and deduplicate repeated states.
  const rawPalette = [];
  const byState = new Map();
  const packedBlocks = new Map();
  const blockEntities = [];
  const parsedEntities = [];
  let blockEntityCount = 0;
  let entityCount = 0;
  for (const region of regions) {
    const { regionName, min, dims, raw: r } = region;
    const localPalette = litematicPalette(r.BlockStatePalette, regionName, limits);
    const remap = new Array(localPalette.length);
    for (let i = 0; i < localPalette.length; i++) {
      const p = localPalette[i];
      const key = paletteKey(p.name, p.states);
      let globalIndex = byState.get(key);
      if (globalIndex === undefined) {
        globalIndex = rawPalette.length;
        rawPalette.push(p);
        byState.set(key, globalIndex);
      }
      remap[i] = globalIndex;
    }
    const regionVolume = dims[0] * dims[1] * dims[2];
    const regionVolumeSafe = Number.isSafeInteger(regionVolume) ? regionVolume : 0;
    assert(regionVolumeSafe > 0 && regionVolumeSafe <= limits.maxVolume, "STRUCTURE_TOO_LARGE", `${regionName}: Region volume is too large`);
    const bits = Math.max(2, Math.ceil(Math.log2(localPalette.length)));
    const stateRaw = r.BlockStates == null ? [] : r.BlockStates;
    assert(Array.isArray(stateRaw), "BAD_LITEMATIC", `${regionName}.BlockStates must be a long array`);
    const needLongs = Math.ceil((regionVolumeSafe * bits) / 64);
    assert(stateRaw.length >= needLongs, "BAD_LITEMATIC_DATA", `${regionName}: BlockStates is short (${stateRaw.length} longs, need ${needLongs})`);
    const longs = new Array(needLongs);
    for (let i = 0; i < needLongs; i++) {
      assert(typeof stateRaw[i] === "bigint", "BAD_LITEMATIC_DATA", `${regionName}.BlockStates[${i}] is not a long`);
      longs[i] = BigInt.asUintN(64, stateRaw[i]);
    }
    const mask = (1n << BigInt(bits)) - 1n;
    const [dx, dy, dz] = dims;
    const plane = dx * dz;
    for (let index = 0; index < regionVolumeSafe; index++) {
      const localIndex = readLitematicIndex(longs, bits, index, mask);
      assert(localIndex >= 0 && localIndex < localPalette.length, "BAD_PALETTE_INDEX", `${regionName}: palette index ${localIndex} at ${index} is outside palette size ${localPalette.length}`);
      const entry = localPalette[localIndex];
      if (isLitematicAir(entry.name)) continue;
      // Litematica stores x fastest, then z, then y.
      const lx = index % dx;
      const lz = Math.floor(index / dx) % dz;
      const ly = Math.floor(index / plane);
      const x = min[0] + lx - unionMin[0];
      const y = min[1] + ly - unionMin[1];
      const z = min[2] + lz - unionMin[2];
      assert(x >= 0 && y >= 0 && z >= 0 && x < size[0] && y < size[1] && z < size[2], "BLOCK_OUT_OF_BOUNDS", `${regionName}: block ${lx},${ly},${lz} escapes assembled bounds`);
      const paletteIndex = remap[localIndex];
      const key = x + "," + y + "," + z;
      const previous = packedBlocks.get(key);
      if (previous !== undefined) {
        // Multiple Litematica regions may intentionally overlap. The later
        // non-air region wins (air is skipped above and never erases a block),
        // matching Litematica's in-memory region merge order.
      }
      packedBlocks.set(key, paletteIndex);
    }
    const tileEntities = Array.isArray(r.TileEntities) ? r.TileEntities : [];
    blockEntityCount += tileEntities.length;
    for (const te of tileEntities) {
      if (te && typeof te === "object") blockEntities.push({ x: 0, y: 0, z: 0, type: typeof te.id === "string" ? te.id : typeof te.Id === "string" ? te.Id : "unknown" });
    }
    const entities = Array.isArray(r.Entities) ? r.Entities : [];
    entityCount += entities.length;
    for (const e of entities) {
      if (!e || typeof e !== "object") { parsedEntities.push({ type: "unknown", pos: null }); continue; }
      const id = typeof e.id === "string" ? e.id : typeof e.Id === "string" ? e.Id : "unknown";
      // Litematica 1.20+ entity Pos can be region-relative (and older files may
      // useworld offsets); keep the source position for diagnostics only.
      const pos = Array.isArray(e.Pos) && e.Pos.length >= 3 && e.Pos.slice(0, 3).every((n) => typeof n === "number" && Number.isFinite(n))
        ? e.Pos.slice(0, 3).map((n) => Math.round(n * 1000) / 1000) : null;
      parsedEntities.push(entity(id,isCart(id)&&pos?pos.map((v,i)=>v+region.position[i]-unionMin[i]):pos,e.Rotation?.[0],null,size));
    }
    region.blocks = regionVolumeSafe;
  }
  assert(blockEntityCount <= limits.maxBlockEntities, "TOO_MANY_BLOCK_ENTITIES", `Litematica block entity count ${blockEntityCount} exceeds configured maximum ${limits.maxBlockEntities}`);
  assert(entityCount <= limits.maxEntities, "TOO_MANY_ENTITIES", `Litematica entity count ${entityCount} exceeds configured maximum ${limits.maxEntities}`);
  const blocks = [];
  for (const [key, paletteIndex] of packedBlocks) {
    const [x, y, z] = key.split(",").map(Number);
    blocks.push({ x, y, z, paletteIndex });
  }
  assert(rawPalette.length <= limits.maxPalette, "BAD_PALETTE", `Litematica combined palette has ${rawPalette.length} states, above configured maximum ${limits.maxPalette}`);
  return {
    format: "litematic",
    sourceVersion: `Litematica format ${version}, Minecraft data ${dataVersion}`,
    dataVersion,
    size,
    palette: rawPalette,
    blocks,
    blockEntities,
    entities: parsedEntities,
    meta: {
      litematicVersion: version, dataVersion, regionCount: regions.length,
      regionNames: regions.map((r) => r.regionName), regionStats: regions.map((r) => ({ name: r.regionName, min: r.min, size: r.dims, blocks: r.blocks })),
      name: typeof metadata.Name === "string" ? metadata.Name : "",
      author: typeof metadata.Author === "string" ? metadata.Author : "",
      description: typeof metadata.Description === "string" ? metadata.Description : "",
      volume, compressed: raw !== bytes, blockEntitiesOmitted: blockEntities.length, entitiesOmitted: entityCount
    }
  };
}

function decodePositionKey(key) {
  if (typeof key !== "string") return null;
  const parts = key.split(",").map((s) => Number(s));
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  return parts;
}

function parseMcstructure(bytes, limits) {
  const raw = decompressNbtFile(bytes, limits);
  const nbt = decodeNbt(raw, { littleEndian: true, limits });
  const root = asCompound(nbt.value, "mcstructure root");
  const { size, volume } = sizeFrom(root.size, limits);
  const formatVersion = asInt(root.format_version, "format_version");
  assert(formatVersion === 1 || formatVersion === 2, "UNSUPPORTED_MCSTRUCTURE_VERSION", `Unsupported mcstructure format_version ${formatVersion}; expected 1 or 2`);
  const compression = root.compression === undefined ? 0 : asInt(root.compression, "compression");
  assert(compression === 0 || compression === 1, "BAD_MCSTRUCTURE_COMPRESSION", "compression must be 0, 1, or omitted");
  let structure;
  if (compression === 1) {
    assert(Array.isArray(root.structure), "BAD_MCSTRUCTURE_COMPRESSION", "Compressed mcstructure must store structure as a byte array");
    const compressed = Buffer.from(root.structure.map((b) => b & 255));
    let inner;
    try {
      inner = zlib.inflateSync(compressed, { maxOutputLength: limits.maxUncompressedBytes });
    } catch (err) {
      fail("BAD_MCSTRUCTURE_COMPRESSION", `Unable to inflate structure zlib payload: ${err.message}`);
    }
    const innerNbt = decodeNbt(inner, { littleEndian: true, limits });
    structure = asCompound(innerNbt.value, "compressed structure");
  } else structure = asCompound(root.structure, "structure");
  const paletteContainer = asCompound(structure.palette, "structure.palette");
  const paletteDefault = paletteContainer.default;
  let paletteRaw;
  let blockPositionData = null;
  if (Array.isArray(paletteDefault)) {
    // Early 1.x files stored the list directly under palette.default.
    paletteRaw = asList(paletteDefault, "structure.palette.default");
    blockPositionData = paletteContainer.block_position_data ?? structure.block_position_data ?? null;
  } else {
    const pal = asCompound(paletteDefault, "structure.palette.default");
    paletteRaw = asList(pal.block_palette, "structure.palette.default.block_palette");
    blockPositionData = pal.block_position_data ?? structure.block_position_data ?? null;
  }
  assert(paletteRaw.length > 0 && paletteRaw.length <= limits.maxPalette, "BAD_PALETTE", "Bedrock palette is empty or too large");
  const palette = paletteRaw.map((entry, i) => {
    asCompound(entry, `palette[${i}]`);
    assert(typeof entry.name === "string" && entry.name.length > 0, "BAD_PALETTE", `palette[${i}].name must be a string`);
    const states = entry.states == null ? {} : asCompound(entry.states, `palette[${i}].states`);
    return { name: entry.name, states };
  });
  const indices = asList(structure.block_indices, "structure.block_indices");
  assert(indices.length >= 1, "BAD_STRUCTURE", "block_indices must have at least one layer");
  assert(indices.length <= 2 || (formatVersion === 1 && indices.length <= 16), "BAD_STRUCTURE", "block_indices has too many layers");
  for (let l = 0; l < indices.length; l++) {
    assert((Array.isArray(indices[l]) || indices[l] instanceof Int32Array) && indices[l].length === volume, "BAD_BLOCK_INDICES", `block_indices layer ${l} must contain exactly ${volume} entries`);
  }
  const blocks = [];
  const seen = new Set();
  let extraLayerValues = 0;const printerBlocked=(Array.isArray(structure.lm_wet)||structure.lm_wet instanceof Int32Array)?Array.from(structure.lm_wet).filter(n=>Number.isInteger(n)&&n>=0&&n<volume):[];
  const waterCells=new Set(printerBlocked);
  for (let i = 0; i < volume; i++) {
    const state = indices[0][i];
    if(state===-1 || palette[state]?.name==="minecraft:air") continue;
    if(blocks.length>=limits.maxBlocks)fail("SOURCE_TOO_COMPLEX","超过 200000 个非空气方块");
    assert(Number.isInteger(state), "BAD_BLOCK_INDICES", `block_indices[0][${i}] is not an integer`);
    if (state === -1) continue;
    assert(state >= 0 && state < palette.length, "BAD_PALETTE_INDEX", `block_indices[0][${i}] ${state} is outside the palette`);
    const [x, y, z] = indexToPos(i, size);
    for(let l=1;l<indices.length;l++){
     const n=indices[l][i];if(n===-1)continue;
     assert(Number.isInteger(n)&&n>=0&&n<palette.length,'BAD_PALETTE_INDEX','附加层方块索引无效');
     const id=palette[n].name;
     if(id==='minecraft:air')continue;
     if(id==='minecraft:water'||id==='minecraft:flowing_water')waterCells.add(i);
     printerBlocked.push(i);
    }
    blocks.push({ x, y, z, paletteIndex: state });

  }
  for (let l = 1; l < indices.length; l++) {
    for (const v of indices[l]) {
      if (Number.isInteger(v) && v !== -1) extraLayerValues++;
    }
  }
  const blockEntities = [];
  const bpd = blockPositionData;
  if (bpd && typeof bpd === "object" && !Array.isArray(bpd)) {
    for (const [key, value] of Object.entries(bpd)) {
      const flatIndex = Number(key);
      let pos = Number.isInteger(flatIndex) && flatIndex >= 0 && flatIndex < volume ? indexToPos(flatIndex, size) : null;
      // Tolerate a few third-party writers that used an "x,y,z" key.
      if (!pos) pos = decodePositionKey(key);
      if (!pos) continue;
      const [x, y, z] = pos;
      const data = value && typeof value === "object" && value.block_entity_data && typeof value.block_entity_data === "object" ? value.block_entity_data : value;
      const type = data && typeof data === "object" ? data.id ?? data.type ?? "unknown" : "unknown";
      blockEntities.push({ x, y, z, type: typeof type === "string" ? type : String(type) });
      assert(blockEntities.length <= limits.maxBlockEntities, "TOO_MANY_BLOCK_ENTITIES", "Block entity count exceeds configured maximum");
    }
  }
  const entitiesRaw = Array.isArray(structure.entities) ? structure.entities : [];
  assert(entitiesRaw.length <= limits.maxEntities, "TOO_MANY_ENTITIES", "Entity count exceeds configured maximum");
  const entities = entitiesRaw.map((e) => {
    if (!e || typeof e !== "object") return { type: "unknown", pos: null };
    const rawPos=e.Pos??e.pos;const pos=Array.isArray(rawPos)&&rawPos.length>=3&&rawPos.slice(0,3).every(Number.isFinite)?rawPos.slice(0,3).map(n=>Math.round(n*1000)/1000):null;
    return entity(e.identifier??e.id??"unknown",pos,e.Rotation?.[0],root.structure_world_origin,size);
  });
  return {
    format: "mcstructure", sourceVersion: `format_version ${formatVersion}${compression === 1 ? " (compressed structure)" : ""}`, dataVersion: null,
    size, palette, blocks, blockEntities, entities,
    meta: { formatVersion, compression, layers: indices.length, extraLayerValues, waterCells:[...waterCells],printerBlocked:[...new Set(printerBlocked)], volume, compressed: raw !== bytes, structureWorldOrigin: root.structure_world_origin ?? null }
  };
}

export function detectFormat(bytes, filename = "") {
  if (!Buffer.isBuffer(bytes)) fail("BAD_INPUT", "Expected Buffer");
  let raw = decompressNbtFile(bytes, { maxUncompressedBytes: 64 * 1024 * 1024 });
  if (raw.length < 3) fail("BAD_INPUT", "Input is too short to be an NBT file");
  const rootType = raw[0];
  if (rootType !== 10) fail("BAD_INPUT", "NBT root is not a compound");
  const nameLen = raw.readUInt16BE(1);
  if (3 + nameLen > raw.length) fail("BAD_INPUT", "Malformed NBT root name");
  const lower = filename.toLowerCase();
  // Bedrock structure files use LE NBT and normally an empty root name. A Java structure
  // has a non-empty compound where "DataVersion" and "size" are siblings. The caller can
  // still force --format when a producer writes an unusual root layout.
  if (lower.endsWith(".mcstructure")) return "mcstructure";
  if (lower.endsWith(".litematic")) return "litematic";
  if (lower.endsWith(".nbt")) return "java";
  return "unknown";
}

/**
 * Parse a supported format into a compact canonical structure.
 * `format` is "java", "mcstructure" or "litematic".
 */
export function parseStructure(bytes, format, limits, options = {}) {
  if (format === "auto" || format === "unknown") {
    const guessed = detectFormat(bytes, options.filename || "");
    if (guessed === "unknown") fail("UNKNOWN_FORMAT", "Cannot infer format from filename; pass --format java, mcstructure or litematic");
    format = guessed;
  }
  if (format !== "java" && format !== "mcstructure" && format !== "litematic") fail("BAD_FORMAT", `Unsupported structure format ${format}`);
  const parsed = format === "java" ? parseJava(bytes, limits) : format === "mcstructure" ? parseMcstructure(bytes, limits) : parseLitematic(bytes, limits);
  return normalizeParsed(parsed, limits);
}

function mappingCounts() {
  return { exact: 0, approximate: 0, native: 0, placeholder: 0, skipped: 0 };
}

function normalizeParsed(parsed, limits) {
  const { size, palette: rawPalette, blocks: rawBlocks } = parsed;
  const palette = [];
  const tileSpecs = new Map();
  const skipped = [];
  const byRawPaletteIndex = new Array(rawPalette.length).fill(-1);
  const byKey = new Map();
  const blockCounts = mappingCounts();
  const paletteCounts = mappingCounts();

  for (let i = 0; i < rawPalette.length; i++) {
    const p = rawPalette[i];
    // Normalize states once for both palette identity and mapping caches.
    const key = paletteKey(p.name, p.states);
    let pIndex = byKey.get(key);
    if (pIndex === undefined) {
      const mapped = mapBlock(parsed.format, p.name, p.states);
      if (mapped.skip) {
        skipped.push({ paletteIndex: i, sourceName: p.name, states: p.states, reason: mapped.reason });
        byRawPaletteIndex[i] = -1;
        paletteCounts.skipped++;
        continue;
      }
      pIndex = palette.length;
      byKey.set(key, pIndex);
      palette.push({
        index: pIndex,
        key,
        source: { name: p.name, states: p.states },
        bedrock: mapped.bedrock,
        shape: mapped.shape,
        tile: mapped.tile,
        mapping: mapped.mapping
      });
      paletteCounts[mapped.mapping.kind] = (paletteCounts[mapped.mapping.kind] || 0) + 1;
      const tk = mapped.tile.key;
      let tile = tileSpecs.get(tk);
      if (!tile) {
        tile = { key: tk, color: mapped.tile.color, candidates: mapped.tile.candidates, placeholder: !!mapped.tile.placeholder };
        tileSpecs.set(tk, tile);
      } else if (tile.placeholder !== !!mapped.tile.placeholder) {
        tile.placeholder = tile.placeholder || !!mapped.tile.placeholder;
      }
    }
    byRawPaletteIndex[i] = pIndex;
  }

  const cells = [];
  const skippedBlockCounts = new Map();
  for (const b of rawBlocks) {
    const pIndex = byRawPaletteIndex[b.paletteIndex];
    if (pIndex < 0) {
      const k = String(b.paletteIndex);
      skippedBlockCounts.set(k, (skippedBlockCounts.get(k) || 0) + 1);
      blockCounts.skipped++;
      continue;
    }
    cells.push([b.x, b.y, b.z, pIndex]);
    const kind = palette[pIndex].mapping.kind;
    blockCounts[kind] = (blockCounts[kind] || 0) + 1;
  }
  assert(cells.length <= limits.maxBlocks, "SOURCE_TOO_COMPLEX", `Structure has ${cells.length} non-air blocks; configured maximum is ${limits.maxBlocks}`);
  // Keep deterministic palette/tile ordering for stable pack output.
  const tiles = [...tileSpecs.values()].sort((a, b) => (a.placeholder === b.placeholder ? a.key.localeCompare(b.key) : a.placeholder ? 1 : -1));
  const tileIndexByKey = new Map(tiles.map((t, i) => [t.key, i]));
  for (const p of palette) {
    p.tileIndex = tileIndexByKey.get(p.tile.key);
    // Geometry only needs key/index; retain candidates for the atlas builders.
    delete p.tile.candidates;
  }
  const reportPalette = palette.map((p) => ({
    index: p.index,
    key: p.key,
    source: p.source,
    bedrock: p.bedrock,
    mapping: p.mapping,
    shape: p.shape,
    tile: { key: p.tile.key, color: p.tile.color, tileIndex: p.tileIndex }
  }));
  const skippedWithCount = skipped.map((s) => ({
    ...s,
    blocks: skippedBlockCounts.get(String(s.paletteIndex)) ?? 0
  }));
  return {
    format: parsed.format,
    sourceVersion: parsed.sourceVersion,
    dataVersion: parsed.dataVersion ?? null,
    size,
    palette,
    tiles,
    cells,
    blockEntities: parsed.blockEntities,
    entities: parsed.entities,
    stats: {
      volume: size[0] * size[1] * size[2],
      blocks: cells.length,
      skippedBlocks: blockCounts.skipped,
      paletteEntries: palette.length,
      skippedPaletteEntries: skipped.length,
      mappingByBlocks: blockCounts,
      mappingByPalette: paletteCounts,
      tiles: tiles.length
    },
    paletteReport: reportPalette,
    skippedPalette: skippedWithCount,
    parserMeta: parsed.meta,
    reportHints: [
      ...((parsed.format === "java" || parsed.format === "litematic") && parsed.dataVersion != null && !VERIFIED_JAVA_DATA_VERSIONS.has(parsed.dataVersion)
        ? [`Java DataVersion ${parsed.dataVersion} is not in the verified fixture list; name-preserving mappings are best-effort and marked approximate.`]
        : []),
      ...(parsed.format === "litematic" && ![6, 7].includes(parsed.meta?.litematicVersion) ? [`Litematica format version ${parsed.meta?.litematicVersion} is outside the verified versions 6/7; tight bitstream decoding remains strict but should be verified on a real file.`] : []),
      ...(parsed.format === "litematic" && parsed.entities?.length > 0 ? [`${parsed.entities.length} source entities recorded. Supported minecarts render as static geometry when positions are valid.`] : []),
      ...(parsed.meta?.extraLayerValues > 0 ? [`${parsed.meta.extraLayerValues} secondary layer entries found. Water complements the primary shape. Other secondary blocks are not rendered.`] : [])
    ]
  };
}

