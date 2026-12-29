import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { convertToPack, deleteFromPack, readCatalog, rebuildPack, listCatalog } from "../src/catalog.mjs";
import { PACK_IDS } from "../src/config.mjs";
import { encodePng, decodePng } from "../src/png.mjs";
import { proceduralTile } from "../src/atlas.mjs";
import { colorForBlock } from "../src/mapping.mjs";

const root = path.resolve(".");

function tmp(prefix = "lm-pack-") { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

test("natural procedural swatches separate wood/quartz/glass/light materials", () => {
  assert.notEqual(colorForBlock("warped_planks"), colorForBlock("quartz_block"));
  assert.notEqual(colorForBlock("warped_planks"), colorForBlock("spruce_planks"));
  assert.notEqual(colorForBlock("white_stained_glass"), colorForBlock("brown_stained_glass"));
  const quartz = proceduralTile("quartz", colorForBlock("quartz_block"));
  const planks = proceduralTile("warped_planks", colorForBlock("warped_planks"));
  const glass = proceduralTile("white_stained_glass", colorForBlock("white_stained_glass"));
  const light = proceduralTile("sea_lantern", colorForBlock("sea_lantern"));
  assert.notDeepEqual(quartz.rgba, planks.rgba);
  assert.notDeepEqual(planks.rgba, glass.rgba);
  assert.notDeepEqual(glass.rgba, light.rgba);
});

test("convert generates official-layout packs, reports and deterministic geometry metadata", () => {
  const dir = tmp();
  try {
    const b = convertToPack(dir, path.resolve("examples/structures/bedrock_house_10x10x10.mcstructure"), "house_b", { axes: "xyz" });
    const j = convertToPack(dir, path.resolve("examples/structures/java_house_10x10x10.nbt"), "house_j", { axes: "auto" });
    assert.equal(b.summary.structures[0].blocks, 485);
    assert.equal(j.summary.structures.length, 2);
    assert.ok(j.summary.totals.cubes > 0);
    assert.ok(fs.existsSync(path.join(dir, "reports/house_b.json")));
    assert.match(fs.readFileSync(path.join(dir, "reports/house_b.md"), "utf8"), /Conversion report: house_b/);
    assert.match(fs.readFileSync(path.join(dir, "reports/house_j.md"), "utf8"), /example:unmapped_lamp/);
    const cat = readCatalog(dir);
    assert.equal(cat.revision, 2);
    assert.equal(cat.structures.house_b.parserMeta.compression, 1);
    assert.equal(cat.structures.house_j.stats.mappingByBlocks.placeholder, 1);
    assert.equal(listCatalog(cat).length, 2);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "behavior_pack/manifest.json"), "utf8"));
    const rpManifest = JSON.parse(fs.readFileSync(path.join(dir, "resource_pack/manifest.json"), "utf8"));
    assert.deepEqual(manifest.header.version, [1, 0, 2]);
    assert.deepEqual(rpManifest.header.version, [1, 0, 2]);
    assert.equal(manifest.header.uuid, PACK_IDS.behavior);
    assert.equal(rpManifest.header.uuid, PACK_IDS.resource);
    assert.equal(manifest.modules.find((m) => m.type === "script").entry, "scripts/main.js");
    assert.ok(manifest.dependencies.some((d) => d.module_name === "@minecraft/server" && d.version === "2.12.0"));
    assert.ok(manifest.dependencies.some((d) => d.module_name === "@minecraft/server-ui" && d.version === "2.4.0"));
    assert.ok(manifest.dependencies.some((d) => d.uuid === PACK_IDS.resource && JSON.stringify(d.version) === "[1,0,2]"));
    const main = fs.readFileSync(path.join(dir, "behavior_pack/scripts/main.js"), "utf8");
    assert.match(main, /CommandPermissionLevel/);
    assert.doesNotMatch(main, /import\s*\{[^}]*CustomCommandPermissionLevel/);
    assert.match(main, /installProjectionUi/);
    const ui = fs.readFileSync(path.join(dir, "behavior_pack/scripts/ui.js"), "utf8");
    assert.match(ui, /minecraft:stick/);
    assert.match(ui, /CustomForm/);
    assert.match(ui, /ObservableBoolean/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("generated client entity uses custom geometry with entity_alphablend, never an armor stand", () => {
  const dir = tmp();
  try {
    convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike", { axes: "xyz" });
    const client = JSON.parse(fs.readFileSync(path.join(dir, "resource_pack/entity/lm_ghost.entity.json"), "utf8"))["minecraft:client_entity"].description;
    assert.equal(client.identifier, "lm:ghost");
    assert.equal(client.materials.ghost, "entity_alphablend");
    assert.equal(client.geometry.g0, "geometry.lm.g0");
    assert.equal(client.render_controllers[0], "controller.render.lm_ghost");
    assert.ok(Object.keys(client.geometry).length >= 20);
    assert.equal(Object.keys(client.textures).length, 33, "32 style textures plus the invisible spawn placeholder");
    const controller = JSON.parse(fs.readFileSync(path.join(dir, "resource_pack/render_controllers/lm_ghost.render_controllers.json"), "utf8")).render_controllers["controller.render.lm_ghost"];
    assert.equal(controller.geometry, "Array.geos[q.property('lm:geo')]");
    assert.equal(controller.textures[0], "Array.textures[q.property('lm:tex')]");
    assert.deepEqual(controller.materials, [{ "*": "Material.ghost" }]);
    assert.ok(controller.arrays.geometries["Array.geos"].includes("geometry.g0"));
    assert.equal(fs.existsSync(path.join(dir, "resource_pack/models/entities")), false, "geometry must live under models/entity, not models/entities");
    const geometryDoc = JSON.parse(fs.readFileSync(path.join(dir, "resource_pack/models/entity/lm_spike.geometry.json"), "utf8"));
    for (const geo of geometryDoc["minecraft:geometry"]) {
      assert.equal(Number.isInteger(geo.description.texture_width), true, `${geo.description.identifier} must declare texture_width`);
      assert.equal(Number.isInteger(geo.description.texture_height), true, `${geo.description.identifier} must declare texture_height`);
      assert.ok(geo.description.texture_width > 0 && geo.description.texture_height > 0);
    }
    const ghostDef = JSON.parse(fs.readFileSync(path.join(dir, "behavior_pack/entities/lm_ghost.json"), "utf8"))["minecraft:entity"];
    assert.equal(ghostDef.description.identifier, "lm:ghost");
    assert.equal(ghostDef.components["minecraft:physics"].has_gravity, false);
    assert.equal(ghostDef.components["minecraft:physics"].has_collision, false);
    assert.equal(ghostDef.components["minecraft:pushable"].is_pushable, false);
    assert.equal(ghostDef.components["minecraft:persistent"] !== undefined, true);
    assert.equal(ghostDef.components["minecraft:damage_sensor"].triggers[0].deals_damage, false);
    assert.equal(ghostDef.components["minecraft:interact"], undefined);
    assert.equal(ghostDef.components["minecraft:movement"], undefined);
    assert.equal(ghostDef.description.properties["lm:geo"].client_sync, true);
    assert.equal(ghostDef.description.properties["lm:tex"].default, 32, "new actors must start invisible");
    const invisible = decodePng(fs.readFileSync(path.join(dir, "resource_pack/textures/lm/_invisible.png")));
    assert.ok(invisible.rgba.every((v, i) => i % 4 !== 3 || v === 0), "placeholder texture must be fully transparent");
    // No real structure / armor stand files are shipped by the generated packs.
    assert.equal(fs.existsSync(path.join(dir, "resource_pack/models/mobs.json")), false);
    assert.equal(JSON.stringify(ghostDef).includes("armor_stand"), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("atlas pipeline produces 8x4 RGBA variants with real alpha, optional source images and fallbacks", () => {
  const dir = tmp();
  const tex = tmp("lm-tex-");
  try {
    fs.mkdirSync(path.join(tex, "textures/blocks"), { recursive: true });
    const rgba = Buffer.alloc(16 * 16 * 4);
    for (let i = 0; i < 256; i++) { rgba[i * 4] = 10; rgba[i * 4 + 1] = 200; rgba[i * 4 + 2] = 30; rgba[i * 4 + 3] = 255; }
    fs.writeFileSync(path.join(tex, "textures/blocks/stone.png"), encodePng(16, 16, rgba));
    const r = convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "tex", { axes: "y", textureSource: tex });
    assert.equal(r.report.textures.usedSourceFiles.length, 1);
    assert.equal(r.report.textures.usedSourceFiles[0].key, "stone");
    assert.ok(r.report.textures.fallbacks.length > 0);
    const cat = readCatalog(dir);
    const s = cat.structures.tex;
    assert.equal(s.mergeFullCubes, false);
    assert.equal(r.report.geometry.fullCubeMerging, false);
    const base = decodePng(Buffer.from(s.baseAtlasPng, "base64"));
    const stonePalette = s.palette.find((p) => p.source.name === "minecraft:stone");
    const pos = s.atlasTiles[stonePalette.tileIndex];
    const idx = ((pos.y + 1) * base.width + pos.x + 1) * 4;
    assert.deepEqual([...base.rgba.subarray(idx, idx + 4)], [10, 200, 30, 255]);
    const alphaPng = decodePng(fs.readFileSync(path.join(dir, "resource_pack/textures/lm/tex/cyan_25.png")));
    let maxAlpha = 0, minOpaque = 255;
    for (let i = 0; i < alphaPng.rgba.length; i += 4) {
      const a = alphaPng.rgba[i + 3];
      if (a > 0) { maxAlpha = Math.max(maxAlpha, a); minOpaque = Math.min(minOpaque, a); }
    }
    assert.equal(maxAlpha, 64);
    assert.equal(minOpaque, 64);
    const gold80 = decodePng(fs.readFileSync(path.join(dir, "resource_pack/textures/lm/tex/gold_80.png")));
    assert.equal(gold80.rgba[3], 204);
    for (const style of [["cyan", "25"], ["gold", "80"], ["white", "60"], ["magenta", "40"]]) {
      assert.ok(fs.existsSync(path.join(dir, `resource_pack/textures/lm/tex/${style[0]}_${style[1]}.png`)));
    }
    // No arbitrary texture path: candidates come from the fixed mapping vocabulary.
    assert.ok(!r.report.textures.usedSourceFiles.some((u) => u.file.includes("..")));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(tex, { recursive: true, force: true }); }
});

test("names and deletion are safe, rebuild is deterministic, and CLI validate passes", () => {
  const dir = tmp();
  try {
    assert.throws(() => convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "../escape", {}), /BAD_NAME|must match/);
    assert.throws(() => convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "a/b", {}), /BAD_NAME|must match/);
    assert.throws(() => convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "UPPER", {}), /BAD_NAME|must match/);
    convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike", { axes: "xyz" });
    const before = fs.readFileSync(path.join(dir, "resource_pack/models/entity/lm_spike.geometry.json"));
    rebuildPack(dir);
    const after = fs.readFileSync(path.join(dir, "resource_pack/models/entity/lm_spike.geometry.json"));
    assert.ok(before.equals(after), "geometry is deterministic across rebuilds");
    const out = execFileSync(process.execPath, [path.join(root, "bin/proj.mjs"), "validate", "--pack-dir", dir], { encoding: "utf8" });
    assert.match(out, /OK: 1 structure/);
    const listOut = execFileSync(process.execPath, [path.join(root, "bin/proj.mjs"), "list", "--pack-dir", dir], { encoding: "utf8" });
    assert.match(listOut, /spike\s+mcstructure\s+3x4x3\s+16\s+xyz/);
    deleteFromPack(dir, "spike");
    assert.equal(readCatalog(dir).structures.spike, undefined);
    assert.equal(fs.existsSync(path.join(dir, "behavior_pack")), false);
    assert.equal(fs.existsSync(path.join(dir, "resource_pack")), false);
    assert.throws(() => deleteFromPack(dir, "missing"), /does not exist/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("auto axis policy bakes all axes for small previews and only Y for large structures", () => {
  const dir = tmp();
  try {
    const r = convertToPack(dir, path.resolve("examples/structures/bedrock_house_10x10x10.mcstructure"), "house", { axes: "auto" });
    assert.deepEqual(readCatalog(dir).structures.house.geometryAxes, ["x", "y", "z"]);
    const r2 = convertToPack(dir, path.resolve("examples/structures/java_house_10x10x10.nbt"), "housej", { axes: "auto" });
    assert.deepEqual(readCatalog(dir).structures.housej.geometryAxes, ["x", "y", "z"]);
    // Explicit override is recorded; auto only reduces axes above its threshold.
    const cat = readCatalog(dir);
    cat.axesAutoThreshold = 10;
    fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify(cat, null, 2));
    convertToPack(dir, path.resolve("examples/structures/spike_3x4x3.mcstructure"), "spike_large_policy", { axes: "auto" });
    assert.deepEqual(readCatalog(dir).structures.spike_large_policy.geometryAxes, ["y"]);
    assert.match(readCatalog(dir).structures.spike_large_policy.resourceWarnings[0], /Only axis y/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
