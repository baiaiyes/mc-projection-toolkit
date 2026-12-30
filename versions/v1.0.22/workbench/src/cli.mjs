import fs from "node:fs";
import path from "node:path";
import { convertToPack, deleteFromPack, listCatalog, readCatalog, rebuildPack } from "./catalog.mjs";
import { deployPack } from "./deploy.mjs";
import { reportMarkdown } from "./report.mjs";
import { buildPacks } from "./pack.mjs";
import { ensureBundledPack } from "./brpak.mjs";
import { writeLargePrototype } from "./large.mjs";
import { buildLargeOverviewPack } from "./large-pack.mjs";
import { fail, ProjError } from "./errors.mjs";

const HELP = `LM Projection CLI

Usage:
  proj convert <input> --name <name> --out <pack_dir> [options]
      --format auto|java|mcstructure|litematic   force source format (default: extension)
      --axes auto|y|xy|xyz|...         baked layer axes (default auto: all for <= threshold)
      --texture-source <directory>     extracted Bedrock/Java resource pack (optional)
      --geometry-profile auto|full|minimal   auto uses minimal single-orientation bake above 16384 blocks
  proj list --pack-dir <pack_dir>
  proj info <name> --pack-dir <pack_dir> [--json]
  proj delete <name> --pack-dir <pack_dir>
  proj build --pack-dir <pack_dir>
  proj brpak --pack-dir <pack_dir> --bds <bds_dir> [--force]
      Run official BDS PackOptimizer and cache .brpak outputs under <pack_dir>/bundle.
  proj large-compile <input.litematic> --out <dir> [--section 32]
      Offline large-structure LOD prototype: dominant-material occupancy + section greedy boxes.
  proj large-package --lod <overview_32.json> --out <pack_dir> [--revision 47]
      Build runtime-compatible section-actor BP/RP from an offline large LOD.
  proj validate --pack-dir <pack_dir>
  proj deploy --pack-dir <pack_dir> --server <bds_dir> [--world <level-name>]
              [--require-resource-pack] [--brpak] [--force] [--dry-run]

The output directory is an envelope containing catalog.json, reports/,
behavior_pack/ and resource_pack/. Deploy copies only the two pack folders.
Stop the BDS before deploying an updated resource pack.
`;

function parse(argv) {
  const args = { _: [] };
  const boolean = new Set(["json", "require-resource-pack", "dry-run", "help", "version", "brpak", "force"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { args._.push(a); continue; }
    let key = a.slice(2), value;
    const eq = key.indexOf("=");
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    if (boolean.has(key)) { args[key] = value === undefined ? true : value !== "false"; }
    else {
      if (value === undefined) {
        value = argv[++i];
        if (value === undefined) fail("USAGE", `Option --${key} requires a value`);
      }
      args[key] = value;
    }
  }
  return args;
}

function requireArg(args, key) {
  if (!args[key]) fail("USAGE", `Missing required option --${key}`);
  return args[key];
}

function printList(catalog) {
  const rows = listCatalog(catalog);
  if (!rows.length) { console.log("No structures in catalog."); return; }
  console.log("NAME\tFORMAT\tDIMENSIONS\tBLOCKS\tAXES\tPLACEHOLDER");
  for (const r of rows) console.log(`${r.name}\t${r.format}\t${r.dimensions.join("x")}\t${r.blocks}\t${r.axes.join("")}\t${r.mappings.placeholder || 0}`);
}

function validatePack(packDir) {
  const catalog = readCatalog(packDir);
  if (!catalog) fail("NO_CATALOG", "catalog.json not found");
  const names = Object.keys(catalog.structures);
  if (!names.length) { console.log("Catalog is empty (no generated packs expected)."); return { ok: true, structures: 0 }; }
  const summaryPath = path.join(packDir, "build-summary.json");
  if (!fs.existsSync(summaryPath)) fail("VALIDATION", "build-summary.json missing; run proj build");
  const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  if (summary.revision !== catalog.revision) fail("VALIDATION", "build-summary revision differs from catalog; run proj build");
  const bp = path.join(packDir, "behavior_pack"), rp = path.join(packDir, "resource_pack");
  for (const file of ["manifest.json", "scripts/main.js", "scripts/generated_catalog.js", "scripts/config.js", "entities/lm_ghost.json"]) {
    if (!fs.existsSync(path.join(bp, file))) fail("VALIDATION", `Missing behavior pack file ${file}`);
  }
  for (const file of ["manifest.json", "entity/lm_ghost.entity.json", "render_controllers/lm_ghost.render_controllers.json"]) {
    if (!fs.existsSync(path.join(rp, file))) fail("VALIDATION", `Missing resource pack file ${file}`);
  }
  const bpManifest = JSON.parse(fs.readFileSync(path.join(bp, "manifest.json"), "utf8"));
  const rpManifest = JSON.parse(fs.readFileSync(path.join(rp, "manifest.json"), "utf8"));
  if (JSON.stringify(bpManifest.header.version) !== JSON.stringify(summary.version)) fail("VALIDATION", "Behavior manifest version mismatch");
  if (JSON.stringify(rpManifest.header.version) !== JSON.stringify(summary.version)) fail("VALIDATION", "Resource manifest version mismatch");
  const client = JSON.parse(fs.readFileSync(path.join(rp, "entity/lm_ghost.entity.json"), "utf8"))["minecraft:client_entity"].description;
  if (client.materials.ghost !== "entity_alphablend") fail("VALIDATION", "Ghost material is not entity_alphablend");
  if (!client.geometry || !client.textures) fail("VALIDATION", "Client entity has no geometry/texture maps");
  for (const [key, rel] of Object.entries(client.textures)) {
    if (!fs.existsSync(path.join(rp, rel + ".png"))) fail("VALIDATION", `Missing texture for ${key}: ${rel}.png`);
  }
  for (const [key, ident] of Object.entries(client.geometry)) {
    if (!/^geometry\.lm\.g\d+$/.test(ident)) fail("VALIDATION", `Invalid geometry identifier for ${key}`);
  }
  const generatedText = fs.readFileSync(path.join(bp, "scripts/generated_catalog.js"), "utf8");
  const match = /^export const CATALOG = (.*);\n?$/s.exec(generatedText);
  if (!match) fail("VALIDATION", "generated_catalog.js has an unexpected format");
  const generated = JSON.parse(match[1]);
  for (const name of names) {
    const s = catalog.structures[name];
    if (!s.atlasTiles || !s.baseAtlasPng) fail("VALIDATION", `${name} has no baked atlas in catalog`);
    if (!generated.structures[name]) fail("VALIDATION", `${name} is missing from generated runtime catalog`);
    if (generated.structures[name].blockCount !== s.cells.length) fail("VALIDATION", `${name} block count mismatch`);
    const geoFile = path.join(rp, "models/entity", `lm_${name}.geometry.json`);
    if (!fs.existsSync(geoFile)) fail("VALIDATION", `Missing geometry file for ${name}`);
    const geo = JSON.parse(fs.readFileSync(geoFile, "utf8"));
    if (!Array.isArray(geo["minecraft:geometry"]) || geo["minecraft:geometry"].length === 0) fail("VALIDATION", `Geometry file for ${name} has no entries`);
  }
  if (summary.totals.geometries !== Object.keys(client.geometry).length) fail("VALIDATION", "Geometry map count does not match build summary");
  if (summary.totals.textures !== Object.keys(client.textures).length) fail("VALIDATION", "Texture map count does not match build summary");
  console.log(`OK: ${names.length} structure(s), ${summary.totals.geometries} geometries, ${summary.totals.textures} style textures, ${summary.totals.cubes} cubes.`);
  return { ok: true, structures: names.length, summary };
}

function main(argv) {
  const args = parse(argv);
  if (args.version) { console.log("lm-projection 0.1.0"); return; }
  if (args.help || !args._.length) { console.log(HELP); return; }
  const cmd = args._[0];
  if (cmd === "convert") {
    const input = args._[1] || requireArg(args, "input");
    const name = requireArg(args, "name");
    const out = requireArg(args, "out");
    const result = convertToPack(out, input, name, {
      format: args.format || "auto", axes: args.axes || "auto", textureSource: args["texture-source"], geometryProfile: args["geometry-profile"] || "auto"
    });
    console.log(`Converted ${name}: ${result.summary.totals.cubes} cubes, ${result.summary.totals.geometries} geometries, ${result.summary.totals.textures} style textures.`);
    console.log(`Totals: ${JSON.stringify(result.summary.totals)}`);
    console.log(`Report: ${path.join(out, "reports", name + ".md")}`);
    return;
  }
  if (cmd === "list") {
    const catalog = readCatalog(requireArg(args, "pack-dir"));
    if (!catalog) fail("NO_CATALOG", "pack_dir has no catalog.json");
    printList(catalog);
    return;
  }
  if (cmd === "info") {
    const packDir = requireArg(args, "pack-dir");
    const catalog = readCatalog(packDir);
    if (!catalog) fail("NO_CATALOG", "pack_dir has no catalog.json");
    const name = args._[1] || requireArg(args, "name");
    const s = catalog.structures[name];
    if (!s) fail("NOT_FOUND", `Structure ${name} does not exist`);
    if (args.json) { console.log(JSON.stringify(s.report, null, 2)); return; }
    console.log(reportMarkdown(s.report));
    return;
  }
  if (cmd === "delete" || cmd === "remove") {
    const packDir = requireArg(args, "pack-dir");
    const name = args._[1] || requireArg(args, "name");
    const r = deleteFromPack(packDir, name);
    console.log(r.summary ? `Deleted ${name}. Remaining: ${r.summary.structures.map((s) => s.name).join(", ")}` : `Deleted ${name}. Catalog is empty; generated packs removed.`);
    return;
  }
  if (cmd === "build") {
    const packDir = requireArg(args, "pack-dir");
    const built = rebuildPack(packDir);
    console.log(`Rebuilt: ${JSON.stringify(built.summary.totals)}`);
    if (args.brpak) {
      const bds = args.bds || requireArg(args, "bds");
      const bundle = ensureBundledPack(packDir, bds, { force: !!args.force });
      console.log(`Optimized: bp=${bundle.artifacts.bp.bytes} bytes rp=${bundle.artifacts.rp.bytes} bytes cached=${bundle.cached}`);
    }
    return;
  }
  if (cmd === "large-compile") {
    const input = args._[1] || requireArg(args, "input");
    const out = requireArg(args, "out");
    const model = writeLargePrototype(input, out, { sectionSize: args.section ? Number(args.section) : 32 });
    console.log(`Large prototype: ${model.size.join("x")} source=${model.sourceBlocks} sections=${model.occupiedSections} cuboids=${model.cuboids} max/section=${model.maxBoxesPerSection}`);
    console.log(`Artifacts: ${out}/building.json, lod/overview_${model.sectionSize}.json, REPORT.md`);
    return;
  }
  if (cmd === "large-package") {
    const r = buildLargeOverviewPack(requireArg(args, "lod"), requireArg(args, "out"), { revision: args.revision ? Number(args.revision) : 47 });
    console.log(`Large package: ${r.actors} section actors, ${r.cuboids} cuboids -> ${r.out}`);
    return;
  }
  if (cmd === "brpak") {
    const packDir = requireArg(args, "pack-dir");
    const bundle = ensureBundledPack(packDir, requireArg(args, "bds"), { force: !!args.force });
    console.log(`Optimized revision ${bundle.revision} ${JSON.stringify(bundle.version)} cached=${bundle.cached}`);
    for (const key of ["bp", "rp"]) console.log(`${key}: bundle/${bundle.artifacts[key].id}/${bundle.artifacts[key].name} ${bundle.artifacts[key].bytes} bytes sha256=${bundle.artifacts[key].sha256}`);
    return;
  }
  if (cmd === "validate") {
    const packDir = requireArg(args, "pack-dir");
    validatePack(packDir);
    return;
  }
  if (cmd === "deploy") {
    const result = deployPack(requireArg(args, "pack-dir"), requireArg(args, "server"), {
      world: args.world, requireResourcePack: !!args["require-resource-pack"], dryRun: !!args["dry-run"],
      brpak: !!args.brpak, force: !!args.force, bdsDir: args.bds
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.dryRun) console.log("Stop BDS before deploying an update, then start it again. Clients download the resource pack on join/reconnect.");
    return;
  }
  fail("USAGE", `Unknown command ${cmd}. Run proj --help.`);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  if (err instanceof ProjError) console.error(`[proj] ${err.code}: ${err.message}`);
  else console.error(`[proj] ${err && err.stack ? err.stack : err}`);
  process.exitCode = 1;
}
