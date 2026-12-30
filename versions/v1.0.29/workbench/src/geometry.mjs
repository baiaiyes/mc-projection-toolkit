import {wetCells,waterBoxes,pickleBoxes} from './water29.mjs';
import {portalPlanes,carts} from './visual27.mjs';
import {repeatSet} from './repeat.mjs';
import {traits,details,orient} from './directions.mjs';
import {trapdoorRects,doorBoxes} from "./detail.mjs";
import { fail, assert } from "./errors.mjs";
import { boxesForShape } from "./shapes.mjs";
import { round } from "./util.mjs";

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function normalizeRotation(rotation) {
  const r = Number(rotation);
  if (![0, 90, 180, 270].includes(r)) fail("BAD_ROTATION", "rotation must be one of 0, 90, 180, 270");
  return r;
}

export function normalizeMirror(mirror) {
  if (!["none", "x", "z"].includes(mirror)) fail("BAD_MIRROR", "mirror must be none, x or z");
  return mirror;
}

/**
 * Rotate/mirror continuous coordinates around the centre of the anchor cell.
 * Rotation is clockwise when viewed from above; mirror is applied before rotation.
 * p is expressed in blocks relative to the anchor cell's minimum corner.
 */
export function transformPoint(x, y, z, mirror, rotation) {
  let px = x, pz = z;
  const dx = px - 0.5, dz = pz - 0.5;
  if (mirror === "x") px = 0.5 - dx;
  else if (mirror === "z") pz = 0.5 - dz;
  const ax = px - 0.5, az = pz - 0.5;
  const r = mod(rotation, 360);
  let ox, oz;
  if (r === 0) { ox = ax; oz = az; }
  else if (r === 90) { ox = -az; oz = ax; }
  else if (r === 180) { ox = -ax; oz = -az; }
  else { ox = az; oz = -ax; }
  const clean = (n) => (n === 0 ? 0 : n);
  return [clean(ox + 0.5), clean(y), clean(oz + 0.5)];
}

/** Cell-index offset relative to the anchor cell after a mirror/rotation. */
export function transformCellOffset(sx, sy, sz, mirror, rotation) {
  const p = transformPoint(sx + 0.5, sy + 0.5, sz + 0.5, mirror, rotation);
  return [Math.floor(p[0]) || 0, Math.floor(p[1]) || 0, Math.floor(p[2]) || 0];
}

/** Bounds of the complete source cuboid relative to the anchor cell, in whole cells. */
export function transformBounds(size, anchor, mirror, rotation) {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const cx of [-anchor[0], size[0] - anchor[0]]) {
    for (const cy of [-anchor[1], size[1] - anchor[1]]) {
      for (const cz of [-anchor[2], size[2] - anchor[2]]) {
        const p = transformPoint(cx, cy, cz, mirror, rotation);
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i], p[i]);
          max[i] = Math.max(max[i], p[i]);
        }
      }
    }
  }
  // Bounds corners are integer cell boundaries at the anchor's local origin.
  const minCell = min.map((v) => Math.round(v) || 0);
  const maxEdge = max.map((v) => Math.round(v) || 0);
  return {
    min: minCell,
    max: maxEdge.map((v, i) => v - 1),
    edgeMax: maxEdge,
    size: maxEdge.map((v, i) => v - minCell[i])
  };
}

export function effectiveGeometry(mirror, rotation) {
  const userMirror = normalizeMirror(mirror);
  const userRotation = normalizeRotation(rotation) % 360;
  if (userMirror === "z") {
    const rotation = (userRotation + 180) % 360;
    return { mirror: "x", rotation, yaw: 0, key: `x_${rotation}`, userMirror, userRotation };
  }
  return { mirror: userMirror, rotation: userRotation, yaw: 0, key: `${userMirror}_${userRotation}`, userMirror, userRotation };
}

function axisInfo(effectiveRotation) {
  const r = effectiveRotation % 360;
  // For each world axis: source canonical axis and whether source +axis maps to -world axis.
  if (r === 0) return { x: { axis: "x", flip: false }, y: { axis: "y", flip: false }, z: { axis: "z", flip: false } };
  if (r === 90) return { x: { axis: "z", flip: true }, y: { axis: "y", flip: false }, z: { axis: "x", flip: false } };
  if (r === 180) return { x: { axis: "x", flip: true }, y: { axis: "y", flip: false }, z: { axis: "z", flip: true } };
  return { x: { axis: "z", flip: false }, y: { axis: "y", flip: false }, z: { axis: "x", flip: true } };
}

function vertexKey(v) {
  return `${v[0].toFixed(4)},${v[1].toFixed(4)},${v[2].toFixed(4)}`;
}

/**
 * Build canonical layer pieces (mirror x/none at rotation 0) for one structure.
 * Returns geometric metadata and geometry descriptions without pack-level ids.
 */
export function buildCanonicalGeometry(structure, options = {}) {
  const size = structure.size;
  const anchor = options.anchor || [0, 0, 0];
  assert(Array.isArray(anchor) && anchor.length === 3, "BAD_ANCHOR", "Anchor must have three integers");
  for (let i = 0; i < 3; i++) assert(Number.isInteger(anchor[i]) && anchor[i] >= 0 && anchor[i] < size[i], "BAD_ANCHOR", "Anchor must be inside the structure");
  const tileSize = options.tileSize || 16;
  const maxLayerCells = options.maxLayerCells || 64;
  const tileWidth = options.tileWidth || 16;
  const repeatable=repeatSet(structure);
  const axes = options.axes || ["x", "y", "z"];
  const palette = structure.palette.slice(), woodAxes=palette.map(woodAxis), specs=palette.map(traits);
  const cuts=trapdoorRects(structure);
  const maxCubes = options.maxGeometryCubes || Infinity;

  const upgraded=structure.materialRevision>=27;
  const planes=upgraded?portalPlanes(structure):new Map(),models=upgraded?carts(structure):[];
  const water=structure.materialRevision>=29?wetCells(structure):new Set();
  const waterTile=structure.atlasTiles.findIndex(t=>t.key==='lm_water_layer'),waterCache=new Map();
  const virtual=[];
  for(const cart of models){
   const pi=palette.length;palette.push({shape:{kind:"cube"}});specs.push({});woodAxes.push(null);
   const pieces=cart.boxes.map(({k,b})=>({tileIndex:structure.atlasTiles.findIndex(t=>t.key==="lm_cart_"+k),boxes:[b]}));
   if(pieces.every(b=>b.tileIndex>=0))virtual.push([...cart.cell,pi,pieces]);
  }
  function buildForMirror(mirror) {
    const bounds = transformBounds(size, anchor, mirror, 0);
    const cells = structure.cells.concat(virtual).map(([x, y, z, p,cart]) => {
      const s = [x - anchor[0], y - anchor[1], z - anchor[2]];
      const d = transformCellOffset(s[0], s[1], s[2], mirror, 0);
      return { s, d, p,cart,wetKey:!cart&&water.size?(x*size[1]+y)*size[2]+z:-1,plane:planes.size&&palette[p].shape.kind==="portal"?planes.get([x,y,z].join()):null };
    });
    const byLayer = { x: [], y: [], z: [] };
    for (const axis of axes) {
      const n = bounds.size["xyz".indexOf(axis)];
      byLayer[axis] = Array.from({ length: n }, () => new Map());
      const ai = "xyz".indexOf(axis);
      const others = [0, 1, 2].filter((i) => i !== ai);
      for (const c of cells) {
        const layer = c.d[ai] - bounds.min[ai];
        if (layer < 0 || layer >= n) fail("INTERNAL_GEOMETRY", "Transformed cell escaped its layer bounds");
        // Tile bins are anchored at the canonical bounding-box minimum, so mirroring
        // a small structure across negative coordinates does not split it into
        // artificial -1/0 tiles.
        const tileKey = `${Math.floor((c.d[others[0]] - bounds.min[others[0]]) / tileWidth)},${Math.floor((c.d[others[1]] - bounds.min[others[1]]) / tileWidth)}`;
        let bucket = byLayer[axis][layer].get(tileKey);
        if (!bucket) { bucket = []; byLayer[axis][layer].set(tileKey, bucket); }
        bucket.push(c);
      }
    }
    const pieces = { x: [], y: [], z: [] };
    const geometries = [];
    let cubeCount = 0;
    for (const axis of axes) {
      const ai = "xyz".indexOf(axis);
      for (let layer = 0; layer < byLayer[axis].length; layer++) {
        const tiles = [...byLayer[axis][layer].entries()].sort((a, b) => a[0].localeCompare(b[0]));
        const layerPieces = [];
        for (const [tileKey, bucket] of tiles) {
          assert(bucket.filter(c=>!c.cart).length <= maxLayerCells, "LAYER_PIECE_TOO_DENSE", `Layer tile ${tileKey} contains ${bucket.length} cells, above limit ${maxLayerCells}`);
          const cubes = [];
          const sourceBlocks = bucket.filter(c=>!c.cart).length;
          // Boxes are supplied already in canonical geometry coordinates. Full-cube
          // groups above were binned using the transformed cell index d; complex
          // shapes below are transformed once from their original source cell.
          const emitBox = (min, max, tileIndex) => {
            const origin = [
              round((min[0] - 0.5) * tileSize, 4),
              round(min[1] * tileSize, 4),
              round((min[2] - 0.5) * tileSize, 4)
            ];
            const cubeSize = [round((max[0] - min[0]) * tileSize, 4), round((max[1] - min[1]) * tileSize, 4), round((max[2] - min[2]) * tileSize, 4)];
            if (cubeSize.some((v) => !(v > 0))) fail("INTERNAL_GEOMETRY", "Degenerate cube produced");
            cubes.push({ origin, size: cubeSize, tileIndex });
            cubeCount++;
            assert(cubeCount <= maxCubes, "OUTPUT_TOO_COMPLEX", `Baked geometry has more than ${maxCubes} cubes`);
          };

          // Greedy-mesh full cubes with the same texture inside this layer tile.
          // This turns a solid layer into a handful of larger cuboids instead of one
          // cube per block. Non-full shapes keep their individual cuboids.
          const simpleByTile = new Map();
          const complex = [];
          for (const cell of bucket) {
            if(cell.cart){for(const part of cell.cart)complex.push({cell,...part});continue}
            const p = palette[cell.p];
            const spec=specs[cell.p];let boxes = details(spec)??boxesForShape(p.shape);
            if(cell.plane)boxes=(cell.plane==="unknown"?["x","z"]:[cell.plane]).flatMap(axis=>boxesForShape({kind:"portal",axis}));
            if(upgraded&&["minecraft:end_portal","minecraft:end_gateway"].includes(p.source.name))boxes=p.source.name.endsWith("gateway")?[[0,0,0,1,1,1]]:[[0,.73,0,1,.75,1]];
            if(p.shape.kind==="trapdoor")boxes=doorBoxes(p.shape,boxes[0],cuts.get(p.tileIndex));
            if(structure.materialRevision>=29&&p.source.name==='minecraft:sea_pickle')boxes=pickleBoxes(p.source.states);
            if(waterTile>=0&&water.has(cell.wetKey)){
              const full=cell.s[1]+anchor[1]+1<size[1]&&water.has(cell.wetKey+size[2]);
              const ck=cell.p*2+Number(full);
              if(!waterCache.has(ck))waterCache.set(ck,waterBoxes(boxes,full));
              const free=waterCache.get(ck);
              if(free.length)complex.push({cell,boxes:free,tileIndex:waterTile,wetParent:p.tileIndex});
            }
            const isFull = !structure.atlasTiles[p.tileIndex].layers?.front && !spec.kind && !woodAxes[cell.p] && repeatable.has(p.tileIndex) && p.shape.kind === "cube" && boxes.length === 1 && boxes[0].every((v, i) => v === [0, 0, 0, 1, 1, 1][i]);
            if (isFull) {
              let group = simpleByTile.get(p.tileIndex);
              if (!group) { group = []; simpleByTile.set(p.tileIndex, group); }
              group.push(cell);
            } else complex.push({ cell, boxes, tileIndex: p.tileIndex });
          }
          const otherAxes = [0, 1, 2].filter((i) => i !== ai);
          const ua = otherAxes[0], va = otherAxes[1];
          for (const [tileIndex, group] of [...simpleByTile.entries()].sort((a, b) => a[0] - b[0])) {
            const remaining = new Map();
            for (const cell of group) remaining.set(`${cell.d[ua]},${cell.d[va]}`, cell);
            const sorted = [...remaining.keys()].map((key) => key.split(",").map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            for (const [u0, v0] of sorted) {
              if (!remaining.has(`${u0},${v0}`)) continue;
              let width = 1;
              while (width<4 && remaining.has(`${u0 + width},${v0}`)) width++;
              let height = 1;
              while(height<4) {
                let rowComplete = true;
                for (let du = 0; du < width; du++) if (!remaining.has(`${u0 + du},${v0 + height}`)) { rowComplete = false; break; }
                if (!rowComplete) break;
                height++;
              }
              const sample = remaining.get(`${u0},${v0}`);
              const box = new Array(6).fill(0);
              box[ai] = sample.d[ai]; box[ai + 3] = sample.d[ai] + 1;
              box[ua] = u0; box[ua + 3] = u0 + width;
              box[va] = v0; box[va + 3] = v0 + height;
              emitBox([box[0], box[1], box[2]], [box[3], box[4], box[5]], tileIndex);
              if(width>1||height>1)cubes[cubes.length-1].repeat=true;
              for (let dv = 0; dv < height; dv++) for (let du = 0; du < width; du++) remaining.delete(`${u0 + du},${v0 + dv}`);
            }
          }
          for (const item of complex) {
            const c0 = item.cell.s;
            for (const b of item.boxes) {
              const x0 = c0[0] + b[0], y0 = c0[1] + b[1], z0 = c0[2] + b[2];
              const x1 = c0[0] + b[3], y1 = c0[1] + b[4], z1 = c0[2] + b[5];
              let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
              for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
                const p2 = transformPoint(x, y, z, mirror, 0);
                for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p2[k]); max[k] = Math.max(max[k], p2[k]); }
              }
              emitBox(min, max, item.tileIndex);
              const emitted=cubes[cubes.length-1],shape=palette[item.cell.p].shape;
              if(item.wetParent!==undefined){emitted.waterParent=item.wetParent;emitted.localBox=b;continue}
              if(specs[item.cell.p].kind||specs[item.cell.p].f&&structure.atlasTiles[item.tileIndex].layers?.front)emitted.spec=orient(specs[item.cell.p],mirror,0);if(woodAxes[item.cell.p])emitted.wood=woodAxes[item.cell.p];if(shape.kind!=="cube"){emitted.localBox=b; if(shape.kind==="trapdoor")emitted.trap=shape;}
            }
          }
          const boundsMeta = cubeBounds(cubes);
          geometries.push({ mirror, axis, layer, tileKey, cubes, sourceBlocks, bounds: boundsMeta });
          layerPieces.push({ piece: geometries.length - 1, blocks: sourceBlocks });
        }
        pieces[axis].push(layerPieces);
      }
    }
    return { bounds, pieces, geometries, cubeCount };
  }

  // Only none and mirror-x are represented in baked geometry. Rotation is applied by
  // the rendered entity's yaw, so one geometry serves four rotations.
  const canonical = {};
  const allGeometries = [];
  let totalCubeCount = 0;
  for (const mirror of options.mirrors || ["none", "x"]) {
    const built = buildForMirror(mirror);
    totalCubeCount += built.cubeCount;
    canonical[mirror] = { bounds: built.bounds, pieces: built.pieces, builtGeometries: built.geometries };
    for (const g of built.geometries) {
      g.localId = allGeometries.length;
      allGeometries.push(g);
    }
  }
  // Rewrite per-mirror piece indexes to the local geometry id.
  for (const mirror of Object.keys(canonical)) {
    const builtGeometries = canonical[mirror].builtGeometries;
    for (const axis of ["x", "y", "z"]) {
      if (!canonical[mirror].pieces[axis]) continue;
      for (const layer of canonical[mirror].pieces[axis]) {
        for (const piece of layer) {
          piece.piece = builtGeometries[piece.piece].localId;
        }
      }
    }
    delete canonical[mirror].builtGeometries;
  }
  return { canonical, geometries: allGeometries, anchor, axes, cubeCount: totalCubeCount };
}

function cubeBounds(cubes) {
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const c of cubes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], c.origin[i]);
      max[i] = Math.max(max[i], c.origin[i] + c.size[i]);
    }
  }
  return { min, max };
}

/**
 * Final catalog orientation builder. Produces references to global geometry ids and
 * blocks counts for each world-axis layer.
 */
export function buildOrientationCatalog(structure, anchor, canonical, localIdByPiece, options = {}) {
  const orientations = {};
  for (const mirror of options.mirrors || ["none", "x"]) {
    for (const rotation of options.rotations || [0, 90, 180, 270]) {
      const key = `${mirror}_${rotation}`;
      const bounds = transformBounds(structure.size, anchor, mirror, rotation);
      const info = axisInfo(rotation);
      const axes = {};
      for (const worldAxis of ["x", "y", "z"]) {
        const src = info[worldAxis];
        const srcPieces = canonical[mirror].pieces[src.axis];
        const count = srcPieces.length;
        const layers = [];
        for (let l = 0; l < count; l++) {
          const cl = src.flip ? count - 1 - l : l;
          const pieces = srcPieces[cl].map((p) => ({ geo: localIdByPiece.get(p.piece), blocks: p.blocks }));
          layers.push(pieces);
        }
        axes[worldAxis] = { count, layers, srcAxis: src.axis, srcFlip: src.flip };
      }
      orientations[key] = { key, mirror, rotation, bounds, axes };
    }
  }
  return orientations;
}

import {woodAxis} from './wood.mjs';
