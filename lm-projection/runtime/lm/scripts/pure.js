// Pure runtime rules shared by the Bedrock scripts and Node tests.
// This file must not import Node APIs or @minecraft/server.
export const MODES = ["full", "layer", "progressive", "range"];
export const AXES = ["x", "y", "z"];
export const ROTATIONS = [0, 90, 180, 270];
export const MIRRORS = ["none", "x", "z"];
export const COLORS = ["cyan", "blue", "green", "gold", "orange", "red", "magenta", "white"];
export const OPACITIES = ["25", "40", "60", "80"];
export const FUTURE_MODES = ["ghost", "hidden"];

/** Ownership policy shared by chat commands and the DDUI panel. */
export function canManageProjection(actorId, actorIsPlayer, ownerId, admin = false) {
  return admin === true || (actorIsPlayer === true && typeof actorId === "string" && actorId === ownerId);
}

/**
 * Follow-move target: X/Z follow player translation; Y is controlled only by
 * look pitch relative to the pitch at session start. Up (more negative pitch)
 * raises the projection; player jumping/falling does not change projection Y.
 */
export function followMoveTarget(start, current, startPitch, currentPitch, before, blocksPerDegree = 0.2) {
  const dx = Math.round(current.x - start.x);
  const dz = Math.round(current.z - start.z);
  const dy = Math.round(-(currentPitch - startPitch) * blocksPerDegree);
  const y = Math.max(-4000, Math.min(4000, before.y + dy));
  return { dx, dz, dy: y - before.y, target: { x: before.x + dx, y, z: before.z + dz } };
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
}

export function normalizeOpacity(value) {
  const s = String(value);
  if (OPACITIES.includes(s)) return s;
  if (s === "0.25") return "25";
  if (s === "0.4" || s === "0.40") return "40";
  if (s === "0.6" || s === "0.60") return "60";
  if (s === "0.8" || s === "0.80") return "80";
  return null;
}

export function normalizeRotation(value) {
  const n = Number(value);
  return ROTATIONS.includes(n) ? n : null;
}

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function effectiveOrientation(mirror, rotation) {
  if (mirror === "z") {
    const r = mod(rotation + 180, 360);
    return { bakedMirror: "x", yaw: 0, key: `x_${r}` };
  }
  return { bakedMirror: mirror === "x" ? "x" : "none", yaw: 0, key: `${mirror === "x" ? "x" : "none"}_${rotation}` };
}

const rotatedLayers=new WeakMap();
export function getOrientation(structure, mirror, rotation) {
  const eff = effectiveOrientation(mirror, rotation);
  const baked = structure.orientations[eff.key];
  if (baked) return { ...eff, data: baked, runtimeRotation: 0 };
  // Rigid runtime rotation for minimal-profile models. Only the default
  // geometry is baked; a Y-axis yaw on every actor rotates that geometry in
  // place. Actor offsets and hit-test coordinates are rotated by the same
  // right-handed top-view rule. The baked catalog is never mutated.
  if (mirror === "none" && structure.geometryProfile === "minimal" &&
      !structure.overviewPieces && structure.orientations.none_0) {
    const r = normalizeRotation(rotation);
    if (r) {
      const base = structure.orientations.none_0;
      const b = base.bounds;
      // Rotate inclusive cell coordinates about cell (0,0,0), just like picking and printing.
      const a=transformCellOffset(...b.min,"none",r), z=transformCellOffset(...b.max,"none",r);
      const min=a.map((v,i)=>Math.min(v,z[i])),max=a.map((v,i)=>Math.max(v,z[i]));
      const bounds={min,max,edgeMax:max.map(v=>v+1),size:max.map((v,i)=>v-min[i]+1)};
      // Cache only the 3 rotated views of the static layers, never duplicate their pieces.
      let cache=rotatedLayers.get(base);
      if(!cache){cache=new Map();rotatedLayers.set(base,cache)}
      if(!cache.has(r)){
        const axes={y:base.axes.y};
        for(const srcAxis of ["x","z"]){
          const source=base.axes[srcAxis];if(!source)continue;
          const d=transformCellOffset(srcAxis==="x"?1:0,0,srcAxis==="z"?1:0,"none",r);
          const axis=d[0]?"x":"z",srcFlip=(d[0]||d[2])<0;
          axes[axis]={...source,srcAxis,srcFlip,layers:srcFlip?source.layers.slice().reverse():source.layers};
        }
        cache.set(r,axes);
      }
      const entityYaw = r;
      const data = { key: eff.key, mirror: "none", rotation: r, yaw: entityYaw, bounds, axes: cache.get(r) };
      return { ...eff, yaw: entityYaw, data, runtimeRotation: r };
    }
  }
  return { ...eff, data: baked, runtimeRotation: 0 };
}

/** Rotate an actor offset around its entity origin using Bedrock yaw (+ = clockwise above). */
export function rotateRuntimeOffset(offset, rotation) {
  return rotation ? transformCellOffset(offset[0], offset[1], offset[2], "none", rotation) : offset.slice();
}

/** Cell-index transform around the centre of a cell; y is never changed by placement transforms. */
export function transformCellOffset(sx, sy, sz, mirror, rotation) {
  let x = sx, z = sz;
  if (mirror === "x") x = -x;
  else if (mirror === "z") z = -z;
  const r = mod(rotation, 360);
  let ox, oz;
  if (r === 0) { ox = x; oz = z; }
  else if (r === 90) { ox = -z; oz = x; }
  else if (r === 180) { ox = -x; oz = -z; }
  else { ox = z; oz = -x; }
  return [ox || 0, sy || 0, oz || 0];
}

/**
 * With canonical geometry baked around local cell (0,0,0), an anchor at local
 * cell A is realised by moving the entity origin to W - R*M(A).
 */
export function placementGeometry(p, structure) {
  const orientation = getOrientation(structure, p.mirror, p.rotation);
  if (!orientation.data) throw new Error(`Catalog has no orientation ${orientation.key}`);
  const d = transformCellOffset(p.anchor[0], p.anchor[1], p.anchor[2], p.mirror, p.rotation);
  const cell0 = [p.x - d[0], p.y - d[1], p.z - d[2]];
  const min = [cell0[0] + orientation.data.bounds.min[0], cell0[1] + orientation.data.bounds.min[1], cell0[2] + orientation.data.bounds.min[2]];
  const size = orientation.data.bounds.size;
  const max = [min[0] + size[0] - 1, min[1] + size[1] - 1, min[2] + size[2] - 1];
  const center = [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2];
  return {
    orientation,
    cell0,
    entityLocation: { x: cell0[0] + 0.5, y: cell0[1], z: cell0[2] + 0.5 },
    min, max, size, center
  };
}

/**
 * Rotate/mirror in place: keep the old world-space bounding-box centre and
 * translate the (integer) placement so the new orientation is centred there.
 * Anchor cells are at half-block centres, so for even-sized structures the
 * raw orientation about an anchor cell can shift the box by an integer cell.
 */
export function centerPreservingTransform(beforeP, nextP, structure) {
  const before = placementGeometry(beforeP, structure).center;
  const after = placementGeometry(nextP, structure).center;
  // Quantize centers separately so half-cell parity changes never accumulate on a round trip.
  const shift = [0, 1, 2].map((i) => Math.floor(before[i]) - Math.floor(after[i]));
  return { ...nextP, x: nextP.x + shift[0], y: nextP.y + shift[1], z: nextP.z + shift[2] };
}

export function layerCount(structure, p) {
  const orientation = getOrientation(structure, p.mirror, p.rotation);
  const axis = orientation.data && orientation.data.axes[p.axis];
  return axis ? axis.layers.length : 0;
}

export function roleStyleIndex(style, role) {
  let color = style.color;
  let opacity = style.opacity;
  if (role === "current") { color = style.accent; opacity = style.currentOpacity; }
  else if (role === "future") { opacity = style.futureOpacity; }
  else if (role === "built" && style.builtDim) { opacity = style.builtOpacity; }
  const c = COLORS.indexOf(color);
  const o = OPACITIES.indexOf(opacity);
  if (c < 0 || o < 0) throw new Error(`Invalid style ${color}/${opacity}`);
  return c * OPACITIES.length + o;
}

export function visibleLayerSpecs(p, count) {
  const cur = clamp(p.current, 0, Math.max(0, count - 1));
  const specs = [];
  if (p.mode === "full") {
    for (let l = 0; l < count; l++) specs.push({ layer: l, role: "normal" });
  } else if (p.mode === "layer") {
    specs.push({ layer: cur, role: "current" });
  } else if (p.mode === "range") {
    const lo = clamp(p.range[0], 0, Math.max(0, count - 1));
    const hi = clamp(p.range[1], 0, Math.max(0, count - 1));
    for (let l = Math.min(lo, hi); l <= Math.max(lo, hi); l++) specs.push({ layer: l, role: "normal" });
  } else if (p.mode === "progressive") {
    for (let l = 0; l < count; l++) {
      if (l < cur) specs.push({ layer: l, role: p.style.builtDim ? "built" : "normal" });
      else if (l === cur) specs.push({ layer: l, role: "current" });
      else if (p.style.future === "ghost") specs.push({ layer: l, role: "future" });
    }
  } else {
    throw new Error(`Unknown mode ${p.mode}`);
  }
  return specs;
}

function priorityFor(layer, p, current) {
  if (p.mode === "layer") return 0;
  if (layer === current) return 0;
  if (p.mode === "progressive") {
    return layer < current ? 1000 + (current - layer) : 2000 + (layer - current);
  }
  return 1000 + Math.abs(layer - current);
}

/**
 * Compute the desired render actors for one placement. An actor is a pre-baked
 * layer tile entity; all actors of a placement share one anchor-relative origin.
 */
export function planProjection(p, structure, options = {}) {
  const placement = placementGeometry(p, structure);
  const orientation = placement.orientation;
  const axis = orientation.data.axes[p.axis];
  if (!axis) return { error: `AXIS_NOT_BAKED:${p.axis}`, actors: [], layerCount: 0, placement };
  const count = axis.layers.length;
  const current = clamp(p.current, 0, Math.max(0, count - 1));
  const specs = visibleLayerSpecs(p, count);
  const maxBlocks = Math.max(0, Math.trunc(p.maxBlocks));
  const maxActors = Math.max(0, Math.trunc(options.maxActorsPerProjection ?? 256));
  if (structure.sections) return planSections(p,structure,options,placement,orientation,specs,count,current,maxBlocks,maxActors);
  if (p.mode === "full" && Array.isArray(structure.overviewPieces)) {
    // Large-model dual representation: FULL keeps the compact section overview
    // (131 actors) while LAYER/RANGE use the per-original-Y slice geometry.
    const actors = [];
    let budget = maxBlocks, truncated = false, anything = false;
    for (const g of structure.overviewPieces) {
      if (actors.length >= maxActors || budget <= 0) { truncated = true; break; }
      if (g.blocks > budget) { truncated = true; continue; }
      const offset = Array.isArray(structure.actorOffsets) ? structure.actorOffsets[g.geo - (structure.geometryBase || 0)] || [0, 0, 0] : [0, 0, 0];
      actors.push({ geo: g.geo, tex: structure.textureBase + roleStyleIndex(p.style, "normal"), role: "normal", layer: 0, offset });
      budget -= g.blocks; anything = true;
    }
    actors.sort((a, b) => a.geo - b.geo);
    return {
      placement, orientation: orientation.data, orientationKey: orientation.key, yaw: orientation.yaw,
      layerCount: count, current, range: [clamp(p.range[0], 0, Math.max(0, count - 1)), clamp(p.range[1], 0, Math.max(0, count - 1))],
      actors, visibleLayers: anything ? [{ layer: 0, role: "normal", blocks: 131 }] : [], truncated,
      blockBudgetUsed: Math.max(0, maxBlocks - budget), maxBlocks
    };
  }
  const ordered = specs.map((s) => ({ ...s, priority: priorityFor(s.layer, p, current), blocks: axis.layers[s.layer].reduce((n, g) => n + g.blocks, 0) }))
    .sort((a, b) => a.priority - b.priority || a.layer - b.layer);
  const actors = [];
  let budget = maxBlocks;
  let truncated = false;
  const visibleLayers = [];
  const selectedActors = [];
  for (const spec of ordered) {
    if (budget <= 0 || actors.length >= maxActors) { truncated = true; break; }
    const style = roleStyleIndex(p.style, spec.role);
    const tex = structure.textureBase + style;
    let anything = false;
    for (const g of axis.layers[spec.layer]) {
      if (actors.length >= maxActors || budget <= 0) { truncated = true; break; }
      // A baked tile is atomic. Do not exceed the configured visible-block limit:
      // a budget smaller than every tile may legitimately show only the border.
      if (g.blocks > budget) { truncated = true; continue; }
      const offset = Array.isArray(structure.actorOffsets) ? structure.actorOffsets[g.geo - (structure.geometryBase || 0)] || [0, 0, 0] : [0, 0, 0];
      actors.push({ geo: g.geo, tex, role: spec.role, layer: spec.layer, offset });
      budget -= g.blocks;
      anything = true;
    }
    if (anything) visibleLayers.push({ layer: spec.layer, role: spec.role, blocks: spec.blocks });
  }
  // An optional wireframe bounds actor. It is styled with the highlight accent and
  // does not consume the source-block budget, but it does count as one entity.
  if (p.border && maxBlocks > 0 && actors.length < maxActors) {
    const borderGeo = structure.borderGeo && (structure.borderGeo[orientation.key] ?? structure.borderGeo[orientation.bakedMirror]);
    if (typeof borderGeo === "number") {
      actors.push({
        geo: borderGeo,
        tex: structure.textureBase + roleStyleIndex(p.style, "current"),
        role: "border",
        layer: -1,
        offset: Array.isArray(structure.actorOffsets) ? structure.actorOffsets[borderGeo - (structure.geometryBase || 0)] || [0, 0, 0] : [0, 0, 0]
      });
    }
  }
  const runtimeRotation = orientation.runtimeRotation || 0;
  if (runtimeRotation) for (const actor of actors) actor.offset = rotateRuntimeOffset(actor.offset || [0, 0, 0], runtimeRotation);
  // Keep a stable order for deterministic actor reconciliation / tests.
  actors.sort((a, b) => a.geo - b.geo);
  visibleLayers.sort((a, b) => a.layer - b.layer);
  return {
    placement,
    orientation: orientation.data,
    orientationKey: orientation.key,
    yaw: orientation.yaw,
    runtimeRotation,
    layerCount: count,
    current,
    range: [clamp(p.range[0], 0, Math.max(0, count - 1)), clamp(p.range[1], 0, Math.max(0, count - 1))],
    actors,
    visibleLayers,
    truncated,
    blockBudgetUsed: Math.max(0, maxBlocks - budget),
    maxBlocks
  };
}

export function distanceSquared(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function isNearPlayers(placement, p, players, dimensionId, maxActivationRadius) {
  const radius = Math.min(p.distance, maxActivationRadius);
  const c = { x: placement.center[0], y: placement.center[1], z: placement.center[2] };
  for (const pl of players || []) {
    if (pl.dimension !== dimensionId) continue;
    // Large projections (e.g. Sky City) are anchored at their canonical
    // minimum corner. Requiring the player to be within N blocks of the centre
    // would cull a player standing on the building while the render origin is
    // in an unloaded chunk. Activate by distance to the whole projected box,
    // which returns zero when the player is inside or at its boundary.
    if (Array.isArray(placement.size)) {
      const half = [placement.size[0] / 2, placement.size[1] / 2, placement.size[2] / 2];
      const dx = Math.max(Math.abs(pl.location.x - c.x) - half[0], 0);
      const dy = Math.max(Math.abs(pl.location.y - c.y) - half[1], 0);
      const dz = Math.max(Math.abs(pl.location.z - c.z) - half[2], 0);
      if (dx * dx + dy * dy + dz * dz <= radius * radius) return true;
    } else if (distanceSquared(pl.location, c) <= radius * radius) return true;
  }
  return false;
}
// For large imports only. Work in canonical coordinates so all rotations use
// the same sparse 32-cell grid. One observer close to a section wins over LOD.
function planSections(p,s,options,placement,orientation,specs,count,current,maxBlocks,maxActors) {
  const r=orientation.runtimeRotation||0,base=placement.entityLocation;
  const radius=Math.min(64,p.distance),near=Math.min(radius,24);
  const found=new Map(),roles=new Map(specs.map(v=>[v.layer,v.role]));
  const viewers=[];
  for(const pl of options.players||[]){
    if(pl.dimension!==p.dimension)continue;
    const q=rotateRuntimeOffset([pl.location.x-base.x,pl.location.y-base.y,pl.location.z-base.z],(360-r)%360);
    viewers.push(q);
    const lo=q.map(v=>Math.max(0,Math.floor((v-radius-1)/32)));
    const hi=q.map((v,i)=>Math.min(Math.floor((s.size[i]-1)/32),Math.floor((v+radius+1)/32)));
    for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
      const key=x+","+y+","+z,sec=s.sections[key];
      if(!sec)continue;
      const dx=Math.max(0,Math.abs(q[0]-x*32-15.5)-16);
      const dy=Math.max(0,Math.abs(q[1]-y*32-16)-16);
      const dz=Math.max(0,Math.abs(q[2]-z*32-15.5)-16);
      const d=dx*dx+dy*dy+dz*dz;
      if(d<=radius*radius && d<(found.get(sec)??Infinity))found.set(sec,d);
    }
  }
  const candidates=[];
  for(const [sec,d] of found){
    if(p.mode==="full"&&d>near*near){
      candidates.push({geo:sec.far,role:"normal",layer:-1,cost:sec.farCost,d,far:true});
      continue;
    }
    if(d>near*near&&p.mode==="progressive")continue;
    for(const [geo,layer,cost] of sec.pieces){
      const role=roles.get(layer);if(!role)continue;
      const off=s.actorOffsets[geo-s.geometryBase];
      let dist=Infinity;
      for(const q of viewers){
        const a=q[0]-off[0],b=q[1]-off[1],c=q[2]-off[2];
        dist=Math.min(dist,a*a+b*b+c*c);
      }
      candidates.push({geo,role,layer,cost,d:dist,far:false});
    }
  }
  candidates.sort((a,b)=>Number(b.role==="current")-Number(a.role==="current")||Number(a.far)-Number(b.far)||a.d-b.d||a.geo-b.geo);
  const actors=[],layers=new Map();let budget=maxBlocks;
  for(const a of candidates){
    if(actors.length>=Math.min(144,maxActors)||budget<=0)break;
    if(a.cost>budget)continue;
    const offset=rotateRuntimeOffset(s.actorOffsets[a.geo-s.geometryBase],r);
    actors.push({geo:a.geo,tex:s.textureBase+roleStyleIndex(p.style,a.role),offset,role:a.role,layer:a.layer,far:a.far});
    budget-=a.cost;
    if(a.layer>=0){
      const l=layers.get(a.layer)||{layer:a.layer,role:a.role,blocks:0};l.blocks+=a.cost;layers.set(a.layer,l);
    }
  }
  return {placement,orientation:orientation.data,orientationKey:orientation.key,yaw:orientation.yaw,runtimeRotation:r,
    layerCount:count,current,range:p.range,actors,visibleLayers:[...layers.values()],truncated:actors.length<candidates.length,
    blockBudgetUsed:maxBlocks-budget,maxBlocks};
}

export function northEastTop(p,s){
 const {min,max}=placementGeometry(p,s);
 return {x:max[0],y:max[1],z:min[2]};
}
export function moveCore(p,s,values,relative,limits){
 if(values.length!==3||!values.every(Number.isSafeInteger))throw Error("BAD_COORDINATE");
 const core=northEastTop(p,s),next={...p};
 for(const [i,k] of ["x","y","z"].entries())next[k]=p[k]+(relative?values[i]:values[i]-core[k]);
 const before=placementGeometry(p,s),after=placementGeometry(next,s);
 const excess=(b,i,lo,hi)=>Math.max(0,lo-b.min[i])+Math.max(0,b.max[i]-hi);
 for(let i=0;i<3;i++){
  const lo=i===1?limits.min:-30000000,hi=i===1?limits.max-1:30000000;
  if(!Number.isSafeInteger(next["xyz"[i]])||excess(after,i,lo,hi)>excess(before,i,lo,hi)||after.max[i]<lo||after.min[i]>hi)throw Error("BAD_COORDINATE");
 }
 return next;
}
