import {targetAt} from "./site.js";
import {installPrinter} from "./printer.js";
import {resourceLabel} from "./resources.js";
import { selectBox } from "./selection.js";
import {
  world, system, CommandPermissionLevel, CustomCommandParamType
} from "@minecraft/server";
import { CONFIG } from "./config.js";
import { CATALOG } from "./generated_catalog.js";
import {
  AXES, COLORS, FUTURE_MODES, MIRRORS, MODES, OPACITIES, ROTATIONS,
  clamp, effectiveOrientation, getOrientation, isNearPlayers, layerCount, normalizeOpacity, normalizeRotation,
  moveCore, placementGeometry, planProjection, centerPreservingTransform, canManageProjection, transformCellOffset
} from "./pure.js";
import { loadState, saveState } from "./store.js";
import { installProjectionUi } from "./ui.js";

const ENTITY_ID = "lm:ghost";
const DIMENSIONS = ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"];
const A = CustomCommandParamType;
const any = CommandPermissionLevel.Any;

let state = null;
let bootstrapped = false;
let passes = 0;
let sharedActorCap = 256;
let lastActiveCount = 0;
const dirty = new Set();
const nearCache = new Map();
const runtimeIssues = new Map();
const orphanCleanup = [];
// Render provisional moves in live state, but keep their original values on disk.
const movePreviews = new Map();
const printer=installPrinter({world,system,catalog:CATALOG,get:id=>state?.projections[id],preview:id=>movePreviews.has(id),log});

function log(message) {
  try { console.warn(`[LM Projection] ${message}`); } catch { /* logging must never break the tick */ }
}

function reply(actor, message) {
  if (!actor) return;
  try {
    if (actor.player) actor.player.sendMessage(`§b[LM]§r ${message}`);
    else console.info(`[LM Projection] ${message}`);
  } catch { /* the player may have left between command and deferred callback */ }
}

function actorFrom(origin) {
  const entity = origin && origin.sourceEntity;
  if (entity && entity.typeId === "minecraft:player") {
    return { player: entity, id: entity.id, name: entity.name || "Player", isPlayer: true, isConsole: false };
  }
  if (origin && origin.sourceType === "Server") {
    return { player: null, id: "console", name: "Server", isPlayer: false, isConsole: true };
  }
  return { player: null, id: null, name: "Unknown", isPlayer: false, isConsole: false };
}

function isAdmin(actor) {
  if (actor.isConsole) return true;
  if (!actor.player) return false;
  if (CONFIG.adminIds.includes(actor.id)) return true;
  const tags = CONFIG.adminTags || [];
  for (const tag of tags) {
    try { if (actor.player.hasTag(tag)) return true; } catch { /* invalid player */ }
  }
  return false;
}

function canManage(actor, projection) {
  if (CONFIG.runtime.sharedControl === true) return actor.isPlayer === true || actor.isConsole === true;
  return canManageProjection(actor.id, actor.isPlayer, projection.owner, isAdmin(actor));
}

function freshState() {
  return { schema: 1, nextId: 1, projections: {}, createdAt: Date.now() };
}

function cloneState(value) {
  return JSON.parse(JSON.stringify(value));
}

function tidyProjection(p, struct, catalogRevision) {
  if (!struct) return p;
  const count = layerCount(struct, p);
  if (count > 0) {
    p.current = clamp(p.current, 0, count - 1);
    const lo = clamp(p.range[0], 0, count - 1);
    const hi = clamp(p.range[1], 0, count - 1);
    p.range = [Math.min(lo, hi), Math.max(lo, hi)];
  }
  p.sourceCatalogRevision = catalogRevision;
  return p;
}

function sanitizeLoaded(loaded) {
  const clean = freshState();
  if (!loaded || loaded.schema !== 1 || typeof loaded.projections !== "object") return clean;
  clean.createdAt = loaded.createdAt || Date.now();
  clean.nextId = Number.isInteger(loaded.nextId) && loaded.nextId > 0 ? loaded.nextId : 1;
  let maxId = 0;
  for (const [id, raw] of Object.entries(loaded.projections)) {
    if (!raw || typeof raw !== "object") continue;
    const match = /^p(\d+)$/.exec(id);
    if (match) maxId = Math.max(maxId, Number(match[1]));
    if (!Number.isInteger(raw.x) || !Number.isInteger(raw.y) || !Number.isInteger(raw.z)) continue;
    if (!Array.isArray(raw.anchor) || raw.anchor.length !== 3 || raw.anchor.some((n) => !Number.isInteger(n))) continue;
    if (!Array.isArray(raw.range) || raw.range.length !== 2) continue;
    if (typeof raw.structure !== "string" || typeof raw.owner !== "string") continue;
    const p = {
      id, owner: raw.owner, ownerName: typeof raw.ownerName === "string" ? raw.ownerName : raw.owner,
      structure: raw.structure, dimension: typeof raw.dimension === "string" ? raw.dimension : "minecraft:overworld",
      x: raw.x, y: raw.y, z: raw.z, anchor: raw.anchor.slice(),
      rotation: normalizeRotation(raw.rotation) ?? 0, mirror: MIRRORS.includes(raw.mirror) ? raw.mirror : "none",
      axis: AXES.includes(raw.axis) ? raw.axis : "y", mode: MODES.includes(raw.mode) ? raw.mode : "full",
      current: Number.isInteger(raw.current) ? raw.current : 0,
      range: [Number.isInteger(raw.range[0]) ? raw.range[0] : 0, Number.isInteger(raw.range[1]) ? raw.range[1] : 0],
      hidden: raw.hidden === true,
      distance: clamp(Number.isInteger(raw.distance) ? raw.distance : CONFIG.defaults.distance, 4, 128),
      maxBlocks: clamp(Number.isInteger(raw.maxBlocks) ? raw.maxBlocks : CONFIG.defaults.maxBlocks, 1, 32768),
      border: raw.border === true,
      style: sanitizeStyle(raw.style),
      createdAt: raw.createdAt || Date.now(), updatedAt: raw.updatedAt || Date.now()
    };
    const struct = CATALOG.structures[p.structure];
    if (struct) {
      const available = struct.geometryAxes || ["y"];
      if (!available.includes(p.axis)) p.axis = available[0];
      tidyProjection(p, struct, CATALOG.revision);
    }
    clean.projections[id] = p;
  }
  clean.nextId = Math.max(clean.nextId, maxId + 1);
  return clean;
}

function defaultStyle() {
  const d = CONFIG.defaults;
  const style = {
    color: COLORS.includes(d.color) ? d.color : "white",
    opacity: normalizeOpacity(d.opacity) || "60",
    accent: COLORS.includes(d.accent) ? d.accent : "gold",
    currentOpacity: normalizeOpacity(d.currentOpacity) || "80",
    builtOpacity: normalizeOpacity(d.builtOpacity) || "25",
    futureOpacity: normalizeOpacity(d.futureOpacity) || "25",
    future: FUTURE_MODES.includes(d.future) ? d.future : "ghost",
    builtDim: d.builtDim !== false
  };
  return style;
}

function sanitizeStyle(raw) {
  const s = defaultStyle();
  if (!raw || typeof raw !== "object") return s;
  if (COLORS.includes(raw.color)) s.color = raw.color;
  if (COLORS.includes(raw.accent)) s.accent = raw.accent;
  for (const key of ["opacity", "currentOpacity", "builtOpacity", "futureOpacity"]) {
    const v = normalizeOpacity(raw[key]);
    if (v) s[key] = v;
  }
  if (FUTURE_MODES.includes(raw.future)) s.future = raw.future;
  if (typeof raw.builtDim === "boolean") s.builtDim = raw.builtDim;
  return s;
}

function actorBelongsToLiveProjection(entity) {
  let tags = [];
  try { tags = entity.getTags(); } catch { return false; }
  for (const tag of tags) {
    if (!tag.startsWith("lm_p_")) continue;
    if (state && state.projections[tag.slice(5)]) return true;
  }
  return false;
}

// All actors are disposable caches. Startup alone is not enough: entities in
// chunks loaded later fire entityLoad after init() has already run. Periodic
// sweeping plus entityLoad cleanup closes that race and removes crash leftovers.
function sweepOrphanEntities() {
  if (!bootstrapped || !state) return 0;
  let removed = 0;
  for (const dimensionId of DIMENSIONS) {
    let dim;
    try { dim = world.getDimension(dimensionId); } catch { continue; }
    let entities;
    try { entities = dim.getEntities({ type: ENTITY_ID }); } catch { continue; }
    for (const entity of entities) {
      if (!entity || entity.typeId !== ENTITY_ID) continue;
      if (!actorBelongsToLiveProjection(entity)) {
        try { entity.remove(); removed++; } catch { /* entity belongs to an unloaded chunk */ }
      }
    }
  }
  return removed;
}

function init() {
  if (bootstrapped) return;
  const loaded = loadState(world, freshState());
  state = sanitizeLoaded(loaded);
  bootstrapped = true;
  sweepOrphanEntities();
  for (const id of Object.keys(state.projections)) dirty.add(id);
  nearCache.clear();
}

function currentLayerInfo(p) {
  const struct = CATALOG.structures[p.structure];
  if (!struct) return { struct: null, count: 0 };
  return { struct, count: layerCount(struct, p) };
}

function playerSnapshots() {
  const out = [];
  for (const player of world.getAllPlayers()) {
    try {
      out.push({ id: player.id, dimension: player.dimension.id, location: player.location });
    } catch { /* player left mid-tick */ }
  }
  return out;
}

function removeProjectionActors(dimensionId, projectionId) {
  let dim;
  try { dim = world.getDimension(dimensionId); } catch { return; }
  let entities;
  try { entities = dim.getEntities({ type: ENTITY_ID, tags: [`lm_p_${projectionId}`] }); } catch { return; }
  for (const e of entities) {
    if (!e || e.typeId !== ENTITY_ID) continue;
    try { e.remove(); } catch { /* best effort; startup sweep is the final backstop */ }
  }
}

function actorGeo(entity) {
  try {
    const tags = entity.getTags();
    for (const tag of tags) if (tag.startsWith("lm_g_")) return Number(tag.slice(5));
  } catch { /* invalid entity */ }
  return NaN;
}

function rotationY(entity) {
  try {
    const r = entity.getRotation();
    return ((r.y % 360) + 360) % 360;
  } catch { return NaN; }
}

// A tiny AABB can still occupy a placement cell. Keep the physical ghost
// outside the entire build, in the same X/Z chunk. Only the RP root moves
// back to the logical origin. HUD picking and saved anchors stay unchanged.
function parkingY(placement, dim) {
  const floor = dim.heightRange.min;
  const below = placement.min[1] - 10;
  return below >= floor ? below : placement.max[1] + 10;
}

function actorDestination(plan, target) {
  const origin = plan.placement.entityLocation;
  const offset = target && Array.isArray(target.offset) ? target.offset : [0, 0, 0];
  return { x: origin.x + offset[0], y: origin.y + offset[1] - target.lift, z: origin.z + offset[2] };
}

/** Express the player ray in an unrotated actor's canonical local frame. */
function localRayForActor(head, direction, center, rotation) {
  if (!rotation) return { origin: head, direction };
  // Geometry yaw theta maps local vectors with T(-theta), so its inverse is
  // T(theta). `rotation` here is the actual entity yaw, not the state rotation.
  const inv = (360 - ((rotation % 360) + 360) % 360) % 360;
  const [ox, , oz] = transformCellOffset(head.x - center.x, 0, head.z - center.z, "none", inv);
  const [dx, , dz] = transformCellOffset(direction.x, 0, direction.z, "none", inv);
  return {
    origin: { x: center.x + ox, y: head.y, z: center.z + oz },
    direction: { x: dx, y: direction.y, z: dz }
  };
}

const projectedCellCaches = new Map();
const sectionPlans=new Map(),viewerKeys=new Map();
function sparseCell(s,x,y,z){
  if(x<0||y<0||z<0||x>=s.size[0]||y>=s.size[1]||z>=s.size[2])return;
  const key=(x*s.size[1]+y)*s.size[2]+z,a=s.pickCells;
  let l=0,h=a.length-1;
  while(l<=h){const m=(l+h)>>>1;if(a[m][0]===key)return a[m][1];if(a[m][0]<key)l=m+1;else h=m-1;}
}
function sectionLift(y,dim){
  // Tall structures may occupy the entire dimension. Park each slice 40
  // cells away vertically, without leaving its X/Z chunk or world limits.
  const {min,max}=dim.heightRange;
  if(y<min||y>=max)return null;
  return y-40>=min?40:-40;
}
function rayBox(origin, direction, min, max, maxT) {
  let tmin = 0, tmax = maxT;
  for (const axis of ["x", "y", "z"]) {
    const o = origin[axis], d = direction[axis];
    if (Math.abs(d) < 1e-7) {
      if (o < min[axis] || o > max[axis]) return null;
    } else {
      let t1 = (min[axis] - o) / d, t2 = (max[axis] - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return tmin >= 0 && tmin <= maxT ? tmin : null;
}

/**
 * Geometry-aware crosshair pick for large minimal-profile projections. Bedrock
 * block raycasts ignore custom entity models, so intersect the view ray with
 * the actually rendered local cuboids and map the nearest hit to a source cell.
 */
function pickProjectedBlock(player, maxDistance = 16) {
  if (!player || !player.isValid) return null;
  let head, direction, dimId;
  try { head = player.getHeadLocation(); direction = player.getViewDirection(); dimId = player.dimension.id; } catch { return null; }
  // A real solid surface closer than the ghost occludes it. Allow flush faces.
  try {
    const h=player.getBlockFromViewDirection({maxDistance,includeLiquidBlocks:false,includePassableBlocks:false});
    if(h?.block && h.faceLocation){
      const a=h.block.location,f=h.faceLocation;
      maxDistance=Math.min(maxDistance,Math.hypot(a.x+f.x-head.x,a.y+f.y-head.y,a.z+f.z-head.z)+0.002);
    }
  } catch {}
  const snapshot = [{ dimension: dimId, location: player.location }];
  let best = null;
  for (const p of Object.values(state.projections)) {
    if (!p || p.hidden || p.dimension !== dimId) continue;
    const struct = CATALOG.structures[p.structure];
    if (!struct || !Array.isArray(struct.pickGeos)) continue;
    let plan;
    try { plan = struct.sections ? sectionPlans.get(p.id) : planProjection(p, struct, { maxActorsPerProjection: CONFIG.runtime.maxActorsPerProjection }); } catch { continue; }
    if (!plan || !plan.placement || !isNearPlayers(plan.placement, p, snapshot, p.dimension, CONFIG.runtime.maxActivationRadius)) continue;
    const base = plan.placement.entityLocation;

    const geometryYaw = ((plan.yaw || 0) % 360 + 360) % 360;
    for (const actor of plan.actors) {
      if(actor.far || actor.role==="border")continue;
      const li = actor.geo - (struct.geometryBase || 0);
      const bound = struct.pickBounds && struct.pickBounds[li];
      const cubes = struct.pickGeos[li];
      if (!bound || !cubes) continue;
      const off = actor.offset || [0, 0, 0];
      const tolerance = 0;
      const ax = base.x + off[0], ay = base.y + off[1], az = base.z + off[2];
      const localRay = localRayForActor(head, direction, { x: ax, y: ay, z: az }, geometryYaw);
      const rh = localRay.origin, rd = localRay.direction;
      const boundsMin = { x: ax + bound[0] / 16 - tolerance, y: ay + bound[1] / 16 - tolerance, z: az - bound[5] / 16 - tolerance };
      const boundsMax = { x: ax + bound[3] / 16 + tolerance, y: ay + bound[4] / 16 + tolerance, z: az - bound[2] / 16 + tolerance };
      const coarse = rayBox(rh, rd, boundsMin, boundsMax, best ? best.t : maxDistance);
      if (coarse === null) continue;
      for (const c of cubes) {
        const min = { x: ax + c[0] / 16 - tolerance, y: ay + c[1] / 16 - tolerance, z: az - (c[2] + c[5]) / 16 - tolerance };
        const max = { x: ax + (c[0] + c[3]) / 16 + tolerance, y: ay + (c[1] + c[4]) / 16 + tolerance, z: az - c[2] / 16 + tolerance };
        let t = rayBox(rh, rd, min, max, best ? best.t : maxDistance);
        // A merged surface can contain the eye. Find the next internal grid boundary.
        if(t===0&&(c[3]>16||c[4]>16||c[5]>16)){
          let next=Infinity;
          for(const k of ['x','y','z']){
            if(Math.abs(rd[k])<1e-7)continue;
            const u=rh[k]-min[k],v=rd[k]>0?Math.floor(u+1e-6)+1:Math.ceil(u-1e-6)-1;
            const distance=(v-u)/rd[k];
            if(distance>1e-5)next=Math.min(next,distance);
          }
          if(next<maxDistance&&['x','y','z'].every(k=>{const q=rh[k]+rd[k]*(next+1e-5);return q>=min[k]&&q<max[k]}))t=next;
        }
        // A ray starting inside a translucent cuboid intersects it at t=0 in
        // every direction. That is not a crosshair target; ignore internal
        // starts and require entering a surface from outside (positive distance).
        if (t !== null && t > 1e-5 && c[6]>=0 && (!best || t < best.t)) {
          // Enter the hit box by a fraction of a pixel. Convert the hit in the
          // actor's local frame back to its original (unrotated) cell.
          const q=struct.actorOffsets?.[li]||[0,0,0],inside=t+1e-5;
          const cell=[Math.floor(rh.x+rd.x*inside-ax+q[0]+0.5),Math.floor(rh.y+rd.y*inside-ay+q[1]),Math.floor(rh.z+rd.z*inside-az+q[2]+0.5)];
          best = {t,tileIndex:c[6],struct,projectionId:p.id,cell};
        }
      }
    }
  }
  if (!best) return null;
  let sourceId = null,woodAxis=null,hint=null,site=null;
  if (best.tileIndex >= 0) {
    let cached = projectedCellCaches.get(best.struct.name);
    if (!cached && !best.struct.sections) {
      cached = new Map();
      for (const c of best.struct.pickCells || []) cached.set(`${c[0]},${c[1]},${c[2]}`, c[3]);
      projectedCellCaches.set(best.struct.name, cached);
    }
    const [bx,by,bz]=best.cell;
    const pi=best.struct.sections ? sparseCell(best.struct,bx,by,bz) : cached.get(best.cell.join(","));
    if(pi===undefined||best.struct.paletteTileIndexes[pi]!==best.tileIndex)return null;
    sourceId=best.struct.paletteNames[pi];const projection=state.projections[best.projectionId];if(!projection)return null;site=targetAt(projection,best.struct,best.cell,pi);const info=best.struct.hints?.[pi];if(info&&projection)hint=rotateHint(info,projection);woodAxis=best.struct.woodAxes?.[pi];if(woodAxis&&woodAxis!=="y"&&state.projections[best.projectionId]?.rotation%180)woodAxis=woodAxis==="x"?"z":"x";
  }
  return { ...site,projectionId: best.projectionId, tileIndex: best.tileIndex, sourceId, woodAxis, hint, cell:best.cell, distance: best.t };
}

/**
 * Idempotent diff between desired actors and loaded entities. Every world mutation
 * consumes one operation from the per-tick budget so a large layer switch cannot
 * monopolise the tick.
 */
function reconcileProjection(id, budget) {
  const p = state.projections[id];
  if (!p) return { complete: true, ops: 0 };
  const struct = CATALOG.structures[p.structure];
  let dim;
  try { dim = world.getDimension(p.dimension); } catch { return { complete: true, ops: 0, issue: "BAD_DIMENSION" }; }
  if(struct?.sections)budget=Math.min(budget,6);
  let actual = [];
  try { actual = dim.getEntities({ type: ENTITY_ID, tags: [`lm_p_${id}`] }).filter((e) => e && e.typeId === ENTITY_ID); } catch { return { complete: false, ops: 0, issue: "ENTITY_QUERY_FAILED" }; }
  let desired = new Map();
  let plan = null;
  let issue = null;
  let near = false;
  if (struct) {
    try {
      const placement = placementGeometry(p, struct);
      near = !p.hidden && (CONFIG.runtime.alwaysActive === true || isNearPlayers(placement, p, playerSnapshots(), p.dimension, CONFIG.runtime.maxActivationRadius));
      if (near) {
        const key=viewerKeys.get(id);
        const prior=sectionPlans.get(id);
        if(struct.sections && prior && prior.source===p && prior.key===key && prior.cap===sharedActorCap)plan=prior;
        else {
          plan = planProjection(p, struct, { maxActorsPerProjection: Math.max(1, sharedActorCap), players:struct.sections?playerSnapshots():undefined });
          if(struct.sections) sectionPlans.set(id,Object.assign(plan,{source:p,key,cap:sharedActorCap}));
        }
        if (plan.error) issue = plan.error;
        else {
          const parked = parkingY(plan.placement, dim);
          for (const a of plan.actors) {
            const ay=plan.placement.entityLocation.y+(a.offset?.[1]??0);
            const lift=struct.sections&&plan.placement.size[1]>64?sectionLift(ay,dim):ay-parked;
            if(lift===null)continue;
            desired.set(a.geo, { ...a, yaw: plan.yaw, lift });
          }
        }
      }
    } catch (err) {
      issue = `PLAN_ERROR:${err && err.message ? err.message : String(err)}`;
    }
  } else issue = "MISSING_STRUCTURE";
  nearCache.set(id, near);
  let ops = 0;
  let complete = true;
  const matched = new Set();
  const removedIds = new Set();

  // Remove stale actors and duplicate physical entities first.
  for (const entity of actual) {
    const geo = actorGeo(entity);
    // Recreate legacy ghosts and any actor switching sides at the world
    // floor. Never send a new lift paired with an old physical position.
    let lift;
    try { lift = entity.getProperty("lm:lift"); } catch { /* stale actor */ }
    if (!desired.has(geo) || matched.has(geo) || lift !== desired.get(geo).lift) {
      if (ops >= budget) { complete = false; break; }
      try { entity.remove(); removedIds.add(entity.id); ops++; } catch { complete = false; }
    } else matched.add(geo);
  }
  if (complete) {
    for (const entity of actual) {
      if (removedIds.has(entity.id)) continue;
      const geo = actorGeo(entity);
      const target = desired.get(geo);
      if (!target) continue;
      let currentGeo = undefined;
      try { currentGeo = entity.getProperty("lm:geo"); } catch { /* set below if budget allows */ }
      if (currentGeo !== geo) {
        if (ops >= budget) { complete = false; break; }
        try { entity.setProperty("lm:geo", geo); ops++; } catch { complete = false; break; }
      }
      let currentTex = undefined;
      try { currentTex = entity.getProperty("lm:tex"); } catch { /* set below if budget allows */ }
      if (currentTex !== target.tex) {
        if (ops >= budget) { complete = false; break; }
        try { entity.setProperty("lm:tex", target.tex); ops++; } catch { complete = false; break; }
      }
      let needsRotation = rotationY(entity) !== target.yaw;
      // Move/anchor changes keep the same geo/tex pair, so matched actors must also
      // follow the placement's entity origin. Without this the projection state and
      // bounds move while the rendered entities stay at their old coordinates.
      if (plan) {
        const destination = actorDestination(plan, target);
        let here = null;
        try { here = entity.location; } catch { here = null; }
        if (here && (Math.abs(here.x - destination.x) > 1e-4 || Math.abs(here.y - destination.y) > 1e-4 || Math.abs(here.z - destination.z) > 1e-4)) {
          if (ops >= budget) { complete = false; break; }
          let moved = false;
          // Location and yaw must travel in the same teleport operation. A
          // separate setRotation first makes every actor swing around its OLD
          // origin; the client briefly renders that intermediate pose as the
          // projection flying away before the teleport pulls it back.
          try {
            entity.teleport(destination, { rotation: { x: 0, y: target.yaw } });
            moved = true; needsRotation = false; ops++;
          } catch { moved = false; }
          if (!moved) {
            // A failed teleport should not leave stale model positions: recreate next pass.
            try { entity.remove(); ops++; } catch { complete = false; break; }
            complete = false;
            break;
          }
        }
      }
      if (needsRotation) {
        if (ops >= budget) { complete = false; break; }
        try { entity.setRotation({ x: 0, y: target.yaw }); ops++; } catch { complete = false; break; }
      }
    }
  }
  if (complete && plan) {
    let deferredSections = 0;
    for (const [geo, target] of desired.entries()) {
      if (matched.has(geo)) continue;
      if (ops >= budget) { complete = false; break; }
      let stage = "spawn";
      try {
        const dest=actorDestination(plan,target);
        if(struct.sections && typeof dim.isChunkLoaded==="function"&&!dim.isChunkLoaded(dest)){deferredSections++;continue;}
        const e = dim.spawnEntity(ENTITY_ID, dest);
        stage = "addTags";
        e.addTag("lm_actor");
        e.addTag(`lm_p_${id}`);
        e.addTag(`lm_g_${geo}`);
        stage = "setLift";
        e.setProperty("lm:lift", target.lift);
        stage = "setGeo";
        e.setProperty("lm:geo", geo);
        stage = "setTex";
        e.setProperty("lm:tex", target.tex);
        stage = "setRotation";
        e.setRotation({ x: 0, y: target.yaw });
        ops++;
      } catch (err) {
        // Distributed-origin large models contain sections across 360+ blocks.
        // Sections outside the player's loaded/ticking chunks throw here. Skip
        // them and keep spawning nearby sections instead of starving the whole
        // projection behind whichever section happens to sort first.
        if (Array.isArray(target.offset) && target.offset.some((v) => v !== 0)) {
          deferredSections++;
          continue;
        }
        complete = false;
        issue = `SPAWN_FAILED@${stage}:${err && err.message ? err.message : String(err)}`;
        break;
      }
    }
    if (deferredSections > 0 && !struct?.sections) {
      complete = false;
      issue = `SECTION_DEFERRED: ${deferredSections} section(s) outside loaded/ticking chunks; nearby sections still rendered and retried in background`;
    }
  }
  if (issue) {
    const previous = runtimeIssues.get(id);
    if (previous !== issue) {
      runtimeIssues.set(id, issue);
      log(`${id}: ${issue}`);
    }
  } else runtimeIssues.delete(id);
  return { complete, ops, issue };
}

function tickWork() {
  init();
  passes++;
  const players = playerSnapshots();
  for (const p of Object.values(state.projections)) {
    const struct = CATALOG.structures[p.structure];
    if (!struct) continue;
    let near = false;
    try {
      near = !p.hidden && (CONFIG.runtime.alwaysActive === true || isNearPlayers(placementGeometry(p, struct), p, players, p.dimension, CONFIG.runtime.maxActivationRadius));
    } catch { near = false; }
    if(struct.sections && (!near || passes%4===0 || !viewerKeys.has(p.id))){
      const key=near?players.filter(pl=>pl.dimension===p.dimension).map(pl=>[pl.id,Math.floor(pl.location.x/4),Math.floor(pl.location.y/4),Math.floor(pl.location.z/4)].join(",")).sort().join("|"):"";
      if(viewerKeys.get(p.id)!==key){viewerKeys.set(p.id,key);dirty.add(p.id);}
      if(!near)sectionPlans.delete(p.id);
    }
    if (near !== Boolean(nearCache.get(p.id))) {
      nearCache.set(p.id, near);
      dirty.add(p.id);
    }
  }
  // Share the global actor budget between currently active projections. This is a
  // deliberate global degradation: no player is singled out because visibility is shared.
  let activeCount = 0;
  for (const near of nearCache.values()) if (near) activeCount++;
  const nextSharedCap = Math.max(1, Math.min(CONFIG.runtime.maxActorsPerProjection, Math.floor(CONFIG.runtime.maxActorsTotal / Math.max(1, activeCount))));
  if (nextSharedCap !== sharedActorCap || activeCount !== lastActiveCount) {
    sharedActorCap = nextSharedCap;
    lastActiveCount = activeCount;
    for (const [id, near] of nearCache.entries()) if (near) dirty.add(id);
  }
  // Periodic anti-entropy repairs manual /kill @e or external add-on cleanup without
  // querying entities every tick.
  if (passes % 20 === 0) for (const [id, near] of nearCache.entries()) if (near) dirty.add(id);
  if (passes % 20 === 0) {
    try { sweepOrphanEntities(); } catch (err) { log(`ORPHAN_SWEEP_FAILED: ${err && err.stack ? err.stack : err}`); }
  }

  if (orphanCleanup.length) {
    const job = orphanCleanup.shift();
    removeProjectionActors(job.dimension, job.id);
  }
  const started = Date.now();
  let budget = CONFIG.runtime.actorOpsPerTick;
  for (const id of [...dirty]) {
    const result = reconcileProjection(id, budget);
    dirty.delete(id);
    budget -= result.ops;
    if (!result.complete) dirty.add(id);
    if (budget <= 0 || Date.now() - started >= CONFIG.runtime.scriptBudgetMs) break;
  }
}

function commit(draft, actor, message, dirtyId, quiet = false, persist = true, confirmingId = null) {
  try {
    if (persist) {
      const saved = movePreviews.size ? { ...draft, projections: { ...draft.projections } } : draft;
      for (const [id, preview] of movePreviews) {
        if (id !== confirmingId) saved.projections[id] = preview.original;
      }
      saveState(world, saved);
    }
  } catch (err) {
    if (!quiet) reply(actor, "§c投影保存失败，请稍后重试。§r");
    log(`save failed: ${err && err.stack ? err.stack : err}`);
    return false;
  }
  state = draft;
  if (!quiet) reply(actor, message);
  if (dirtyId) {
    dirty.add(dirtyId);
    // A player-visible style/orientation change must not be animated across
    // several ticks at the background ops budget: rotating half of the layers
    // and teleporting the rest later looks like the model is splitting/jumping.
    // Reconcile this one projection immediately; only large leftovers continue
    // through the normal per-tick queue.
    try {
      if(CATALOG.structures[state.projections[dirtyId]?.structure]?.sections){sectionPlans.delete(dirtyId);return true;}
      const result = reconcileProjection(dirtyId, Math.max(CONFIG.runtime.actorOpsPerTick, 8192));
      if (result.complete) dirty.delete(dirtyId);
      else dirty.add(dirtyId);
    } catch (err) {
      log(`IMMEDIATE_RECONCILE_FAILED ${dirtyId}: ${err && err.stack ? err.stack : err}`);
      dirty.add(dirtyId);
    }
  }
  return true;
}

function getManagedProjection(actor, id) {
  const p = Object.prototype.hasOwnProperty.call(state.projections, id) && state.projections[id];
  if (!p) throw new Error(`NOT_FOUND: projection ${id} does not exist`);
  if (!canManage(actor, p)) throw new Error("FORBIDDEN: you can only change your own projections");
  return p;
}

function boundsText(p, struct) {
  const place = placementGeometry(p, struct);
  return `core=${place.max[0]},${place.max[1]},${place.min[2]} bounds [${place.min.join(", ")}]..[${place.max.join(", ")}], size ${place.size.join("x")}`;
}

function projectionSummary(p) {
  const size = CATALOG.structures[p.structure] ? CATALOG.structures[p.structure].size.join("x") : "missing";
  return `${p.id} ${p.structure}(${size}) owner=${p.ownerName} pos=${p.x},${p.y},${p.z} mode=${p.mode.toUpperCase()} axis=${p.axis.toUpperCase()} layer=${p.current} range=${p.range[0]}..${p.range[1]} ${p.hidden ? "hidden" : "shown"}`;
}

function parseBool(value) {
  if (value === true || value === "true" || value === "1") return true;
  if (value === false || value === "false" || value === "0") return false;
  return null;
}

function parseStyleValue(key, raw) {
  const value = String(raw);
  if (key === "color" || key === "accent") {
    if (!COLORS.includes(value)) throw new Error(`BAD_STYLE: ${key} must be one of ${COLORS.join(", ")}`);
    return value;
  }
  if (["opacity", "currentopacity", "builtopacity", "futureopacity"].includes(key)) {
    const v = normalizeOpacity(value);
    if (!v) throw new Error(`BAD_STYLE: opacity must be one of ${OPACITIES.join(", ")} (percent keys) or an equivalent decimal`);
    return v;
  }
  if (key === "future") {
    if (!FUTURE_MODES.includes(value)) throw new Error("BAD_STYLE: future must be ghost or hidden");
    return value;
  }
  if (key === "builtdim") {
    const b = parseBool(raw);
    if (b === null) throw new Error("BAD_STYLE: builtDim must be true or false");
    return b;
  }
  if (key === "border") {
    const b = parseBool(raw);
    if (b === null) throw new Error("BAD_STYLE: border must be true or false");
    return b;
  }
  throw new Error("BAD_STYLE: key must be color, opacity, accent, currentOpacity, builtOpacity, futureOpacity, future, builtDim or border");
}

function execute(actor, action, args, options = {}) {
  init();
  const quiet = options && options.quiet === true;
  const persist = !options || options.persist !== false;
  if (!actor || (!actor.isPlayer && !actor.isConsole)) throw new Error("FORBIDDEN: state-changing commands require a player or the server console");
  action = String(action || "").toLowerCase();
  args = args || [];

  if (["pos1","pos2","frame","clearbox","export","progress","cancel"].includes(action)) {
    if (!isAdmin(actor)) throw Error("FORBIDDEN: 需要 lm:admin 标签或服务器控制台权限。");
    return selectBox(actor,action,args,message=>reply(actor,message));
  }
  if (action === "help") {
    if (isAdmin(actor)) reply(actor,"选区：/lm:pos1 [x y z]、/lm:pos2 [x y z]、/lm:frame、/lm:export 名称、/lm:progress、/lm:cancel、/lm:clearbox");
    reply(actor, "Commands: /lm:structures, /lm:list [all], /lm:place <structure> <x> <y> <z> [rot] [mirror] [axis], /lm:info|delete|show|hide <id>, /lm:move <id> <x> <y> <z>, /lm:rotate <id> <deg>, /lm:mirror <id> <none|x|z>, /lm:anchor <id> <ax> <ay> <az>, /lm:mode <id> <full|layer|progressive|range>, /lm:layer <id> <next|prev|set> [n], /lm:range <id> <lo> <hi>, /lm:axis <id> <x|y|z>, /lm:style <id> <key> <value>, /lm:opacity <id> <25|40|60|80>, /lm:currentopacity|builtopacity|futureopacity <id> <25|40|60|80>, /lm:distance <id> <blocks>, /lm:maxblocks <id> <count>. In /lm:style quote numeric values, or use the numeric opacity commands. Fallback: /scriptevent lm:cmd <action> ...");
    return;
  }
  if (action === "whoami") {
    reply(actor, `playerId=${actor.id} admin=${isAdmin(actor)}. Admin bootstrap: an operator runs /tag @s add ${CONFIG.adminTags[0] || "lm:admin"}; add the printed id to config.json adminIds and run proj build.`);
    return;
  }
  if(action==="printer" && actor.isConsole){reply(actor,printer.command(args));return}
  if(action==="version"){
    reply(actor,"LM 1.0.29 | "+(CATALOG.hot.mode==="standard"?"standard":"client")+" | r"+CATALOG.revision+" / "+CATALOG.hot.id+" | "+Object.keys(CATALOG.structures).length+" structures");return;
  }
  if(action==="resources" && actor.isConsole){
    for(const s of Object.values(CATALOG.structures)) log("RESOURCE "+s.name+" "+(resourceLabel(CATALOG,s,s.name).rawtext[1].translate||"NONE"));
    return;
  }
  if(action==="probe" && actor.isConsole){
    const p=state.projections[String(args[0])];if(!p)throw Error("NOT_FOUND");
    const struct=CATALOG.structures[p.structure],dim=world.getDimension(p.dimension);
    const sample=planProjection({...p,mode:"full"},struct,{maxActorsPerProjection:32,players:[{dimension:p.dimension,location:{x:p.x,y:p.y,z:p.z}}]}).actors.find(a=>a.role!=="border");
    if(!sample)throw Error("NO_NEARBY_GEOMETRY");
    const e=dim.spawnEntity(ENTITY_ID,{x:p.x+0.5,y:p.y,z:p.z+0.5});
    try{
      e.setProperty("lm:geo",sample.geo);e.setProperty("lm:tex",sample.tex);
      system.run(()=>{try{
        const g=e.getProperty("lm:geo"),t=e.getProperty("lm:tex");
        log("PROBE "+p.structure+" geo="+g+" tex="+t+" "+(g===sample.geo&&t===sample.tex?"PASS":"FAIL"));
      }finally{try{e.remove();}catch{}}});
    }catch(err){e.remove();throw err;}
    return;
  }
  if (action === "structures") {
    const names = Object.keys(CATALOG.structures).sort();
    if (!names.length) { reply(actor, "No structures are installed."); return; }
    reply(actor, names.map((n) => { const s = CATALOG.structures[n]; return `${n}: ${s.size.join("x")}, ${s.blockCount} blocks, axes=${(s.geometryAxes || []).join("")}`; }).join(" | "));
    return;
  }
  if (action === "list") {
    const showAll = isAdmin(actor) && String(args[0] || "").toLowerCase() === "all";
    const list = Object.values(state.projections).filter((p) => showAll || CONFIG.runtime.sharedControl === true || (actor.isPlayer && p.owner === actor.id) || actor.isConsole);
    if (!list.length) { reply(actor, "No projections to list."); return; }
    reply(actor, list.map(projectionSummary).join(" | "));
    return;
  }
  if (action === "place") {
    const structureName = String(args[0] || "");
    const struct = CATALOG.structures[structureName];
    if (!struct) throw new Error(`NOT_FOUND: structure ${structureName} is not installed`);
    if (args.length < 4) throw new Error("USAGE: place <structure> <x> <y> <z> [rot] [mirror] [axis]");
    const x = Number(args[1]), y = Number(args[2]), z = Number(args[3]);
    if (![x, y, z].every(Number.isInteger)) throw new Error("BAD_COORDINATE: x, y and z must be integers");
    if (Math.abs(x) > 30000000 || Math.abs(z) > 30000000 || Math.abs(y) > 4096) throw new Error("BAD_COORDINATE: coordinate is outside the supported world range");
    const rotation = args[4] === undefined ? 0 : normalizeRotation(args[4]);
    if (rotation === null) throw new Error("BAD_ROTATION: rotation must be 0, 90, 180 or 270");
    const mirror = args[5] === undefined ? "none" : String(args[5]).toLowerCase();
    if (!MIRRORS.includes(mirror)) throw new Error("BAD_MIRROR: mirror must be none, x or z");
    if (!getOrientation(struct, mirror, rotation).data) {
      throw new Error(`ORIENTATION_NOT_SUPPORTED: ${structureName} does not support mirror ${mirror} with rotation ${rotation}`);
    }
    const bakedAxes = struct.geometryAxes || ["y"];
    const axis = args[6] === undefined ? (bakedAxes.includes("y") ? "y" : bakedAxes[0]) : String(args[6]).toLowerCase();
    if (!AXES.includes(axis)) throw new Error("BAD_AXIS: axis must be x, y or z");
    if (!bakedAxes.includes(axis)) throw new Error(`AXIS_NOT_BAKED: ${structureName} has axes ${bakedAxes.join("")}; re-import with --axes xyz`);
    const total = Object.keys(state.projections).length;
    if (total >= CONFIG.runtime.maxProjections) throw new Error(`LIMIT: server projection limit ${CONFIG.runtime.maxProjections} reached`);
    const owned = Object.values(state.projections).filter((p) => p.owner === actor.id).length;
    if (CONFIG.runtime.sharedControl !== true && owned >= CONFIG.runtime.maxPerPlayer) throw new Error(`LIMIT: per-player projection limit ${CONFIG.runtime.maxPerPlayer} reached`);
    const draft = cloneState(state);
    const id = `p${draft.nextId++}`;
    const temp = {
      id, owner: actor.id, ownerName: actor.name, structure: structureName,
      dimension: actor.player ? actor.player.dimension.id : "minecraft:overworld",
      // Large minimal-profile structures can need ~1000 render entities for
      // FULL. Start them on a single layer so placement itself cannot create a
      // client/server spike; the user can explicitly switch to FULL afterward.
      x, y, z, anchor: [0, 0, 0], rotation, mirror, axis,
      mode: struct.defaultMode || (struct.geometryProfile === "minimal" ? "layer" : "full"), current: 0, range: [0, 0],
      hidden: false, distance: struct.sections?64:clamp(CONFIG.defaults.distance, 4, 128),
      maxBlocks: Math.max(1, Math.min(CONFIG.defaults.maxBlocks, Math.max(1, struct.blockCount))),
      border: CONFIG.defaults.border !== false, style: defaultStyle(), createdAt: Date.now(), updatedAt: Date.now()
    };
    tidyProjection(temp, struct, CATALOG.revision);
    draft.projections[id] = temp;
    return commit(draft, actor, `Placed ${id}: ${projectionSummary(temp)}; ${boundsText(temp, struct)}. Use /lm:mode ${id} ..., /lm:layer ${id} next. Display is global.`, id, quiet);
  }

  const id = String(args[0] || "");
  if (action === "info") {
    const p = getManagedProjection(actor, id);
    const struct = CATALOG.structures[p.structure];
    if (!struct) { reply(actor, `${projectionSummary(p)} (structure missing from current pack)`); return; }
    reply(actor, `${projectionSummary(p)}; rotation=${p.rotation} mirror=${p.mirror}; anchor=${p.anchor.join(",")}; distance=${p.distance} maxBlocks=${p.maxBlocks}; style=${JSON.stringify(p.style)} border=${p.border}; ${boundsText(p, struct)}; global visibility for all clients`);
    return;
  }
  if (action === "actors") {
    const p = getManagedProjection(actor, id);
    let dim;
    try { dim = world.getDimension(p.dimension); } catch { reply(actor, `${id}: dimension unavailable`); return; }
    let actual = [];
    try { actual = dim.getEntities({ type: ENTITY_ID, tags: [`lm_p_${id}`] }).filter((e) => e && e.typeId === ENTITY_ID); } catch { reply(actor, `${id}: entity query failed`); return; }
    const parts = actual.map((e) => {
      let g = "?", t = "?", y = "?", pitch = "?", at = "?";
      try {
        g = e.getProperty("lm:geo"); t = e.getProperty("lm:tex");
        const r = e.getRotation(); y = r.y; pitch = r.x;
        const loc = e.location; at = `${loc.x.toFixed(2)},${loc.y.toFixed(2)},${loc.z.toFixed(2)}`;
      } catch { /* partial diagnostics */ }
      return `g${g}/t${t}/yaw${y}/pitch${pitch}@${at}`;
    });
    const issue = runtimeIssues.get(id);
    let playerDiag = "";
    try {
      const locs = world.getAllPlayers().map((pl) => `${pl.name}@${pl.dimension.id}:${pl.location.x.toFixed(1)},${pl.location.y.toFixed(1)},${pl.location.z.toFixed(1)}`);
      const diagPlayers = world.getAllPlayers();
      if (diagPlayers.length) {
        const dp0 = diagPlayers[0];
        const aim = pickProjectedBlock(dp0, 32);
        let viewText = "";
        try {
          const h = dp0.getHeadLocation(), v = dp0.getViewDirection();
          viewText = ` head=${h.x.toFixed(2)},${h.y.toFixed(2)},${h.z.toFixed(2)} view=${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
        } catch { /* optional */ }
        locs.push(`aim=${aim ? `${aim.sourceId || "unknown"}@${aim.distance.toFixed(2)}` : "none"}${viewText}`);
      }
      if (locs.length) playerDiag = `; players ${locs.join(" | ")}`;
    } catch { /* optional diagnostics */ }
    reply(actor, `${id}: ${actual.length} live render entities${parts.length ? " [" + parts.slice(0, 12).join(", ") + (parts.length > 12 ? ", ..." : "") + "]" : ""}${issue ? `; last issue: ${issue}` : ""}${playerDiag}`);
    return;
  }
  const token = options?.previewToken;
  const preview = movePreviews.get(id);
  if (preview && (action !== "move" || token !== preview.token || actor.id !== preview.owner)) {
    throw new Error("PREVIEW_BUSY: 此投影正在跟随移动，请先确认或取消移动。");
  }
  if (token !== undefined || !persist || options?.cancelPreview) {
    if (action !== "move" || typeof token !== "string" || !token.length || !actor.isPlayer || !actor.id) {
      throw new Error("BAD_PREVIEW: 移动会话无效。");
    }
    if (options?.cancelPreview) {
      // Use the actual snapshot, never coordinates sent by a stale form.
      // Cancellation also works for a session whose player has left.
      if (!preview) return true;
      const draft = cloneState(state);
      draft.projections[id] = cloneState(preview.original);
      const ok = commit(draft, actor, "", id, true, false);
      if (ok) movePreviews.delete(id);
      return ok;
    }
    if (persist && !preview) throw new Error("BAD_PREVIEW: 移动会话已结束。");
  }
  if (action === "delete" || action === "remove") {
    const p = getManagedProjection(actor, id);
    const draft = cloneState(state);
    delete draft.projections[id];
    if (!commit(draft, actor, `Deleted ${id}.`, null, quiet)) return false;
    dirty.delete(id);
    nearCache.delete(id);sectionPlans.delete(id);viewerKeys.delete(id);
    orphanCleanup.push({ dimension: p.dimension, id });
    return true;
  }

  const draft = cloneState(state);
  const p = getManagedProjection(actor, id);
  const dp = draft.projections[id];
  const struct = CATALOG.structures[dp.structure];
  if (!struct) throw new Error(`MISSING_STRUCTURE: ${dp.structure} is not in the current pack; it is not rendered`);
  let success = "";
  if(action==="core"||action==="nudge"){
    if(action==="core"&&args.length===1){reply(actor,boundsText(dp,struct));return}
    const next=moveCore(dp,struct,args.slice(1).map(Number),action==="nudge",world.getDimension(dp.dimension).heightRange);
    dp.x=next.x;dp.y=next.y;dp.z=next.z;
    success="Adjusted "+id+" "+boundsText(dp,struct);
  } else if (action === "move") {
    if (args.length < 4) throw new Error("USAGE: move <id> <x> <y> <z>");
    const x = Number(args[1]), y = Number(args[2]), z = Number(args[3]);
    if (![x, y, z].every(Number.isInteger) || Math.abs(x) > 30000000 || Math.abs(z) > 30000000 || Math.abs(y) > 4096) throw new Error("BAD_COORDINATE: x, y, z must be valid integers");
    dp.x = x; dp.y = y; dp.z = z;
    success = `Moved ${id}; ${boundsText(dp, struct)}`;
    if (!persist && !preview) movePreviews.set(id, { token, owner: actor.id, original: cloneState(p) });
  } else if (action === "rotate" || action === "rotation") {
    const rotation = normalizeRotation(args[1]);
    if (rotation === null) throw new Error("BAD_ROTATION: rotation must be 0, 90, 180 or 270");
    if (!getOrientation(struct, dp.mirror, rotation).data) {
      throw new Error(`ORIENTATION_NOT_SUPPORTED: ${dp.structure} does not support rotation ${rotation} with the current mirror`);
    }
    const centered = centerPreservingTransform(dp, { ...dp, rotation }, struct);
    dp.x = centered.x; dp.y = centered.y; dp.z = centered.z; dp.rotation = rotation;
    // Activation already measures distance to the full world bounding box.
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Rotated ${id} to ${rotation} degrees (clockwise from above); ${boundsText(dp, struct)}; layer count ${layerCount(struct, dp)}`;
  } else if (action === "mirror") {
    const mirror = String(args[1] || "").toLowerCase();
    if (!MIRRORS.includes(mirror)) throw new Error("BAD_MIRROR: mirror must be none, x or z");
    if (!struct.orientations[effectiveOrientation(mirror, dp.rotation).key]) {
      throw new Error(`ORIENTATION_NOT_BAKED: ${dp.structure} uses the large-structure minimal profile; only rotation 0 with mirror none is baked`);
    }
    const centered = centerPreservingTransform(dp, { ...dp, mirror }, struct);
    dp.x = centered.x; dp.y = centered.y; dp.z = centered.z; dp.mirror = mirror;
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Mirrored ${id}: ${mirror}; ${boundsText(dp, struct)}`;
  } else if (action === "anchor") {
    if (args.length < 4) throw new Error("USAGE: anchor <id> <ax> <ay> <az>");
    const anchor = [Number(args[1]), Number(args[2]), Number(args[3])];
    if (!anchor.every(Number.isInteger) || anchor.some((n, i) => n < 0 || n >= struct.size[i])) throw new Error(`BAD_ANCHOR: anchor must be inside [0..${struct.size[0]-1}], [0..${struct.size[1]-1}], [0..${struct.size[2]-1}]`);
    dp.anchor = anchor;
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Anchor ${id} set to ${anchor.join(",")}; the specified world cell stays the pivot; ${boundsText(dp, struct)}`;
  } else if (action === "mode") {
    const mode = String(args[1] || "").toLowerCase();
    if (!MODES.includes(mode)) throw new Error("BAD_MODE: use full, layer, progressive or range");
    dp.mode = mode;
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Mode ${id}: ${mode.toUpperCase()}; layer ${dp.current}/${layerCount(struct, dp)-1}; range ${dp.range[0]}..${dp.range[1]}`;
  } else if (action === "layer") {
    const sub = String(args[1] || "").toLowerCase();
    const count = layerCount(struct, dp);
    if (sub === "next" || sub === "prev") {
      dp.current = clamp(dp.current + (sub === "next" ? 1 : -1), 0, count - 1);
    } else if (sub === "set") {
      const n = Number(args[2]);
      if (!Number.isInteger(n) || n < 0 || n >= count) throw new Error(`BAD_LAYER: layer must be an integer in [0, ${count - 1}]`);
      dp.current = n;
    } else throw new Error("USAGE: layer <id> <next|prev|set> [n]");
    if (options?.focusLayer && (dp.mode === "full" || dp.mode === "range")) dp.mode = "layer";
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Layer ${id}: ${dp.current}/${count-1} on axis ${dp.axis.toUpperCase()}`;
  } else if (action === "range") {
    const lo = Number(args[1]), hi = Number(args[2]);
    const count = layerCount(struct, dp);
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi < lo || hi >= count) throw new Error(`BAD_RANGE: require integers 0 <= lo <= hi <= ${count-1}`);
    dp.range = [lo, hi]; dp.mode = "range";
    success = `Range ${id}: ${lo}..${hi}; mode RANGE`;
  } else if (action === "axis") {
    const axis = String(args[1] || "").toLowerCase();
    if (!AXES.includes(axis)) throw new Error("BAD_AXIS: axis must be x, y or z");
    if (!(struct.geometryAxes || []).includes(axis)) throw new Error(`AXIS_NOT_BAKED: ${dp.structure} has axes ${(struct.geometryAxes || []).join("")}; re-import with --axes xyz`);
    dp.axis = axis;
    tidyProjection(dp, struct, CATALOG.revision);
    success = `Axis ${id}: ${axis.toUpperCase()}; ${layerCount(struct, dp)} layers; layer ${dp.current}`;
  } else if (action === "show" || action === "hide") {
    const scope = args[1] === undefined ? "all" : String(args[1]).toLowerCase();
    if (scope !== "all") throw new Error("USAGE: show|hide <id> [all]");
    dp.hidden = action === "hide";
    success = `${id} is now ${dp.hidden ? "hidden" : "shown"} for every player (global visibility)`;
  } else if (action === "panelstyle") {
    // Chat and script-event arguments are strings, not typed panel patches.
    const patch = args[1];
    if (!actor.isPlayer || args.length !== 2 || !patch || typeof patch !== "object" ||
        Array.isArray(patch) || !Object.keys(patch).length) {
      throw new Error("BAD_STYLE: 无效的面板设置。");
    }
    for (const [key, value] of Object.entries(patch)) {
      if (key === "border" && typeof value === "boolean") dp.border = value;
      else if ((key === "color" || key === "accent") && typeof value === "string" && COLORS.includes(value)) {
        dp.style[key] = value;
      } else if ((key === "opacity" || key === "currentOpacity") &&
          (typeof value === "string" || typeof value === "number") && OPACITIES.includes(String(value))) {
        dp.style[key] = String(value);
      } else throw new Error("BAD_STYLE: 样式选项或取值无效。");
    }
    success = "已保存投影样式。";
  } else if (action === "style") {
    if (args.length < 3) throw new Error("USAGE: style <id> <key> <value>");
    const keyRaw = String(args[1]);
    const key = keyRaw.toLowerCase();
    const value = parseStyleValue(key, args[2]);
    const styleKey = { color: "color", accent: "accent", opacity: "opacity", currentopacity: "currentOpacity", builtopacity: "builtOpacity", futureopacity: "futureOpacity", future: "future", builtdim: "builtDim", border: "border" }[key];
    if (styleKey === "border") dp.border = value;
    else dp.style[styleKey] = value;
    success = `Style ${id}: ${styleKey}=${String(value)}. Styles affect all viewers; available colors: ${COLORS.join(", ")}; opacity keys: ${OPACITIES.join(", ")}.`;
  } else if (action === "distance") {
    const n = Number(args[1]);
    if (!Number.isInteger(n) || n < 4 || n > 256) throw new Error("BAD_DISTANCE: distance must be an integer in [4, 256]");
    dp.distance = n;
    success = `Distance ${id}: requested ${n} blocks; effective server activation radius is capped at ${Math.min(n, CONFIG.runtime.maxActivationRadius)}. This is a shared server-side cull, not per-player visibility.`;
  } else if (action === "maxblocks") {
    const n = Number(args[1]);
    if (!Number.isInteger(n) || n < 1 || n > 32768) throw new Error("BAD_MAX_BLOCKS: maximum displayed blocks must be an integer in [1, 32768]");
    dp.maxBlocks = n;
    success = `Visible block budget for ${id}: ${n} source blocks (tile granularity; shared by all viewers)`;
  } else {
    throw new Error(`UNKNOWN_ACTION: ${action}`);
  }
  dp.updatedAt = Date.now();
  const confirming = persist && preview && action === "move";
  const ok = commit(draft, actor, success, id, quiet, persist, confirming ? id : null);
  if (ok && confirming) movePreviews.delete(id);
  if(ok && ["core","nudge","move","rotate","rotation","mirror","anchor"].includes(action))printer.stopProjection(id);
  return ok;
}

function deferCommand(origin, action, args) {
  const actor = actorFrom(origin);
  system.run(() => {
    try { execute(actor, action, args); } catch (err) {
      const text = err && err.message ? err.message : String(err);
      reply(actor, `§c${text}§r`);
      const code = text.split(":")[0];
      if (!["NOT_FOUND", "FORBIDDEN", "BAD_COORDINATE", "BAD_ROTATION", "BAD_MIRROR", "BAD_AXIS", "AXIS_NOT_BAKED", "BAD_ANCHOR", "BAD_MODE", "BAD_LAYER", "BAD_RANGE", "BAD_STYLE", "BAD_DISTANCE", "BAD_MAX_BLOCKS", "BAD_NAME", "USAGE", "UNKNOWN_ACTION", "LIMIT"].includes(code)) log(`command error: ${err && err.stack ? err.stack : text}`);
    }
  });
}

function opt(names) { return names.map(([type, name]) => ({ type, name })); }

system.beforeEvents.startup.subscribe((initEvent) => {
  try {
    const registry = initEvent.customCommandRegistry;
    const S = A.String;
    const I = A.Integer;
    const register = (name, description, mandatory, optional, action) => {
      registry.registerCommand({
        name: `lm:${name}`, description, permissionLevel: any,
        mandatoryParameters: opt(mandatory), optionalParameters: opt(optional)
      }, (origin, ...args) => {
        // Custom-command numeric literals are not accepted by a String parameter.
        // Dedicated Integer-typed opacity commands avoid forcing /lm:style users
        // to quote values such as "40".
        if (action.startsWith("style:")) return deferCommand(origin, "style", [args[0], action.slice(6), String(args[1])]);
        return deferCommand(origin, action, args);
      });
    };
    register("help", "Show LM Projection command help", [], [], "help");
    for (const key of ["pos1","pos2"]) register(key,"选取对角方块，省略坐标时使用准星",[],[[I,"x"],[I,"y"],[I,"z"]],key);
    register("frame","查看选区和边框",[],[],"frame");
    register("progress","查看导出进度",[],[],"progress");
    register("cancel","取消选区导出",[],[],"cancel");
    register("clearbox","清除自己的选区",[],[],"clearbox");
    register("export","导出选区到 BDS 日志",[[S,"name"]],[],"export");
    register("whoami", "Show your stable player id and admin status", [], [], "whoami");
    register("version","查看投影库版本和标识",[],[],"version");
    register("structures", "List installed projection structures", [], [], "structures");
    register("list", "List your projections (admins may use: all)", [], [[S, "scope"]], "list");
    register("place", "Place a shared translucent projection", [[S, "structure"], [I, "x"], [I, "y"], [I, "z"]], [[I, "rotation"], [S, "mirror"], [S, "axis"]], "place");
    const idOnly = (name, desc) => register(name, desc, [[S, "id"]], [], name);
    idOnly("info", "Show projection state, bounds and style");
    register("actors", "Admin diagnostics: list live render entities for a projection", [[S, "id"]], [], "actors");
    register("show", "Show all layers of a projection for everyone", [[S, "id"]], [[S, "scope"]], "show");
    register("hide", "Hide a projection for everyone", [[S, "id"]], [[S, "scope"]], "hide");
    register("delete", "Delete one of your projections (admins: any)", [[S, "id"]], [], "delete");
    register("remove", "Alias of lm:delete", [[S, "id"]], [], "delete");
    register("move", "Move a projection's anchor world cell", [[S, "id"], [I, "x"], [I, "y"], [I, "z"]], [], "move");
    register("rotate", "Rotate clockwise viewed from above", [[S, "id"], [I, "degrees"]], [], "rotate");
    register("mirror", "Mirror a projection: none, x or z", [[S, "id"], [S, "mirror"]], [], "mirror");
    register("anchor", "Change the local anchor cell keeping the pivot world cell", [[S, "id"], [I, "ax"], [I, "ay"], [I, "az"]], [], "anchor");
    register("mode", "Set FULL, LAYER, PROGRESSIVE or RANGE", [[S, "id"], [S, "mode"]], [], "mode");
    register("layer", "Select current layer: next, prev or set N", [[S, "id"], [S, "action"]], [[I, "number"]], "layer");
    register("range", "Show a closed layer range and switch to RANGE mode", [[S, "id"], [I, "low"], [I, "high"]], [], "range");
    register("axis", "Set the layer axis: x, y or z", [[S, "id"], [S, "axis"]], [], "axis");
    register("style", "Set a finite style key/value for a projection", [[S, "id"], [S, "key"], [S, "value"]], [], "style");
    for (const key of ["opacity", "currentopacity", "builtopacity", "futureopacity"]) {
      register(key, `Set ${key}: 25, 40, 60 or 80 (numeric input, no quotes)`, [[S, "id"], [I, "percent"]], [], `style:${key}`);
    }
    register("distance", "Set shared server-side activation distance", [[S, "id"], [I, "blocks"]], [], "distance");
    register("maxblocks", "Set shared visible source-block budget", [[S, "id"], [I, "count"]], [], "maxblocks");
  } catch (err) {
    log(`CUSTOM_COMMAND_REGISTRATION_FAILED: ${err && err.stack ? err.stack : err}`);
  }
});

system.afterEvents.scriptEventReceive.subscribe((event) => {
  if (event.id !== "lm:cmd") return;
  const actor = actorFrom(event);
  const parts = String(event.message || "").trim().split(/\s+/).filter(Boolean);
  system.run(() => {
    try { execute(actor, parts[0] || "help", parts.slice(1)); } catch (err) {
      const text = err && err.message ? err.message : String(err);
      reply(actor, `§c${text}§r`);
      log(`scriptevent error: ${err && err.stack ? err.stack : text}`);
    }
  });
});

try {
  world.afterEvents.entityLoad.subscribe((event) => {
    const entity = event.entity;
    if (!entity || entity.typeId !== ENTITY_ID) return;
    // Defer one tick: spawnEntity() returns before addTag() has run for a new
    // legitimate actor. Late-loaded crash orphans are removed immediately.
    system.run(() => {
      try {
        if (!bootstrapped || !state || !entity.isValid) return;
        if (!actorBelongsToLiveProjection(entity)) entity.remove();
      } catch { /* entity/player left mid-tick; periodic sweep is the backstop */ }
    });
  });
} catch (err) {
  log(`ENTITY_LOAD_SWEEP_REGISTRATION_FAILED: ${err && err.stack ? err.stack : err}`);
}

system.runInterval(() => {
  try { tickWork(); } catch (err) {
    log(`TICK_ERROR: ${err && err.stack ? err.stack : err}`);
  }
}, CONFIG.runtime.tickInterval);

try {
  installProjectionUi({ printer, world, system, getState: () => state, getCatalog: () => CATALOG, actorFrom, isAdmin, canManage, execute, log, pickProjectedBlock });
} catch (err) {
  log(`UI_INSTALL_FAILED: ${err && err.stack ? err.stack : err}`);
}

log(`runtime loaded: revision ${CATALOG.revision}, ${Object.keys(CATALOG.structures).length} structure(s), server API @minecraft/server`);

function rotateHint([dir,axis,tag,extra],{mirror,rotation}){
 const d=['north','east','south','west'];
 if(extra)tag=(tag||'')+' '+rotateHint([extra,null,''],{mirror,rotation});
 if(tag?.startsWith('刻度')){let i=parseInt(tag.slice(2));if(mirror==='x')i=-i;if(mirror==='z')i=8-i;tag=tag.replace(/^刻度[0-9]+/,'刻度'+((i+rotation/22.5+32)%16))}
 if(mirror==='x'||mirror==='z')tag=tag?.replace(/[左右]铰/,v=>v==='左铰'?'右铰':'左铰');
 if(mirror==='x')dir=({east:'west',west:'east'})[dir]||dir;
 if(mirror==='z')dir=({north:'south',south:'north'})[dir]||dir;
 if(d.includes(dir))dir=d[(d.indexOf(dir)+rotation/90)%4];
 if(rotation%180&&axis&&axis!=='y')axis=axis==='x'?'z':'x';
 return [({north:'朝北',south:'朝南',east:'朝东',west:'朝西',up:'朝上',down:'朝下'})[dir],({x:'东西',y:'竖直',z:'南北'})[axis],tag].filter(Boolean).join(' ');
}
