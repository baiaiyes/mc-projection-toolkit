import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeEnvelope, decodeEnvelope, loadState, saveState, STORE_LIMITS
} from "../src/runtime/store.js";
import { transformCellOffset, placementGeometry, isNearPlayers, distanceSquared } from "../src/runtime/pure.js";
import { defaultConfig, normalizeConfig, validateConfig } from "../src/config.mjs";

class MapWorld {
  constructor() { this.map = new Map(); this.refuse = new Set(); }
  getDynamicProperty(k) { return this.map.get(k); }
  setDynamicProperty(k, v) { if (this.refuse.has(k)) return false; this.map.set(k, v); return true; }
}

const sampleState = (n = 1) => ({
  schema: 1, nextId: n + 1, createdAt: 1,
  projections: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i + 1}`, { id: `p${i + 1}`, owner: "o", structure: "s", x: i, y: 64, z: 0 }]))
});

test("double-slot persistence commits atomically and restores the latest state", () => {
  const world = new MapWorld();
  saveState(world, sampleState(1));
  assert.equal(world.getDynamicProperty("lmproj_store_cur"), "a");
  saveState(world, sampleState(2));
  assert.equal(world.getDynamicProperty("lmproj_store_cur"), "b");
  assert.equal(loadState(world, { fallback: true }).nextId, 3);
  saveState(world, sampleState(3));
  assert.equal(world.getDynamicProperty("lmproj_store_cur"), "a");
  assert.equal(loadState(world, { fallback: true }).nextId, 4);
});

test("corrupt primary falls back to the previous committed slot, then to a clean default", () => {
  const world = new MapWorld();
  saveState(world, sampleState(1));
  saveState(world, sampleState(2)); // active b, previous a
  world.map.set("lmproj_store_b", "not json");
  assert.equal(loadState(world, { fallback: true }).nextId, 2, "previous generation is used");
  world.map.set("lmproj_store_a", "{}");
  assert.deepEqual(loadState(world, { fallback: true }), { fallback: true });
});

test("checksums reject modified envelopes and oversized state", () => {
  const env = encodeEnvelope(sampleState(1));
  assert.equal(decodeEnvelope(env).nextId, 2);
  assert.equal(decodeEnvelope(env.replace("owner", "owneX")), null);
  assert.equal(decodeEnvelope(null), null);
  assert.throws(() => encodeEnvelope({ schema: 1, projections: { x: "a".repeat(STORE_LIMITS.maxJsonChars + 10) } }), /STATE_TOO_LARGE/);
});

test("failed write or pointer write cannot advance the committed pointer", () => {
  const world = new MapWorld();
  saveState(world, sampleState(1)); // cur a
  world.refuse.add("lmproj_store_b");
  assert.throws(() => saveState(world, sampleState(2)), /returned false/);
  assert.equal(world.getDynamicProperty("lmproj_store_cur"), "a");
  assert.equal(loadState(world, { fallback: true }).nextId, 2);
  world.refuse.clear();
  world.refuse.add("lmproj_store_cur");
  assert.throws(() => saveState(world, sampleState(2)), /commit persistence pointer/);
  assert.equal(loadState(world, { fallback: true }).nextId, 2, "active pointer still reads old state");
  world.refuse.clear();
  // Once pointer writes work, the next save overwrites the inactive slot and commits.
  saveState(world, sampleState(3));
  assert.equal(loadState(world, { fallback: true }).nextId, 4);
});

test("distance culling uses centre fallback or whole projected box and only same dimension", () => {
  const placement = { center: [5, 68, 5] };
  const p = { distance: 48 };
  const good = { dimension: "minecraft:overworld", location: { x: 6, y: 64, z: 5 } };
  const far = { dimension: "minecraft:overworld", location: { x: 1000, y: 64, z: 0 } };
  const other = { dimension: "minecraft:nether", location: { x: 5, y: 68, z: 5 } };
  assert.equal(isNearPlayers(placement, p, [good], "minecraft:overworld", 56), true);
  assert.equal(isNearPlayers(placement, p, [far], "minecraft:overworld", 56), false);
  assert.equal(isNearPlayers(placement, p, [other], "minecraft:overworld", 56), false);
  assert.equal(isNearPlayers(placement, p, [good], "minecraft:overworld", 4), false);
  const large = {
    center: [61.5, -2.5, 51.5], size: [111, 115, 111],
    min: [6, -60, -4], max: [116, 54, 106]
  };
  const atCorner = { dimension: "minecraft:overworld", location: { x: 6, y: -60, z: -4 } };
  const outside = { dimension: "minecraft:overworld", location: { x: 200, y: -60, z: -4 } };
  assert.equal(isNearPlayers(large, { distance: 48 }, [atCorner], "minecraft:overworld", 56), true);
  assert.equal(isNearPlayers(large, { distance: 48 }, [outside], "minecraft:overworld", 56), false);
  assert.equal(distanceSquared({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 12 }), 169);
});

test("configuration defaults and bounds are validated", () => {
  const c = defaultConfig();
  assert.deepEqual(validateConfig(normalizeConfig(c)), c);
  assert.equal(c.runtime.maxActorsPerProjection, 1024);
  assert.equal(c.runtime.maxActorsTotal, 4096);
  assert.equal(c.runtime.maxActivationRadius, 128);
  assert.equal(c.defaults.maxBlocks, 32768);
  assert.equal(c.defaults.color, "white");
  assert.doesNotThrow(() => validateConfig({ ...c, defaults: { ...c.defaults, maxBlocks: 32768 } }));
  assert.throws(() => validateConfig({ ...c, defaults: { ...c.defaults, maxBlocks: 32769 } }), /maxBlocks/);
  assert.throws(() => validateConfig({ ...c, runtime: { ...c.runtime, tickInterval: 0 } }), /tickInterval/);
  assert.throws(() => validateConfig({ ...c, defaults: { ...c.defaults, future: "loud" } }), /future must be ghost or hidden/);
  const merged = normalizeConfig({ runtime: { tickInterval: 4, alwaysActive: true } });
  assert.equal(merged.runtime.tickInterval, 4);
  assert.equal(merged.runtime.alwaysActive, true);
  assert.equal(merged.runtime.maxProjections, c.runtime.maxProjections);
  // Pure transforms never mutate Y.
  assert.equal(transformCellOffset(1, 7, -2, "z", 270)[1], 7);
});
