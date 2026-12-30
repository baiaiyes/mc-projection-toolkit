import {waterTiles,surfacePixel} from './water29.mjs';
import {cartTiles,tilePixel} from './visual27.mjs';
import {lookup,refine} from './resources.mjs';
import fs from "node:fs";
import path from "node:path";
import { encodePng, decodePng } from "./png.mjs";
import { hexToRgb, assertName } from "./util.mjs";
import { TEXTURE_KEY_RE } from "./util.mjs";
import { fail } from "./errors.mjs";

let baked;
function fallback(tile){
 if(!baked){const file=new URL('../textures/lm-generated.json',import.meta.url);baked=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}}
 if(Object.hasOwn(baked,tile.key)&&!tile.placeholder)return decodePng(Buffer.from(baked[tile.key],'base64'));
 return proceduralTile(tile.key,tile.color,tile.placeholder);
}
export const STYLE_COLORS = Object.freeze([
  { name: "cyan", tint: [0.25, 0.95, 1.0], hex: "#40f2ff" },
  { name: "blue", tint: [0.35, 0.65, 1.0], hex: "#5aa6ff" },
  { name: "green", tint: [0.4, 1.0, 0.5], hex: "#66ff80" },
  { name: "gold", tint: [1.0, 0.82, 0.3], hex: "#ffd14d" },
  { name: "orange", tint: [1.0, 0.58, 0.22], hex: "#ff9438" },
  { name: "red", tint: [1.0, 0.32, 0.32], hex: "#ff5252" },
  { name: "magenta", tint: [0.95, 0.4, 1.0], hex: "#f266ff" },
  { name: "white", tint: [1.0, 1.0, 1.0], hex: "#ffffff" }
]);

export const STYLE_OPACITIES = Object.freeze([
  { key: "25", value: 0.25, alpha: 64 },
  { key: "40", value: 0.4, alpha: 102 },
  { key: "60", value: 0.6, alpha: 153 },
  { key: "80", value: 0.8, alpha: 204 }
]);

function mix(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function pixelHash(key, x, y) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= x * 374761393 + y * 668265263;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function proceduralTile(key, hex, placeholder = false) {
  const tile = 16;
  const rgba = Buffer.alloc(tile * tile * 4);
  const [r, g, b] = hexToRgb(hex);
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const k = String(key || "");
  const isGlass = k.includes("glass") || k.endsWith("_pane");
  const isWater = k === "water";
  const isPortal = k === "nether_portal";
  const isQuartz = k.includes("quartz");
  const isPlanks = k.endsWith("_planks");
  const isLog = k.includes("_log") || k.includes("_stem") || k.includes("_wood") || k.includes("stripped_");
  const isLeaf = k.includes("leaves") || k.includes("grass") || k.includes("moss") || k.includes("vine") || k.includes("kelp") || k.includes("coral") || k.includes("bush") || k.includes("flower") || k.includes("poppy") || k.includes("orchid");
  const isLight = k.includes("glowstone") || k.includes("lantern") || k.includes("sea_lantern") || k.includes("torch") || k.includes("end_rod") || k.includes("redstone_lamp");
  const isMetal = k.includes("iron") || k.includes("anvil") || k.includes("chain") || k.includes("bell") || k.includes("hopper") || k.includes("rail");
  const isFabric = k.includes("carpet") || k.includes("wool");
  const isBrick = k.includes("brick") || k.includes("terracotta");
  for (let y = 0; y < tile; y++) {
    for (let x = 0; x < tile; x++) {
      let cr = r, cg = g, cb = b, ca = 255;
      if (placeholder) {
        const checker = ((x >> 2) + (y >> 2)) % 2 === 0;
        cr = checker ? 225 : 36; cg = checker ? 24 : 20; cb = checker ? 205 : 42;
      } else if (k.endsWith("_trapdoor")) {
        const edge=Math.min(x,y,15-x,15-y);
        const iron=k.startsWith("iron"),hinge=(x===2||x===13)&&y>=12;
        const windows=(k==="oak_trapdoor"||iron)&&[3,4,5,6,9,10,11,12].includes(x)&&[3,4,5,6,9,10,11,12].includes(y);
        const f=edge===0?0.54:edge===1?1.14:((x%4===0?0.76:0.98)+pixelHash(k,x,y)*0.13);
        cr=hinge?72:clampByte((iron?180:r)*f);cg=hinge?74:clampByte((iron?184:g)*f);cb=hinge?78:clampByte((iron?187:b)*f);ca=windows?0:255;
      } else if (isWater) {
        // Blue liquid with horizontal wave bands and small crests.
        const wave = (y + Math.round(Math.sin((x + y * 0.7) * 0.9) * 1.2)) % 5 === 0;
        const f = (wave ? 1.20 : 0.88) + pixelHash(k, x >> 1, y >> 1) * 0.13;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isPortal) {
        // Purple swirling portal field with darker edges and bright streaks.
        const edge = x === 0 || y === 0 || x === 15 || y === 15;
        const swirl = ((x * 3 + y * 2 + (x * y) % 7) % 13) < 3;
        let f = edge ? 0.55 : (swirl ? 1.24 : 0.82) + pixelHash(k, x, y) * 0.17;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isGlass) {
        // Dark frame, pale glass body and diagonal reflection: stained-glass
        // colors stay distinguishable instead of becoming flat cyan squares.
        const edge = x === 0 || y === 0 || x === 15 || y === 15 || x === 1 && (y < 4 || y > 12);
        let f = edge ? 0.55 : 0.96 + pixelHash(k, x >> 1, y >> 1) * 0.10;
        if (!edge && ((x + y) % 11 === 0 || (x + y) % 11 === 1 && x > 2 && x < 10)) f += 0.20;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isQuartz) {
        // Warm off-white polished quartz with soft diagonal mineral veins.
        const n = pixelHash(k, x, y);
        let f = 0.96 + n * 0.07;
        if ((x + y * 2) % 13 === 0 || (x * 3 + y) % 19 === 0) f *= 0.86;
        if ((x + y) % 13 === 3) f = Math.min(1.05, f + 0.05);
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isPlanks) {
        // Four horizontal boards with dark joints, grain streaks and tiny knots.
        const board = y >> 2;
        const n = pixelHash(k + ":" + board, x, y);
        let f = 0.88 + n * 0.15;
        if (y % 4 === 0) f *= 0.68;
        if (y % 4 === 1) f += 0.06;
        if ((x + board * 5) % 9 === 0 || (x * 3 + board * 7) % 17 === 0) f *= 0.84;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isLog) {
        // Vertical wood grain; stripped logs are lighter and smoother.
        const stripped = k.includes("stripped");
        let f = (stripped ? 0.94 : 0.80) + pixelHash(k, x, y) * 0.16;
        if (x % 4 === 0 || (x * 5 + y) % 21 === 0) f *= 0.80;
        if ((x + y * 3) % 13 === 1) f += 0.08;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isLeaf) {
        const n = pixelHash(k, x >> 1, y >> 1);
        const f = n > 0.68 ? 1.14 : n < 0.28 ? 0.72 : 0.94 + n * 0.12;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isLight) {
        // Bright core/facets with darker lattice edges: reads as a light source.
        const edge = x === 0 || y === 0 || x === 15 || y === 15;
        const core = Math.abs(x - 7.5) + Math.abs(y - 7.5);
        let f = edge ? 0.62 : 0.90 + pixelHash(k, x, y) * 0.17;
        if (k.includes("sea_lantern")) f *= ((x >> 1) + (y >> 1)) % 2 === 0 ? 0.88 : 1.12;
        else if (core < 4) f += 0.24;
        else if ((x % 4 === 0 || y % 4 === 0) && pixelHash(k, x, y) > 0.55) f *= 0.82;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isMetal) {
        // Brushed bands and rivets distinguish anvils, chains, bars and bells.
        let f = 0.86 + pixelHash(k, x, y) * 0.15;
        if ((x + y * 2) % 7 === 0) f = Math.min(1.16, f + 0.15);
        if ((x === 2 || x === 13) && (y === 2 || y === 13)) f *= 0.62;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isFabric) {
        // Woven crosshatch.
        const weave = (x % 4 === 0) !== (y % 4 === 0);
        const f = (weave ? 0.88 : 1.03) + pixelHash(k, x, y) * 0.07;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else if (isBrick) {
        const row = y >> 2, offset = row % 2 === 0 ? 0 : 4;
        const mortar = y % 4 === 0 || (x + offset) % 8 === 0;
        const f = mortar ? 0.66 : 0.88 + pixelHash(k, x, y) * 0.18;
        cr = clampByte(r * f); cg = clampByte(g * f); cb = clampByte(b * f);
      } else {
        const n = pixelHash(key, x, y);
        // Stone/other materials: mottled grainy surface with a few mineral flecks.
        let shade = 0.82 + n * 0.27;
        const border = x === 0 || y === 0 || x === tile - 1 || y === tile - 1;
        if (border) shade *= 0.76;
        else if ((x + y * 3) % 11 === 0) shade += 0.09;
        cr = clampByte(r * shade); cg = clampByte(g * shade); cb = clampByte(b * shade);
      }
      const i = (y * tile + x) * 4;
      rgba.set(surfacePixel(k,x,y)??tilePixel(k,x,y)??refine(k,x,y,cr,cg,cb,ca),i);
    }
  }
  return { width: tile, height: tile, rgba };
}

function insideRoot(root, file) {
  const resolved = path.resolve(file);
  const rel = path.relative(root, resolved);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function readTexturePng(candidate, textureRoot) {
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(candidate)) return null;
  const roots = [
    path.join(textureRoot, "textures", "blocks"),
    path.join(textureRoot, "assets", "minecraft", "textures", "block")
  ];
  for (const root of roots) {
    const file = path.resolve(root, candidate + ".png");
    if (!insideRoot(textureRoot, file)) continue;
    if (!fs.existsSync(file)) continue;
    let real;
    try { real = fs.realpathSync(file); } catch { continue; }
    if (!insideRoot(textureRoot, real)) continue;
    const stat = fs.statSync(real);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) continue;
    let img;
    try { img = decodePng(fs.readFileSync(real)); } catch { continue; }
    let side = Math.min(img.width, img.height);
    // Animated textures are vertical strips. Use the first frame.
    if (img.width === 16 && img.height > 16 && img.height % 16 === 0) side = 16;
    else if (img.width === 32 && img.height > 32 && img.height % 32 === 0) side = 32;
    const out = Buffer.alloc(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const sx = Math.floor(x * side / 16);
      const sy = Math.floor(y * side / 16);
      const si = (sy * img.width + sx) * 4;
      const di = (y * 16 + x) * 4;
      out[di] = img.rgba[si]; out[di + 1] = img.rgba[si + 1]; out[di + 2] = img.rgba[si + 2]; out[di + 3] = img.rgba[si + 3];
    }
    return { width: 16, height: 16, rgba: out, sourceFile: file };
  }
  return null;
}

function nextPow2(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Build the full-alpha base atlas, plus layout information. Texture source is an
 * extracted resource pack directory. Only fixed, sanitized names under the two
 * conventional block texture directories are read.
 */
export function makeBaseAtlas(structure, textureRoot, options = {}) {
  const maxDim = Math.max(1024,options.maxAtlasDimension || 512);
  const tiles = [...(structure.tiles||[]),...cartTiles(structure),...waterTiles(structure)];
  const slot = 16;
  if (tiles.length === 0) fail("ATLAS_EMPTY", "Structure has no renderable tiles");
  const cols = nextPow2(Math.ceil(Math.sqrt(tiles.length)));
  const rows = nextPow2(Math.ceil(tiles.length / cols));
  const width = cols * slot, height = rows * slot;
  if (width > maxDim || height > maxDim) fail("ATLAS_TOO_LARGE", `Atlas ${width}x${height} exceeds maximum ${maxDim}; reduce distinct block textures`);
  const rgba = Buffer.alloc(width * height * 4);
  const positions = [];
  const fallbacks = [];
  const usedSources = [],extras=new Map();
  for (let i = 0; i < tiles.length; i++) {
    const input=tiles[i], key=input.key;
    const tile=['portal','nether_portal','end_portal','end_gateway'].includes(key)?{...input,placeholder:false,candidates:key.includes('end_')?[key]:['portal','nether_portal','portal_0']}:input;
    const x = (i % cols) * slot, y = Math.floor(i / cols) * slot;
    let frame = null, source="程序纹理", layers={};
    if (textureRoot && !tile.placeholder) {
      const selected=lookup(tile,textureRoot,readTexturePng);frame=selected.frame;
      if(frame)source=selected.external?'外部材质':'内置PNG';
      for(const [face,image] of Object.entries(selected.faces)){extras.set(image.sourceFile,image);layers[face]=image.sourceFile}
      if (frame) usedSources.push({ key: tile.key, file: frame.sourceFile });
      else fallbacks.push({ key: tile.key, reason: "No matching PNG in supplied texture source; procedural swatch used" });
    }
    if (!frame&&(surfacePixel(tile.key,0,0)||tilePixel(tile.key,0,0))){frame=proceduralTile(tile.key,tile.color);source="专用纹理"}
    if (!frame) frame = fallback(tile);
    if(tile.key==='lm_water_layer'&&source!=='专用纹理'){
      frame={...frame,rgba:Buffer.from(frame.rgba)};
      for(let k=0;k<frame.rgba.length;k+=4){
       const a=frame.rgba;if(Math.max(a[k],a[k+1],a[k+2])-Math.min(a[k],a[k+1],a[k+2])<20){
        const v=.55+a[k]/480;a[k]=Math.round(37*v);a[k+1]=Math.round(127*v);a[k+2]=Math.round(218*v)
       }
       a[k+3]=Math.min(152,a[k+3]);
      }
    }
    for (let py = 0; py < slot; py++) for (let px = 0; px < slot; px++) {
      const si = (py * 16 + px) * 4, di = ((y + py) * width + x + px) * 4;
      frame.rgba.copy(rgba, di, si, si + 4);
    }
    positions.push({ key: tile.key, x, y, color: tile.color,source,layers });
  }
  if(extras.size){
    const h=height+16*Math.ceil(extras.size/cols);
    if(h>4096)throw Error('外部材质图集过大');
    const pixels=Buffer.alloc(width*h*4);rgba.copy(pixels);let n=0;
    for(const [file,im] of extras){const x=n*16%width,y=height+16*Math.floor(n++/cols);for(let j=0;j<16;j++)im.rgba.copy(pixels,((y+j)*width+x)*4,j*64,(j+1)*64);extras.set(file,[x,y])}
    for(const p of positions)for(const k in p.layers)p.layers[k]=extras.get(p.layers[k]);
    return {width,height:h,png:encodePng(width,h,pixels),positions,usedSources,fallbacks}
  }
  const png = encodePng(width, height, rgba);
  return { width, height, png, positions, usedSources, fallbacks };
}

/** Build all finite style textures (8 colors x 4 opacity presets) from one base atlas. */
export function makeStyleTextures(baseAtlas,preserve=false) {
  const base = decodePng(baseAtlas.png);
  const native=[];
  if(preserve)for(const tile of baseAtlas.tiles||[]){
   if(!['portal','nether_portal','end_portal','end_gateway','lm_water_layer'].includes(tile.key)&&!tile.key.startsWith('lm_cart_'))continue;
   for(let y=0;y<16;y++)for(let x=0;x<16;x++)native.push(((tile.y+y)*base.width+tile.x+x)*4);
  }
  const out = [];
  for (const color of STYLE_COLORS) {
    for (const opacity of STYLE_OPACITIES) {
      const rgba = Buffer.alloc(base.rgba.length);
      for (let i = 0; i < base.rgba.length; i += 4) {
        rgba[i] = Math.min(255, Math.round(base.rgba[i] * color.tint[0]));
        rgba[i + 1] = Math.min(255, Math.round(base.rgba[i + 1] * color.tint[1]));
        rgba[i + 2] = Math.min(255, Math.round(base.rgba[i + 2] * color.tint[2]));
        rgba[i + 3] = Math.round(base.rgba[i + 3] * opacity.value);
      }
      for(const off of native)for(let k=0;k<3;k++)rgba[off+k]=Math.round(.73*base.rgba[off+k]+.27*rgba[off+k]);
      out.push({ color: color.name, opacity: opacity.key, rgba, png: encodePng(base.width, base.height, rgba) });
    }
  }
  return out;
}

export function styleIndex(colorName, opacityKey) {
  const c = STYLE_COLORS.findIndex((x) => x.name === colorName);
  const o = STYLE_OPACITIES.findIndex((x) => x.key === String(opacityKey));
  if (c < 0 || o < 0) fail("BAD_STYLE", `Unknown style ${colorName}/${opacityKey}`);
  return c * STYLE_OPACITIES.length + o;
}
