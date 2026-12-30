import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { proceduralTile, makeStyleTextures, STYLE_COLORS, STYLE_OPACITIES } from "./atlas.mjs";
import { encodePng } from "./png.mjs";
import { defaultConfig, PACK_IDS } from "./config.mjs";
import { DEFAULT_IMPORT_LIMITS } from "./limits.mjs";
import { transformBounds } from "./geometry.mjs";
import { geometryObject, ghostEntityDefinition, packIcon } from "./pack.mjs";
import { emptyCatalog } from "./catalog.mjs";
import { jsonPretty } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.join(HERE, "runtime");
const TEMPLATE = path.resolve(HERE, "..", "dist", "skycity");
const NAME = "orange_island";

function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); }
function setPackVersion(manifest, version) {
  manifest.header.version = version.slice();
  for (const m of manifest.modules || []) m.version = version.slice();
  return manifest;
}

/**
 * Stage-2 package builder: convert the offline section LOD JSON into the same
 * official BP/RP format consumed by the existing runtime/deploy pipeline.
 * Only 131 section actors and 19,661 cuboids enter the package; the 1.8M raw
 * voxels never become runtime block budgets.
 */
export function buildLargeOverviewPack(lodFile, outDir, options = {}) {
  const model = JSON.parse(fs.readFileSync(lodFile, "utf8"));
  if (model.schema !== 1 || !Array.isArray(model.sections) || !model.sections.length) throw new Error("Invalid large overview LOD JSON");
  const out = path.resolve(outDir), bp = path.join(out, "behavior_pack"), rp = path.join(out, "resource_pack");
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(bp, { recursive: true }); fs.mkdirSync(rp, { recursive: true });
  const revision = Number.isInteger(options.revision) ? options.revision : 47;
  const version = [1, 0, revision];
  // Warm neutral stone-brick gray. The old cool blue-gray plus 60% alpha made
  // the single material look tinted by the green grass beneath it.
  const color = "#8d8b88";
  // World-scale tiling atlas: 512x512 = 32x32 copies of the 16px stone-brick
  // motif. Every cuboid face gets uv_size equal to its actual pixel extent, so
  // a 32-block greedy rectangle and a 1-block box have the same brick density.
  const ATLAS_SIZE = 512, UNIT = 16;
  const unit = proceduralTile("stone_bricks", color, false);
  const atlasRgba = Buffer.alloc(ATLAS_SIZE * ATLAS_SIZE * 4);
  for (let y = 0; y < ATLAS_SIZE; y++) for (let x = 0; x < ATLAS_SIZE; x++) {
    const si = ((y % UNIT) * UNIT + (x % UNIT)) * 4;
    unit.rgba.copy(atlasRgba, (y * ATLAS_SIZE + x) * 4, si, si + 4);
  }
  const base = { width: ATLAS_SIZE, height: ATLAS_SIZE, png: encodePng(ATLAS_SIZE, ATLAS_SIZE, atlasRgba), positions: [{ key: "stone_bricks", x: 0, y: 0, color }] };
  const tiles = base.positions;
  const styles = makeStyleTextures(base);
  for (const style of styles) write(path.join(rp, "textures", "lm", NAME, `${style.color}_${style.opacity}.png`), style.png);
  write(path.join(rp, "textures", "lm", "_invisible.png"), encodePng(16, 16, Buffer.alloc(16 * 16 * 4)));
  const textures = {};
  let ti = 0;
  for (const colorEntry of STYLE_COLORS) for (const opacity of STYLE_OPACITIES) {
    textures[`t${ti}`] = `textures/lm/${NAME}/${colorEntry.name}_${opacity.key}`; ti++;
  }
  textures[`t${ti}`] = "textures/lm/_invisible";
  const defaultTex = ti;
  const textureTotal = ti + 1;
  const atlas = { width: base.width, height: base.height, tiles };
  const tiledGeometry = (id, cubes) => {
    const entry = geometryObject(id, atlas, cubes, null);
    const outCubes = entry.bones[1].cubes;
    for (let i = 0; i < outCubes.length; i++) {
      const s = cubes[i].size, uv = outCubes[i].uv;
      // north/south span X/Y, east/west span Z/Y, up/down span X/Z.
      uv.north.uv_size = [s[0], s[1]]; uv.south.uv_size = [s[0], s[1]];
      uv.east.uv_size = [s[2], s[1]]; uv.west.uv_size = [s[2], s[1]];
      uv.up.uv_size = [s[0], s[2]]; uv.down.uv_size = [s[0], s[2]];
    }
    // Generous render-culling bounds: tight (+4 block) bounds made a whole
    // section disappear at the bottom of the screen while tilting the camera
    // upward, even though part of it was still visible. Expand by 16 blocks on
    // every side. These bounds affect frustum culling only, never geometry,
    // collision or interaction.
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const c of cubes) {
      minX = Math.min(minX, c.origin[0]); minY = Math.min(minY, c.origin[1]); minZ = Math.min(minZ, c.origin[2]);
      maxX = Math.max(maxX, c.origin[0] + c.size[0]); maxY = Math.max(maxY, c.origin[1] + c.size[1]); maxZ = Math.max(maxZ, c.origin[2] + c.size[2]);
    }
    const d = entry.description;
    d.visible_bounds_width = Math.round((Math.max((maxX - minX) / 16, (maxZ - minZ) / 16) + 16) * 1000) / 1000;
    d.visible_bounds_height = Math.round(((maxY - minY) / 16 + 16) * 1000) / 1000;
    d.visible_bounds_offset = [Math.round((minX + maxX) / 32 * 1000) / 1000, Math.round((minY + maxY) / 32 * 1000) / 1000, Math.round((minZ + maxZ) / 32 * 1000) / 1000];
    return entry;
  };
  const geoEntries = [], offsets = [], pieces = [], pickGeos = [], pickBounds = [], sectionRecords = [];
  for (const section of model.sections) {
    const [ax, ay, az] = section.center;
    const cubes = section.boxes.map((b) => ({
      origin: [(b.x - ax) * 16, (b.y - ay) * 16, (az - (b.z + b.d)) * 16],
      size: [b.w * 16, b.h * 16, b.d * 16], tileIndex: 0
    }));
    const localId = geoEntries.length;
    geoEntries.push(tiledGeometry(`geometry.lm.g${localId}`, cubes));
    offsets.push([ax - 0.5, ay, az - 0.5]);
    pieces.push({ geo: localId, blocks: 1 });
    pickGeos.push(cubes.map((c) => [...c.origin, ...c.size, 0]));
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const c of cubes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.origin[k]); hi[k] = Math.max(hi[k], c.origin[k] + c.size[k]); }
    pickBounds.push([...lo, ...hi]);
    sectionRecords.push({ cubes, offset: [ax - 0.5, ay, az - 0.5], boxes: section.boxes });
  }
  const overviewPieces = pieces.slice();
  // Detailed Y slices: 3,140 small actors total, at most 55 in any one layer.
  // LAYER/RANGE use these; FULL keeps using the 131 compressed overview actors.
  const sliceLayers = Array.from({ length: model.size[1] }, () => []);
  if (!options.overviewOnly) for (const rec of sectionRecords) {
    const byY = new Map();
    rec.boxes.forEach((b, i) => { if (!byY.has(b.y)) byY.set(b.y, []); byY.get(b.y).push(i); });
    for (const [y, indexes] of byY) {
      const localId = geoEntries.length;
      const cubes = indexes.map((i) => rec.cubes[i]);
      geoEntries.push(tiledGeometry(`geometry.lm.g${localId}`, cubes));
      offsets.push(rec.offset.slice());
      pickGeos.push(cubes.map((c) => [...c.origin, ...c.size, 0]));
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const c of cubes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.origin[k]); hi[k] = Math.max(hi[k], c.origin[k] + c.size[k]); }
      pickBounds.push([...lo, ...hi]);
      sliceLayers[y].push({ geo: localId, blocks: 1 });
    }
  }
  const geoTotal = geoEntries.length;
  write(path.join(rp, "models", "entity", `lm_${NAME}.geometry.json`), JSON.stringify({ format_version: "1.16.0", "minecraft:geometry": geoEntries }));
  const client = {
    format_version: "1.8.0", "minecraft:client_entity": { description: {
      identifier: "lm:ghost", min_engine_version: "1.26.70", materials: { ghost: "entity_alphablend" },
      textures, geometry: Object.fromEntries(Array.from({ length: geoTotal }, (_, i) => [`g${i}`, `geometry.lm.g${i}`])),
      render_controllers: ["controller.render.lm_ghost"]
    } }
  };
  write(path.join(rp, "entity", "lm_ghost.entity.json"), JSON.stringify(client));
  write(path.join(rp, "render_controllers", "lm_ghost.render_controllers.json"), JSON.stringify({
    format_version: "1.8.0", render_controllers: { "controller.render.lm_ghost": {
      arrays: { textures: { "Array.textures": Array.from({ length: textureTotal }, (_, i) => `texture.t${i}`) }, geometries: { "Array.geos": Array.from({ length: geoTotal }, (_, i) => `geometry.g${i}`) } },
      geometry: "Array.geos[q.property('lm:geo')]", materials: [{ "*": "Material.ghost" }], textures: ["Array.textures[q.property('lm:tex')]"]
    } }
  }));
  const originalBounds = transformBounds(model.size, [0, 0, 0], "none", 0);
  const runtimeStruct = {
    name: NAME, displayName: "橘子洲头 LOD", size: model.size, blockCount: geoTotal, geometryBase: 0, sourceFormat: "large-overview-lod",
    sourceVersion: `Litematica v${model.litematicVersion} / ${model.dataVersion}`, geometryAxes: ["y"], textureBase: 0, textureCount: 32,
    geoCount: geoTotal, borderGeo: {}, bakedAnchor: [0, 0, 0], geometryProfile: "minimal", bakedOrientations: ["none_0"],
    supportedRotations: [0], supportedMirrors: ["none"], actorOffsets: offsets,
    overviewPieces, defaultMode: "full",
    pickGeos, pickBounds, pickCells: [], paletteNames: [], paletteTileIndexes: [], tileDominantNames: ["minecraft:stone_bricks"],
    orientations: { none_0: { key: "none_0", mirror: "none", rotation: 0, bounds: originalBounds, axes: { y: { count: options.overviewOnly ? 1 : sliceLayers.length, layers: options.overviewOnly ? [overviewPieces] : sliceLayers, srcAxis: "y", srcFlip: false } } } }
  };
  const runtimeCatalog = {
    schema: 1, revision, packVersion: version, structures: { [NAME]: runtimeStruct },
    style: { colors: STYLE_COLORS.map((x) => x.name), opacities: STYLE_OPACITIES.map((x) => x.key), textureCountPerStructure: 32 }
  };
  write(path.join(bp, "scripts", "generated_catalog.js"), `export const CATALOG = ${JSON.stringify(runtimeCatalog)};\n`);
  const config = defaultConfig();
  config.defaults.opacity = "80";
  config.defaults.accent = "white";
  write(path.join(bp, "scripts", "config.js"), `export const CONFIG = Object.freeze(${JSON.stringify(config, null, 2)});\n`);
  for (const f of fs.readdirSync(RUNTIME_DIR).filter((x) => x.endsWith(".js") && !x.startsWith("generated_"))) {
    fs.copyFileSync(path.join(RUNTIME_DIR, f), path.join(bp, "scripts", f));
  }
  write(path.join(bp, "entities", "lm_ghost.json"), jsonPretty(ghostEntityDefinition(geoTotal - 1, textureTotal - 1, defaultTex)));
  write(path.join(bp, "pack_icon.png"), packIcon()); write(path.join(rp, "pack_icon.png"), packIcon());
  const bm = JSON.parse(fs.readFileSync(path.join(TEMPLATE, "behavior_pack", "manifest.json"), "utf8"));
  const rm = JSON.parse(fs.readFileSync(path.join(TEMPLATE, "resource_pack", "manifest.json"), "utf8"));
  write(path.join(bp, "manifest.json"), jsonPretty(setPackVersion(bm, version)));
  write(path.join(rp, "manifest.json"), jsonPretty(setPackVersion(rm, version)));
  const summary = {
    name: "LM Projection generated packs", revision, version,
    packs: { behaviorPackUuid: PACK_IDS.behavior, resourcePackUuid: PACK_IDS.resource },
    structures: [{ name: NAME, size: model.size, blocks: geoTotal, geometryAxes: ["y"], geometries: geoTotal, geometryProfile: "minimal" }],
    totals: { structures: 1, geometries: geoTotal, textures: textureTotal, cubes: model.cuboids },
    notes: ["Large Orange Isle LOD: one actor per 32^3 section; original source voxels are not runtime maxBlocks units."]
  };
  write(path.join(out, "build-summary.json"), jsonPretty(summary));
  const catalog = emptyCatalog(); catalog.revision = revision;
  catalog.structures[NAME] = {
    name: NAME, displayName: "橘子洲头 LOD", format: "large-overview-lod", sourceVersion: runtimeStruct.sourceVersion,
    size: model.size, cells: new Array(geoTotal).fill(0), geometryAxes: ["y"], geometryProfile: "minimal",
    atlasTiles: tiles, baseAtlasPng: base.png.toString("base64"), baseAtlasSize: { width: base.width, height: base.height },
    stats: { blocks: geoTotal }, report: { input: { format: "large-overview-lod" } }, largeSourceStats: { sourceBlocks: model.sourceBlocks, dominant: model.dominant, occupiedSections: model.occupiedSections, cuboids: model.cuboids, maxBoxesPerSection: model.maxBoxesPerSection }
  };
  write(path.join(out, "catalog.json"), jsonPretty(catalog));
  fs.copyFileSync(lodFile, path.join(out, `overview_${model.sectionSize}.json`));
  return { out, summary, actors: geoTotal, cuboids: model.cuboids };
}
