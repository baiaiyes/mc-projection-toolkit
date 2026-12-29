import test from "node:test";
import assert from "node:assert/strict";
import { canManageProjection, followMoveTarget } from "../src/runtime/pure.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCatalog } from "../src/catalog.mjs";
import { DEFAULT_IMPORT_LIMITS, LEGACY_IMPORT_LIMITS_V1 } from "../src/limits.mjs";
import { defaultConfig } from "../src/config.mjs";

test("projection ownership: owner or admin only", () => {
  assert.equal(canManageProjection("alice", true, "alice", false), true);
  assert.equal(canManageProjection("bob", true, "alice", false), false);
  assert.equal(canManageProjection("admin", true, "alice", true), true);
  assert.equal(canManageProjection("console", false, "alice", true), true);
  assert.equal(canManageProjection(undefined, false, "alice", false), false);
});

test("follow move: X/Z follow player, Y follows pitch only and clamps", () => {
  const before = { x: 100, y: 70, z: 200 };
  const start = { x: 0, y: 100, z: 0 };
  const up = followMoveTarget(start, { x: 3.2, y: 115.7, z: -2.1 }, 0, -15, before);
  assert.deepEqual({ dx: up.dx, dz: up.dz, dy: up.dy }, { dx: 3, dz: -2, dy: 3 });
  assert.deepEqual(up.target, { x: 103, y: 73, z: 198 });
  const down = followMoveTarget(start, { x: 0, y: 0, z: 0 }, 0, 10, before);
  assert.deepEqual({ dx: down.dx, dy: down.dy, dz: down.dz }, { dx: 0, dy: -2, dz: 0 });
  // Player height changes are ignored; only pitch changes projection elevation.
  const samePitch = followMoveTarget(start, { x: 0, y: -500, z: 0 }, 25, 25, before);
  assert.equal(samePitch.target.y, 70);
  const high = followMoveTarget(start, start, 0, -90, { x: 0, y: 4000, z: 0 });
  assert.equal(high.target.y, 4000);
  assert.equal(high.dy, 0);
  const low = followMoveTarget(start, start, 0, 90, { x: 0, y: -4000, z: 0 });
  assert.equal(low.target.y, -4000);
});

test("existing catalogs with untouched legacy limits upgrade; custom limits remain", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-catalog-limits-"));
  try {
    const write = (limits) => fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ schema: 1, revision: 1, limits, structures: {} }));
    write({ ...LEGACY_IMPORT_LIMITS_V1 });
    let c = readCatalog(dir);
    assert.equal(c.limits.maxDimension, DEFAULT_IMPORT_LIMITS.maxDimension);
    assert.equal(c.limits.maxBlocks, 32768);
    assert.equal(c.limits.maxActorsPerProjection, undefined, "actor runtime keys stay in config, not import limits");
    write({ ...LEGACY_IMPORT_LIMITS_V1, maxBlocks: 100 });
    c = readCatalog(dir);
    assert.equal(c.limits.maxBlocks, 100);
    assert.equal(c.limits.maxDimension, DEFAULT_IMPORT_LIMITS.maxDimension);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("old catalog runtime budgets migrate only when the whole legacy budget set is untouched", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-catalog-budget-"));
  try {
    const legacy = defaultConfig();
    legacy.runtime.maxActorsPerProjection = 256;
    legacy.runtime.maxActorsTotal = 320;
    legacy.defaults.maxBlocks = 16384;
    const write = (config) => fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ schema: 1, revision: 1, limits: { ...DEFAULT_IMPORT_LIMITS }, config, structures: {} }));
    write(legacy);
    let c = readCatalog(dir);
    assert.equal(c.config.runtime.maxActorsPerProjection, 1024);
    assert.equal(c.config.runtime.maxActorsTotal, 4096);
    assert.equal(c.config.defaults.maxBlocks, 32768);
    legacy.runtime.maxActorsPerProjection = 512;
    write(legacy);
    c = readCatalog(dir);
    assert.equal(c.config.runtime.maxActorsPerProjection, 512);
    assert.equal(c.config.runtime.maxActorsTotal, 320);
    assert.equal(c.config.defaults.maxBlocks, 16384);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
