import {wetCells} from './water29.mjs';
import {bakeFrozen} from './frozen.mjs';
import {repeated,repeatAtlas} from './repeat.mjs';
import {traits,extend,faces,orient} from './directions.mjs';
import {woodAxis,woodAtlas,woodUV} from './wood.mjs';
import {faceUV} from "./detail.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCanonicalGeometry, buildOrientationCatalog, transformBounds } from "./geometry.mjs";
import { makeStyleTextures, STYLE_COLORS, STYLE_OPACITIES } from "./atlas.mjs";
import { encodePng } from "./png.mjs";
import { PACK_IDS, SERVER_API_VERSION, SERVER_UI_VERSION, MIN_ENGINE_VERSION, normalizeConfig, validateConfig } from "./config.mjs";
import { DEFAULT_IMPORT_LIMITS } from "./limits.mjs";
import { fail, assert } from "./errors.mjs";
import { jsonPretty, round } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.join(HERE, "runtime");

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function compact(value) {
  return JSON.stringify(value);
}

function versionOf(revision) {
  if (!Number.isInteger(revision) || revision < 1 || revision > 2147483647) fail("BAD_REVISION", "catalog.revision must be a positive 32-bit integer");
  return [1, 0, revision];
}

export function packIcon(size = 128) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const border = x < 8 || y < 8 || x >= size - 8 || y >= size - 8;
    const grid = (x % 32 < 3) || (y % 32 < 3);
    let r = 17, g = 27, b = 43;
    if (grid && !border) { r = 57; g = 88; b = 112; }
    if (x >= 30 && x < 98 && y >= 48 && y < 80) {
      const stripe = Math.floor((x - 30) / 17) % 2 === 0;
      r = stripe ? 70 : 255; g = stripe ? 226 : 209; b = stripe ? 255 : 77;
    }
    if (border) { r = 64; g = 235; b = 255; }
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
  }
  return encodePng(size, size, rgba);
}

function manifestPair(version) {
  const bp = {
    format_version: 2,
    header: {
      name: "LM Projection Runtime",
      description: "Server runtime for layer-controlled translucent structure projections",
      uuid: PACK_IDS.behavior,
      version,
      min_engine_version: MIN_ENGINE_VERSION
    },
    modules: [
      { type: "data", description: "Entity definitions", uuid: PACK_IDS.behaviorDataModule, version: [1, 0, 0] },
      { type: "script", description: "LM Projection Script API runtime", uuid: PACK_IDS.behaviorScriptModule, version: [1, 0, 0], language: "javascript", entry: "scripts/main.js" }
    ],
    dependencies: [
      { uuid: PACK_IDS.resource, version },
      { module_name: "@minecraft/server", version: SERVER_API_VERSION },
      { module_name: "@minecraft/server-ui", version: SERVER_UI_VERSION }
    ]
  };
  const rp = {
    format_version: 2,
    header: {
      name: "LM Projection Geometry",
      description: "Generated transparent geometry and textures for LM Projection",
      uuid: PACK_IDS.resource,
      version,
      min_engine_version: MIN_ENGINE_VERSION
    },
    modules: [
      { type: "resources", description: "Generated geometry, render controller and textures", uuid: PACK_IDS.resourceModule, version: [1, 0, 0] }
    ],
    dependencies: []
  };
  return { bp, rp };
}

export function ghostEntityDefinition(geoMax, texMax, defaultTex = 0) {
  return {
    format_version: "1.21.0",
    "minecraft:entity": {
      description: {
        identifier: "lm:ghost",
        is_spawnable: false,
        is_summonable: true,
        is_experimental: false,
        properties: {
          "lm:geo": { type: "int", range: [0, Math.max(0, geoMax)], default: 0, client_sync: true },
          // defaultTex is a fully transparent texture. Newly spawned actors stay
          // invisible between spawnEntity() and the script's first setProperty calls.
          "lm:tex": { type: "int", range: [0, Math.max(0, texMax)], default: defaultTex, client_sync: true }
        }
      },
      component_groups: {},
      components: {
        "minecraft:type_family": { family: ["lm_ghost", "inanimate"] },
        // A strictly zero box can be treated as degenerate by client-side culling.
        // Keep a tiny non-solid box; has_collision=false still prevents blocking.
        "minecraft:collision_box": { width: 0.1, height: 0.1 },
        "minecraft:physics": { has_gravity: false, has_collision: false },
        "minecraft:pushable": { is_pushable: false, is_pushable_by_piston: false },
        "minecraft:damage_sensor": { triggers: [{ cause: "all", deals_damage: false }] },
        "minecraft:fire_immune": {},
        "minecraft:knockback_resistance": { value: 1.0 },
        "minecraft:persistent": {},
        "minecraft:health": { value: 1, max: 1 }
      },
      events: {}
    }
  };
}

export function geometryObject(id, atlas, cubes, sharedBounds = null) {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let mainTile = 0;
  const outCubes = cubes.map((cube, i) => {
    if (i === 0) mainTile = cube.tileIndex;
    const tile = atlas.tiles[cube.tileIndex];
    if (!tile) fail("INTERNAL_ATLAS", `Missing atlas tile ${cube.tileIndex}`);
    const ox = cube.origin[0], oy = cube.origin[1], oz = cube.origin[2];
    minX = Math.min(minX, ox); minY = Math.min(minY, oy); minZ = Math.min(minZ, oz);
    maxX = Math.max(maxX, ox + cube.size[0]); maxY = Math.max(maxY, oy + cube.size[1]); maxZ = Math.max(maxZ, oz + cube.size[2]);
    const face = { uv: [tile.x, tile.y], uv_size: [16, 16] };
    return {
      origin: cube.origin,
      size: cube.size,
      uv: resolveFaces(tile,cube,face)
    };
  });
  // A render controller can switch between hundreds of geometries using the
  // lm:geo property. Bedrock may use the default/small geometry bounds for
  // entity frustum culling; tight per-piece bounds made Sky City vanish when
  // the player flew above its ground-anchored entity origin. Every piece of a
  // structure therefore advertises the union model bounds. Collision stays
  // tiny and non-solid, so this only expands render culling.
  const bMinX = sharedBounds ? sharedBounds.min[0] : minX, bMinY = sharedBounds ? sharedBounds.min[1] : minY, bMinZ = sharedBounds ? sharedBounds.min[2] : minZ;
  const bMaxX = sharedBounds ? sharedBounds.max[0] : maxX, bMaxY = sharedBounds ? sharedBounds.max[1] : maxY, bMaxZ = sharedBounds ? sharedBounds.max[2] : maxZ;
  const cx = (bMinX + bMaxX) / 32, cy = (bMinY + bMaxY) / 32, cz = (bMinZ + bMaxZ) / 32;
  const spanX = (bMaxX - bMinX) / 16, spanY = (bMaxY - bMinY) / 16, spanZ = (bMaxZ - bMinZ) / 16;
  const width = round(Math.max(spanX, spanZ) + 4, 3);
  const height = round(spanY + 4, 3);
  return {
    description: {
      identifier: id,
      texture_width: atlas.width,
      texture_height: atlas.height,
      visible_bounds_width: width,
      visible_bounds_height: height,
      visible_bounds_offset: [round(cx, 4), round(cy, 4), round(cz, 4)]
    },
    bones: [{ name: "root", pivot: [0, 0, 0] }, { name: "ghost", parent: "root", pivot: [0, 0, 0], cubes: outCubes }]
  };
}

// Bake quarter turns into axis-aligned cuboids. Bedrock entity yaw interpolates
// on the client, which can render intermediate tilted/moved poses. Baked
// geometry never changes entity rotation: every actor stays at yaw 0.
function rotateCubeQuarter(cube, rotation) {
  if(cube.spec)cube={...cube,spec:orient(cube.spec,"none",rotation)};
  if(rotation%180&&cube.wood&&cube.wood!=="y")cube={...cube,wood:cube.wood==="x"?"z":"x"};
  const [x, y, z] = cube.origin;
  const [sx, sy, sz] = cube.size;
  if (rotation === 90) return { ...cube, origin: [-z - sz, y, x], size: [sz, sy, sx] };
  if (rotation === 180) return { ...cube, origin: [-x - sx, y, -z - sz], size: [sx, sy, sz] };
  if (rotation === 270) return { ...cube, origin: [z, y, -x - sx], size: [sz, sy, sx] };
  return cube;
}

// Bedrock entity geometry local +Z renders toward world -Z relative to the
// entity origin. Our placement math and visible bounds are expressed in world
// directions, so convert every emitted cuboid once: [z, z+sz] -> [-z-sz, -z].
function localizeGeometryCube(cube) {
  const [x, y, z] = cube.origin;
  const [sx, sy, sz] = cube.size;
  return { ...cube, origin: [x, y, -z - sz], size: [sx, sy, sz] };
}

function borderCubes(bounds, tileIndex = 0) {
  const [x0, y0, z0] = bounds.min;
  const [x1, y1, z1] = bounds.edgeMax;
  const e = 0.045;
  const cubes = [];
  const push = (min, max) => cubes.push({
    origin: [round((min[0] - 0.5) * 16, 4), round(min[1] * 16, 4), round((min[2] - 0.5) * 16, 4)],
    size: [round((max[0] - min[0]) * 16, 4), round((max[1] - min[1]) * 16, 4), round((max[2] - min[2]) * 16, 4)],
    tileIndex
  });
  for (const y of [y0, y1]) for (const z of [z0, z1]) push([x0 - e, y - e, z - e], [x1 + e, y + e, z + e]);
  for (const x of [x0, x1]) for (const z of [z0, z1]) push([x - e, y0 - e, z - e], [x + e, y1 + e, z + e]);
  for (const x of [x0, x1]) for (const y of [y0, y1]) push([x - e, y - e, z0 - e], [x + e, y + e, z1 + e]);
  return cubes;
}

/**
 * Regenerate both pack folders from catalog.json. Catalog is the CLI's source of
 * truth; resource geometry is deterministic from the stored canonical structure.
 */
export function buildPacks(catalog, outDir) {
  if (!catalog || catalog.schema !== 1 || !catalog.structures) fail("BAD_CATALOG", "catalog.json is missing or uses an unsupported schema");
  const config = validateConfig(normalizeConfig(catalog.config));
  const limits = { ...DEFAULT_IMPORT_LIMITS, ...(catalog.limits || {}) };
  const version = versionOf(catalog.revision || 1);
  const bpDir = path.join(outDir, "behavior_pack");
  const rpDir = path.join(outDir, "resource_pack");
  fs.rmSync(bpDir, { recursive: true, force: true });
  fs.rmSync(rpDir, { recursive: true, force: true });
  fs.mkdirSync(bpDir, { recursive: true });
  fs.mkdirSync(rpDir, { recursive: true });
  const manifests = manifestPair(version);
  write(path.join(bpDir, "manifest.json"), jsonPretty(manifests.bp));
  write(path.join(rpDir, "manifest.json"), jsonPretty(manifests.rp));
  const icon = packIcon();
  write(path.join(bpDir, "pack_icon.png"), icon);
  write(path.join(rpDir, "pack_icon.png"), icon);
  write(path.join(bpDir, "scripts", "config.js"), `export const CONFIG = Object.freeze(${JSON.stringify(config, null, 2)});\n`);

  // Copy the interpreter-facing runtime unchanged. Only generated_catalog.js and
  // config.js differ between builds.
  const runtimeFiles = fs.existsSync(RUNTIME_DIR) ? fs.readdirSync(RUNTIME_DIR).filter((f) => f.endsWith(".js") && !f.startsWith("generated_")).sort() : [];
  for (const file of runtimeFiles) write(path.join(bpDir, "scripts", file), fs.readFileSync(path.join(RUNTIME_DIR, file)));

  const names = Object.keys(catalog.structures);
  let geoBase = 0, texBase = 0;
  let totalCubes = 0;
  const runtimeStructures = {};
  const globalTextures = {};
  const geometryEntriesByStructure = {};
  for (const name of names) {
    const s = catalog.structures[name];
    if(s?.frozen){
      const {runtime,cubes}=bakeFrozen(s,name,geoBase,texBase,rpDir,globalTextures);
      runtimeStructures[name]=runtime;geoBase+=runtime.geoCount;texBase+=runtime.textureCount;totalCubes+=cubes;
      if(totalCubes>limits.maxGeometryCubes)fail('OUTPUT_TOO_COMPLEX','工程超出模型容量');
      continue;
    }
    if (!s || !Array.isArray(s.cells) || !s.size) fail("BAD_CATALOG", `Structure ${name} is incomplete`);
    if (!s.atlasTiles || !s.baseAtlasPng || !s.baseAtlasSize) fail("BAD_CATALOG", `Structure ${name} has no baked atlas`);
    const axes = Array.isArray(s.geometryAxes) && s.geometryAxes.length ? s.geometryAxes : ["y"];
    // Large structures use a single baked orientation (mirror none, rotation 0)
    // instead of eight copies. The client loads every geometry in the pack even
    // when no projection is placed, so this is a load-time necessity.
    const minimalGeometry = s.geometryProfile === "minimal" || (s.geometryProfile !== "full" && s.cells.length > 16384);
    const mirrors = minimalGeometry ? ["none"] : ["none", "x"];
    const rotations = minimalGeometry ? [0] : [0, 90, 180, 270];
    const built = buildCanonicalGeometry(s, {
      anchor: [0, 0, 0], axes, maxGeometryCubes: limits.maxGeometryCubes - totalCubes,
      maxLayerCells: s.sectioned?1024:(limits.maxLayerCells || 256), tileSize: 16, tileWidth: s.sectioned?32:16, mergeFullCubes: s.mergeFullCubes !== false,
      mirrors
    });
    const originalGeometries = built.geometries;
    const canonicalCubes = new Map(originalGeometries.map((g) => [g.localId, g.cubes]));
    // Rotation 0 originals are emitted in entity-local coordinates as well.
    for (const g of originalGeometries) g.cubes = canonicalCubes.get(g.localId).map(localizeGeometryCube);
    const localToGlobal = new Map();
    for (const g of originalGeometries) localToGlobal.set(g.localId, geoBase + g.localId);
    const orientations = buildOrientationCatalog(s, [0, 0, 0], built.canonical, localToGlobal, { mirrors, rotations });
    // Four baked rotations for each of the two baked mirrors. The original
    // rotation-0 entries keep their ids; append the other three turns.
    const rotationMaps = {};
    for (const rotation of rotations) rotationMaps[rotation] = new Map();
    for (const g of originalGeometries) rotationMaps[0].set(g.localId, g.localId);
    const expandedGeometries = [...originalGeometries];
    for (const rotation of rotations.filter((r) => r !== 0)) {
      for (const g of originalGeometries) {
        const localId = expandedGeometries.length;
        expandedGeometries.push({
          ...g, localId, sourceLocal: g.localId, bakedRotation: rotation,
          cubes: canonicalCubes.get(g.localId).map((cube) => localizeGeometryCube(rotateCubeQuarter(cube, rotation)))
        });
        rotationMaps[rotation].set(g.localId, localId);
      }
    }
    // Catalog layer lookup still starts from canonical rotation-0 piece ids.
    // Rewrite each orientation's actor ids to its pre-rotated copy.
    for (const orientation of Object.values(orientations)) {
      const map = rotationMaps[orientation.rotation];
      for (const axis of Object.values(orientation.axes)) {
        for (const layer of axis.layers) {
          for (const piece of layer) piece.geo = geoBase + map.get(piece.geo - geoBase);
        }
      }
    }
    // Y slices keep the exact build. Each nonempty spatial section also gets
    // a cheap full-view model for distant players. Never bake empty sections.
    const sections={};
    if(s.sectioned){
      for(const g of expandedGeometries){
        const [x,z]=g.tileKey.split(",").map(Number),y=Math.floor(g.layer/32);
        const key=[x,y,z].join(",");
        const sec=sections[key]??={pieces:[],blocks:0};
        sec.pieces.push([geoBase+g.localId,g.layer,g.sourceBlocks]);
        sec.blocks+=g.sourceBlocks;
      }
      for(const sec of Object.values(sections)){
        const bins=new Map();
        for(const [geo] of sec.pieces)for(const c of expandedGeometries[geo-geoBase].cubes){
          const key=c.origin.map((v,i)=>Math.floor((v+c.size[i]/2)/64)).join(",");
          const a=bins.get(key);
          if(!a)bins.set(key,{...c,spec:null,repeat:false,origin:c.origin.slice(),size:c.size.slice()});
          else for(let i=0;i<3;i++){
            const high=Math.max(a.origin[i]+a.size[i],c.origin[i]+c.size[i]);
            delete a.localBox;delete a.trap;a.origin[i]=Math.min(a.origin[i],c.origin[i]);a.size[i]=high-a.origin[i];
          }
        }
        sec.farCost=bins.size;
        if(sec.pieces.length===1&&bins.size===expandedGeometries[sec.pieces[0][0]-geoBase].cubes.length)sec.far=sec.pieces[0][0];
        else{
          const localId=expandedGeometries.length;sec.far=geoBase+localId;
          expandedGeometries.push({localId,cubes:[...bins.values()],lod:true});
        }
      }
    }
    totalCubes += expandedGeometries.reduce((n, g) => n + g.cubes.length, 0);
    const base=repeatAtlas(extend(woodAtlas(s),s),expandedGeometries);
    const styleTextures = makeStyleTextures(base,s.materialRevision>=27);
    const texBaseForStructure = texBase;
    for (let i = 0; i < styleTextures.length; i++) {
      const t = styleTextures[i];
      const rel = `textures/lm/${name}/${t.color}_${t.opacity}`;
      write(path.join(rpDir, rel + ".png"), t.png);
      const key = `t${texBase + i}`;
      globalTextures[key] = rel;
    }
    const atlas=base;
    const borderEntries = [];
    for (const mirror of mirrors) {
      for (const rotation of rotations) {
        const bounds = transformBounds(s.size, [0, 0, 0], mirror, rotation);
        const cubes = borderCubes(bounds, 0).map(localizeGeometryCube);
        borderEntries.push({ mirror, rotation, cubes });
      }
    }
    let renderGeometries = expandedGeometries;
    let actorOffsets = null;
    let sharedVisibleBounds = null;
    if (minimalGeometry) {
      // Bedrock clients also cull entities beyond their entity render distance
      // from the entity ORIGIN. A single corner origin made a 111-block body
      // vanish when the player moved/flew ~64 blocks away even though the
      // server actors remained alive. Re-origin every tile geometry at its own
      // position; runtime actors spawn at base + world offset.
      actorOffsets = new Array(expandedGeometries.length + borderEntries.length).fill([0, 0, 0]);
      const recenterCubes = (cubes, localId) => {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const cube of cubes) for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], cube.origin[k]); hi[k] = Math.max(hi[k], cube.origin[k] + cube.size[k]);
        }
        const local = [Math.floor((lo[0] + hi[0]) / 32), Math.floor((lo[1] + hi[1]) / 32), Math.floor((lo[2] + hi[2]) / 32)];
        // Geometry local +Z renders toward world -Z, so the runtime world
        // offset flips the local Z component.
        actorOffsets[localId] = [local[0], local[1], -local[2]];
        return cubes.map((cube) => ({ ...cube, origin: [cube.origin[0] - local[0] * 16, cube.origin[1] - local[1] * 16, cube.origin[2] - local[2] * 16] }));
      };
      renderGeometries = expandedGeometries.map((g) => ({ ...g, cubes: recenterCubes(g.cubes, g.localId) }));
      for (let i = 0; i < borderEntries.length; i++) borderEntries[i] = { ...borderEntries[i], cubes: recenterCubes(borderEntries[i].cubes, expandedGeometries.length + i) };
    } else {
      // Full profiles retain one origin. Advertise the whole-model bounds on
      // every dynamically selectable geometry to avoid origin-foot culling.
      const visibleMin = [Infinity, Infinity, Infinity], visibleMax = [-Infinity, -Infinity, -Infinity];
      const includeVisibleCubes = (cubes) => {
        for (const cube of cubes) for (let k = 0; k < 3; k++) {
          visibleMin[k] = Math.min(visibleMin[k], cube.origin[k]);
          visibleMax[k] = Math.max(visibleMax[k], cube.origin[k] + cube.size[k]);
        }
      };
      for (const g of renderGeometries) includeVisibleCubes(g.cubes);
      for (const entry of borderEntries) includeVisibleCubes(entry.cubes);
      sharedVisibleBounds = { min: visibleMin, max: visibleMax };
    }
    const geoEntries = renderGeometries.map((g) => geometryObject(`geometry.lm.g${geoBase + g.localId}`, atlas, g.cubes, sharedVisibleBounds));
    const borderGeo = {};
    let borderCount = 0;
    for (const mirror of mirrors) {
      for (const rotation of rotations) {
        const gid = geoBase + expandedGeometries.length + borderCount;
        const entry = borderEntries[borderCount];
        geoEntries.push(geometryObject(`geometry.lm.g${gid}`, atlas, entry.cubes, sharedVisibleBounds));
        borderGeo[`${mirror}_${rotation}`] = gid;
        if (rotation === 0) borderGeo[mirror] = gid;
        borderCount++;
      }
    }
    geometryEntriesByStructure[name] = geoEntries;
    // Geometry-aware crosshair picking metadata (large minimal profile only):
    // compact local cuboids per geometry, bounds for fast rejection, and the
    // original cells/palette so the hit cuboid can resolve to a real source
    // block name rather than the real-world block behind the projection.
    const picking = {};
    if (minimalGeometry) {
      const packCubes = (cubes) => cubes.map((c) => [...c.origin, ...c.size, c.waterParent??(typeof c.tileIndex === "number" && c.tileIndex<s.tiles.length ? c.tileIndex : -1)]);
      const packBounds = (cubes) => {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const c of cubes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.origin[k]); hi[k] = Math.max(hi[k], c.origin[k] + c.size[k]); }
        return [...lo, ...hi];
      };
      picking.pickGeos = [...renderGeometries.map((g) => packCubes(g.cubes)), ...borderEntries.map((e) => packCubes(e.cubes.map((c) => ({ ...c, tileIndex: -1 }))))];
      picking.pickBounds = [...renderGeometries.map((g) => packBounds(g.cubes)), ...borderEntries.map((e) => packBounds(e.cubes))];
      picking.pickCells = s.cells.map((c) => [c[0], c[1], c[2], c[3]]);
      if(s.materialRevision>=29){
        picking.waterCells=[...wetCells(s)].sort((a,b)=>a-b);
        picking.targetIds=s.palette.map(p=>p.bedrock?.name||p.source.name);
        picking.unknownWater=s.parserMeta?.waterCells===undefined&&s.parserMeta?.extraLayerValues>0?(s.parserMeta.printerBlocked||[]).slice().sort((a,b)=>a-b):[];
      }
      picking.hints=s.palette.map(p=>{const {f,axis,tag,extra}=traits(p);return f||axis||tag||extra?[f,axis,tag,extra]:null});picking.woodAxes=s.palette.map(woodAxis);picking.paletteNames = s.palette.map((p) => p.source.name);
      picking.paletteTileIndexes = s.palette.map((p) => p.tileIndex);
      const tileCounts = Array.from({ length: s.tiles.length }, () => new Map());
      for (const c of s.cells) {
        const pal = s.palette[c[3]];
        if (!pal || pal.tileIndex == null || !tileCounts[pal.tileIndex]) continue;
        tileCounts[pal.tileIndex].set(pal.source.name, (tileCounts[pal.tileIndex].get(pal.source.name) || 0) + 1);
      }
      picking.tileDominantNames = tileCounts.map((m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null);
    }
    const runtimeStruct = {
      name,
      displayName: s.displayName || name,
      size: s.size,
      blockCount: s.cells.length,
      sourceFormat: s.format,
      sourceVersion: s.sourceVersion,
      sourceSha256: s.sourceSha256,
      geometryAxes: axes,
      geometryBase: geoBase,
      textureBase: texBaseForStructure,
      textureCount: styleTextures.length,
      geoCount: expandedGeometries.length + borderCount,
      orientations,
      borderGeo,
      bakedAnchor: [0, 0, 0],
      geometryProfile: minimalGeometry ? "minimal" : "full",
      bakedOrientations: Object.keys(orientations),
      supportedRotations: rotations.slice(),
      supportedMirrors: minimalGeometry ? ["none"] : ["none", "x", "z"]
    };
    if(s.sectioned){
      runtimeStruct.sections=sections;runtimeStruct.defaultMode="full";
      // Sorted sparse lookup avoids building a 200k-entry Map on a server tick.
      picking.pickCells=s.cells.map(([x,y,z,i])=>[((x*s.size[1])+y)*s.size[2]+z,i]).sort((a,b)=>a[0]-b[0]);
      for(const g of renderGeometries)if(g.lod){picking.pickGeos[g.localId]=[];picking.pickBounds[g.localId]=null;}
    }
    if (actorOffsets) runtimeStruct.actorOffsets = actorOffsets;
    if (minimalGeometry) Object.assign(runtimeStruct, picking);
    runtimeStructures[name] = runtimeStruct;
    geoBase += expandedGeometries.length + borderCount;
    texBase += styleTextures.length;
    // Bedrock resource packs register geometry files from models/entity
    // (singular). Files under models/entities are never discovered by the client.
    write(path.join(rpDir, "models", "entity", `lm_${name}.geometry.json`), compact({ format_version: "1.16.0", "minecraft:geometry": geoEntries }));
  }
  const geoTotal = geoBase, texTotal = texBase;
  const defaultTextureId = texTotal;
  write(path.join(rpDir, "textures", "lm", "_invisible.png"), encodePng(16, 16, Buffer.alloc(16 * 16 * 4)));
  globalTextures[`t${defaultTextureId}`] = "textures/lm/_invisible";
  const textureTotal = texTotal + 1;
  const clientEntity = {
    format_version: "1.8.0",
    "minecraft:client_entity": {
      description: {
        identifier: "lm:ghost",
        min_engine_version: "1.26.70",
        materials: { ghost: "entity_alphablend" },
        textures: Object.fromEntries(Object.entries(globalTextures).map(([key, rel]) => [key, rel])),
        geometry: Object.fromEntries(Array.from({ length: geoTotal }, (_, i) => [`g${i}`, `geometry.lm.g${i}`])),
        render_controllers: ["controller.render.lm_ghost"]
      }
    }
  };
  const controller = {
    format_version: "1.8.0",
    render_controllers: {
      "controller.render.lm_ghost": {
        arrays: {
          textures: { "Array.textures": Array.from({ length: textureTotal }, (_, i) => `texture.t${i}`) },
          geometries: { "Array.geos": Array.from({ length: geoTotal }, (_, i) => `geometry.g${i}`) }
        },
        geometry: "Array.geos[q.property('lm:geo')]",
        materials: [{ "*": "Material.ghost" }],
        textures: ["Array.textures[q.property('lm:tex')]"]
      }
    }
  };
  write(path.join(bpDir, "entities", "lm_ghost.json"), jsonPretty(ghostEntityDefinition(Math.max(0, geoTotal - 1), Math.max(0, textureTotal - 1), defaultTextureId)));
  write(path.join(rpDir, "entity", "lm_ghost.entity.json"), compact(clientEntity));
  write(path.join(rpDir, "render_controllers", "lm_ghost.render_controllers.json"), compact(controller));

  const runtimeCatalog = {
    schema: 1,
    revision: catalog.revision || 1,
    packVersion: version,
    structures: runtimeStructures,
    style: {
      colors: STYLE_COLORS.map((c) => c.name),
      opacities: STYLE_OPACITIES.map((o) => o.key),
      textureCountPerStructure: STYLE_COLORS.length * STYLE_OPACITIES.length
    }
  };
  write(path.join(bpDir, "scripts", "generated_catalog.js"), `export const CATALOG = ${JSON.stringify(runtimeCatalog)};\n`);
  const summary = {
    name: "LM Projection generated packs",
    revision: catalog.revision || 1,
    version,
    packs: { behaviorPackUuid: PACK_IDS.behavior, resourcePackUuid: PACK_IDS.resource },
    structures: names.map((name) => ({
      name,
      size: runtimeStructures[name].size,
      blocks: runtimeStructures[name].blockCount,
      geometryAxes: runtimeStructures[name].geometryAxes,
      geometries: runtimeStructures[name].geoCount,
      geometryProfile: runtimeStructures[name].geometryProfile
    })),
    totals: { structures: names.length, geometries: geoTotal, textures: textureTotal, cubes: totalCubes },
    notes: [
      "Geometry is baked with a canonical zero anchor; the runtime shifts the entity origin when a different anchor is selected.",
      "Full-profile structures bake four clockwise quarter turns and both mirrors; large minimal-profile structures bake only rotation 0 / mirror none to keep client load manageable.",
      "New actors default to an invisible texture until the script assigns the final geometry and style.",
      "Geometry variants cover only the axes listed in geometryAxes for each structure."
    ]
  };
  write(path.join(outDir, "build-summary.json"), jsonPretty(summary));
  return { bpDir, rpDir, runtimeCatalog, summary };
}

function resolveFaces(tile,cube,face){
 if(cube.repeat)return repeated(tile,cube);
 const spec=cube.spec;
 const uv=spec?.kind?faces(tile,spec):cube.wood?woodUV(tile,cube.wood):cube.localBox?faceUV(tile,cube.localBox,cube.trap):Object.fromEntries(['north','east','south','west','up','down'].map(k=>[k,face]));
 const layers=tile.layers;
 if(!layers||cube.wood)return uv;
 const opposite={north:'south',south:'north',east:'west',west:'east',up:'down',down:'up'};
 for(const side of Object.keys(uv)){
  const k=side==='north'?'south':side==='south'?'north':side;
  const pos=(spec?.f===k?layers.front:spec?.f===opposite[k]?layers.back:null)||layers[k]||(!['up','down'].includes(k)&&layers.side);
  if(pos)uv[side]={uv:pos,uv_size:[16,16]};
 }
 return uv;
}
