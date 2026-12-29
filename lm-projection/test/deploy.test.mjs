import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { convertToPack } from "../src/catalog.mjs";
import { deployPack } from "../src/deploy.mjs";
import { PACK_IDS } from "../src/config.mjs";

test("deploy merges world pack lists, backs up files and sets required resource pack without touching other entries", () => {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-deploy-pack-"));
  const serverDir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-deploy-server-"));
  try {
    convertToPack(packDir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike", { axes: "y" });
    fs.writeFileSync(path.join(serverDir, "server.properties"), "level-name=TestWorld\nserver-port=19132\ntexturepack-required=false\n");
    const world = path.join(serverDir, "worlds/TestWorld");
    fs.mkdirSync(world, { recursive: true });
    const other = { pack_id: "11111111-1111-1111-1111-111111111111", version: [1, 2, 3] };
    const oldBp = [{ ...other }, { pack_id: PACK_IDS.behavior, version: [0, 9, 9] }];
    fs.writeFileSync(path.join(world, "world_behavior_packs.json"), JSON.stringify(oldBp));
    fs.writeFileSync(path.join(world, "world_resource_packs.json"), JSON.stringify([other]));
    const dry = deployPack(packDir, serverDir, { world: "TestWorld", dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(fs.existsSync(path.join(serverDir, "behavior_packs/lm_projection_bp")), false, "dry run changes nothing");
    const r = deployPack(packDir, serverDir, { world: "TestWorld", requireResourcePack: true });
    assert.equal(r.dryRun, false);
    assert.equal(r.worldName, "TestWorld");
    assert.equal(fs.existsSync(path.join(serverDir, "behavior_packs/lm_projection_bp/scripts/main.js")), true);
    assert.equal(fs.existsSync(path.join(serverDir, "resource_packs/lm_projection_rp/entity/lm_ghost.entity.json")), true);
    assert.equal(fs.existsSync(path.join(serverDir, "behavior_packs/lm_projection_bp/catalog.json")), false, "CLI catalog is not deployed inside BP");
    const bp = JSON.parse(fs.readFileSync(path.join(world, "world_behavior_packs.json"), "utf8"));
    assert.equal(bp.length, 2);
    assert.deepEqual(bp.find((x) => x.pack_id === other.pack_id), other);
    assert.deepEqual(bp.find((x) => x.pack_id === PACK_IDS.behavior).version, [1, 0, 1]);
    const rp = JSON.parse(fs.readFileSync(path.join(world, "world_resource_packs.json"), "utf8"));
    assert.equal(rp.length, 2);
    assert.deepEqual(rp.find((x) => x.pack_id === PACK_IDS.resource).version, [1, 0, 1]);
    assert.match(fs.readFileSync(path.join(serverDir, "server.properties"), "utf8"), /texturepack-required=true/);
    assert.equal(fs.existsSync(path.join(world, "world_behavior_packs.json.lm-backup")), true);
    assert.equal(fs.existsSync(path.join(serverDir, "server.properties.lm-backup")), true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(packDir, "deployment.json"), "utf8")).worldName, "TestWorld");
    // Re-deploy replaces only this pack's entry, never duplicates it.
    deployPack(packDir, serverDir, { world: "TestWorld" });
    assert.equal(JSON.parse(fs.readFileSync(path.join(world, "world_resource_packs.json"), "utf8")).filter((x) => x.pack_id === PACK_IDS.resource).length, 1);
  } finally {
    fs.rmSync(packDir, { recursive: true, force: true });
    fs.rmSync(serverDir, { recursive: true, force: true });
  }
});

test("deploy rejects a non-BDS directory and path-like world names, and refuses malformed existing pack lists", () => {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-deploy-pack-"));
  const serverDir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-deploy-server-"));
  try {
    convertToPack(packDir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike", { axes: "y" });
    assert.throws(() => deployPack(packDir, path.join(serverDir, "missing"), {}), /server.properties was not found/);
    fs.writeFileSync(path.join(serverDir, "server.properties"), "level-name=Valid\n");
    assert.throws(() => deployPack(packDir, serverDir, { world: "../Escape" }), /path or filesystem metacharacters/);
    const w = path.join(serverDir, "worlds/Valid");
    fs.mkdirSync(w, { recursive: true });
    fs.writeFileSync(path.join(w, "world_behavior_packs.json"), "{not an array");
    assert.throws(() => deployPack(packDir, serverDir, { world: "Valid" }), /Cannot parse existing|not a JSON array|not an array/);
    assert.equal(fs.readFileSync(path.join(w, "world_behavior_packs.json"), "utf8"), "{not an array");
  } finally {
    fs.rmSync(packDir, { recursive: true, force: true });
    fs.rmSync(serverDir, { recursive: true, force: true });
  }
});
