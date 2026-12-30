import fs from "node:fs";
import path from "node:path";
import { decodeNbt, decompressNbtFile } from "./nbt.mjs";
import { DEFAULT_IMPORT_LIMITS } from "./limits.mjs";
import { jsonPretty } from "./util.mjs";

const LARGE_READ_LIMITS = Object.freeze({
  ...DEFAULT_IMPORT_LIMITS, maxDimension: 4096, maxVolume: 512 * 1024 * 1024, maxBlocks: 50_000_000,
  maxUncompressedBytes: 512 * 1024 * 1024, maxNbtNodes: 50_000_000, maxNbtDepth: 100, maxPalette: 65536
});

function obj3(v, what) {
  if (!v || typeof v !== "object") throw new Error(`${what} must be a compound`);
  return [Number(v.x), Number(v.y), Number(v.z)];
}

/**
 * Stage-1 large schematic reader. Decodes only the dominant material into a
 * packed occupancy bitmap; it does not construct millions of block objects or
 * pass through the normal 32k-block catalog/import path.
 */
export function decodeLargeLitematic(bytes) {
  const raw = decompressNbtFile(bytes, LARGE_READ_LIMITS);
  const root = decodeNbt(raw, { littleEndian: false, limits: LARGE_READ_LIMITS }).value;
  if (root.Version !== 6 && root.Version !== 7) throw new Error(`Unsupported large Litematica version ${root.Version}`);
  const entries = Object.entries(root.Regions || {});
  if (entries.length !== 1) throw new Error(`Large compiler prototype expects exactly one Region; got ${entries.length}`);
  const [regionName, r] = entries[0];
  const p = obj3(r.Position, "Position"), signed = obj3(r.Size, "Size");
  const dims = signed.map((v) => Math.abs(v));
  if (!dims.every((v) => Number.isInteger(v) && v > 0)) throw new Error("Invalid Region Size");
  const volume = dims[0] * dims[1] * dims[2];
  if (!Number.isSafeInteger(volume) || volume > LARGE_READ_LIMITS.maxVolume) throw new Error("Region volume exceeds prototype read limit");
  const palette = r.BlockStatePalette || [];
  if (!palette.length || palette.length > LARGE_READ_LIMITS.maxPalette) throw new Error("Invalid or unsupported palette size");
  const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
  const need = Math.ceil((volume * bits) / 64);
  if (!Array.isArray(r.BlockStates) || r.BlockStates.length < need) throw new Error("BlockStates bitstream is truncated");
  const mask = (1n << BigInt(bits)) - 1n;
  const counts = new Array(palette.length).fill(0);
  for (let i = 0; i < volume; i++) {
    const bit = i * bits, wi = Math.floor(bit / 64), shift = bit - wi * 64;
    let value = BigInt.asUintN(64, r.BlockStates[wi]) >> BigInt(shift);
    if (shift + bits > 64) value |= BigInt.asUintN(64, r.BlockStates[wi + 1]) << BigInt(64 - shift);
    counts[Number(value & mask)]++;
  }
  const names = palette.map((x) => x.Name);
  let dominant = -1;
  for (let i = 0; i < counts.length; i++) {
    if (names[i] === "minecraft:air" || names[i] === "minecraft:cave_air" || names[i] === "minecraft:void_air") continue;
    if (dominant < 0 || counts[i] > counts[dominant]) dominant = i;
  }
  if (dominant < 0) throw new Error("Litematica region has no non-air material");
  const dominantName = names[dominant];
  const [sx, sy, sz] = dims, plane = sx * sz;
  const occ = new Uint8Array(volume);
  let nonAir = 0, dominantCount = 0;
  const entityTypes = {};
  // A second bounded pass fills only the dominant material. The singleton
  // outliers remain in the report and do not create extra runtime materials.
  let idx = 0;
  for (let i = 0; i < volume; i++) {
    const bit = i * bits, wi = Math.floor(bit / 64), shift = bit - wi * 64;
    let value = BigInt.asUintN(64, r.BlockStates[wi]) >> BigInt(shift);
    if (shift + bits > 64) value |= BigInt.asUintN(64, r.BlockStates[wi + 1]) << BigInt(64 - shift);
    const v = Number(value & mask);
    if (names[v] === "minecraft:air" || names[v] === "minecraft:cave_air" || names[v] === "minecraft:void_air") continue;
    nonAir++;
    if (v === dominant) { occ[i] = 1; dominantCount++; }
  }
  for (const e of r.Entities || []) {
    const id = e && (e.id || e.Id) || "unknown";
    entityTypes[id] = (entityTypes[id] || 0) + 1;
  }
  const minCorner = signed.map((s, i) => (s < 0 ? p[i] + s + 1 : p[i]));
  return {
    version: root.Version, subVersion: root.SubVersion ?? 0, dataVersion: root.MinecraftDataVersion ?? null,
    regionName, position: p, signedSize: signed, minCorner, dims, volume, nonAir,
    palette: names.map((name, i) => ({ name, count: counts[i] })), dominantIndex: dominant, dominantName, dominantCount,
    materialOutliers: counts.reduce((n, c, i) => n + (i !== dominant && names[i] !== "minecraft:air" ? c : 0), 0),
    entities: entityTypes, occ, metaTotalBlocks: root.Metadata?.TotalBlocks ?? null,
    rawBytes: raw.length
  };
}

/** Greedy maximal rectangles for one binary y-slice. */
function greedySlice(occ, sx, sz, plane, y) {
  const avail = new Uint8Array(sx * sz);
  const base = y * plane;
  for (let i = 0; i < avail.length; i++) avail[i] = occ[base + i];
  const rects = [];
  for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const idx = z * sx + x;
    if (!avail[idx]) continue;
    let w = 1;
    while (x + w < sx && avail[idx + w]) w++;
    let d = 1;
    outer: for (; z + d < sz; d++) {
      const row = (z + d) * sx + x;
      for (let k = 0; k < w; k++) if (!avail[row + k]) break outer;
    }
    for (let dz = 0; dz < d; dz++) for (let dx = 0; dx < w; dx++) avail[(z + dz) * sx + x + dx] = 0;
    rects.push({ x, y, z, w, h: 1, d });
  }
  return rects;
}

/**
 * Compile the dominant material into per-32³ section greedy boxes. Every box
 * is clipped to one section and uses one shared material/texture.
 */
export function compileLargeOverview(bytes, options = {}) {
  const decoded = decodeLargeLitematic(bytes);
  const S = Number.isInteger(options.sectionSize) && options.sectionSize >= 8 && options.sectionSize <= 64 ? options.sectionSize : 32;
  const [sx, sy, sz] = decoded.dims;
  const sections = [];
  const sectionMap = new Map();
  for (let sy0 = 0; sy0 < sy; sy0 += S) for (let sz0 = 0; sz0 < sz; sz0 += S) for (let sx0 = 0; sx0 < sx; sx0 += S) {
    const boxes = [];
    let occupied = 0;
    const w = Math.min(S, sx - sx0), d = Math.min(S, sz - sz0), h = Math.min(S, sy - sy0);
    for (let ay = 0; ay < h; ay++) {
      const y = sy0 + ay;
      const sub = new Uint8Array(S * S);
      for (let lz = 0; lz < d; lz++) for (let lx = 0; lx < w; lx++) if (decoded.occ[y * sx * sz + (sz0 + lz) * sx + sx0 + lx]) { sub[lz * S + lx] = 1; occupied++; }
      for (const rc of greedySlice(sub, S, S, S * S, 0)) {
        // greedySlice stores local z in rc.z because y=0 base maps that way.
        boxes.push({ x: sx0 + rc.x, y, z: sz0 + rc.z, w: rc.w, h: 1, d: rc.d });
      }
    }
    if (!boxes.length) continue;
    const section = {
      index: sections.length, origin: [sx0, sy0, sz0], size: [w, h, d], center: [sx0 + S / 2, sy0 + S / 2, sz0 + S / 2], sourceBlocks: occupied, boxes
    };
    sections.push(section);
    sectionMap.set(`${Math.floor(sx0 / S)},${Math.floor(sy0 / S)},${Math.floor(sz0 / S)}`, section);
  }
  const cuboids = sections.reduce((n, s) => n + s.boxes.length, 0);
  const maxBoxes = Math.max(0, ...sections.map((s) => s.boxes.length));
  const result = {
    schema: 1, mode: "large-overview-lod-prototype", format: "litematic", litematicVersion: decoded.version, dataVersion: decoded.dataVersion,
    size: decoded.dims, volume: decoded.volume, sourceBlocks: decoded.nonAir,
    dominant: { name: decoded.dominantName, count: decoded.dominantCount, paletteIndex: decoded.dominantIndex },
    palette: decoded.palette, materialOutliers: decoded.materialOutliers, entities: decoded.entities,
    sectionSize: S, occupiedSections: sections.length, cuboids, maxBoxesPerSection: maxBoxes,
    countedRuntimeActors: sections.length,
    bounds: { min: decoded.minCorner, max: decoded.minCorner.map((v, i) => v + decoded.dims[i] - 1) },
    sections
  };
  return result;
}

export function writeLargePrototype(inputFile, outDir, options = {}) {
  const bytes = fs.readFileSync(inputFile);
  const model = compileLargeOverview(bytes, options);
  fs.mkdirSync(path.join(outDir, "lod"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "building.json"), jsonPretty({ ...model, sections: model.sections.map((s) => ({ ...s, boxes: undefined })) }));
  fs.writeFileSync(path.join(outDir, "lod", `overview_${model.sectionSize}.json`), JSON.stringify(model));
  const lines = [
    "# Large projection LOD prototype", "",
    `- Source: ${path.basename(inputFile)}`,
    `- Litematica v${model.litematicVersion} / DataVersion ${model.dataVersion}`,
    `- Envelope: ${model.size.join("x")} = ${model.volume.toLocaleString()} cells`,
    `- Non-air source blocks: ${model.sourceBlocks.toLocaleString()}`,
    `- Dominant material: ${model.dominant.name} = ${model.dominant.count.toLocaleString()} (${(model.dominant.count / model.sourceBlocks * 100).toFixed(5)}%)`,
    `- Material outliers: ${model.materialOutliers}`,
    `- Source entities (not rendered): ${JSON.stringify(model.entities)}`,
    `- Section size: ${model.sectionSize}^3`,
    `- Occupied sections: ${model.occupiedSections}`,
    `- Greedy cuboids (clipped per section): ${model.cuboids.toLocaleString()}`,
    `- Max cuboids in one section: ${model.maxBoxesPerSection}`,
    `- Runtime budget units (one per section actor): ${model.countedRuntimeActors}`,
    "", "This is the offline stage-1 artifact. Runtime generation/deployment is a later stage.", ""
  ];
  fs.writeFileSync(path.join(outDir, "REPORT.md"), lines.join("\n"));
  return model;
}
