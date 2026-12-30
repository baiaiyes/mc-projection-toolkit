import fs from "node:fs";
import path from "node:path";
import { PACK_IDS } from "./config.mjs";
import { fail, assert } from "./errors.mjs";
import { jsonPretty } from "./util.mjs";
import { ensureBundledPack, currentBundleManifest } from "./brpak.mjs";

function parseProperties(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i > 0) map.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
  }
  return map;
}

function setProperty(text, key, value) {
  const lines = text.split(/\r?\n/);
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(key + "=")) { lines[i] = `${key}=${value}`; found = true; }
  }
  if (!found) lines.push(`${key}=${value}`);
  return lines.join("\n");
}

function backupOnce(file) {
  if (fs.existsSync(file) && !fs.existsSync(file + ".lm-backup")) fs.copyFileSync(file, file + ".lm-backup");
}

function readWorldPackList(file) {
  if (fs.existsSync(file)) {
    let list;
    try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { fail("BAD_WORLD_PACK_LIST", `Cannot parse existing ${file}; refusing to overwrite it`); }
    if (!Array.isArray(list)) fail("BAD_WORLD_PACK_LIST", `${file} is not a JSON array; refusing to overwrite it`);
    return list;
  }
  return [];
}

function mergeWorldPackList(file, packId, version, existingList) {
  const list = existingList;
  const filtered = list.filter((x) => !x || x.pack_id !== packId);
  filtered.push({ pack_id: packId, version: version.slice() });
  backupOnce(file);
  fs.writeFileSync(file, jsonPretty(filtered));
}

/**
 * Install the generated packs into a BDS directory and merge (not replace) the
 * world's pack lists. The server should be stopped by the operator first.
 */
export function deployPack(packDir, serverDir, options = {}) {
  const packAbs = path.resolve(packDir);
  const serverAbs = path.resolve(serverDir);
  assert(fs.existsSync(path.join(serverAbs, "server.properties")), "BAD_SERVER_DIR", `server.properties was not found under ${serverAbs}`);
  const summaryPath = path.join(packAbs, "build-summary.json");
  assert(fs.existsSync(summaryPath), "NOT_BUILT", "build-summary.json is missing; run proj build first");
  const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  assert(Array.isArray(summary.version) && Array.isArray(summary.structures) && summary.structures.length > 0, "NOT_BUILT", "Generated pack has no structures; run proj build after importing a structure");
  let bpSource = path.join(packAbs, "behavior_pack");
  let rpSource = path.join(packAbs, "resource_pack");
  assert(fs.existsSync(path.join(bpSource, "manifest.json")) && fs.existsSync(path.join(rpSource, "manifest.json")), "NOT_BUILT", "Generated pack folders are missing; run proj build");
  let bundle = null;
  let packaging = "loose";
  if (options.brpak) {
    packaging = "brpak";
    const bdsDir = options.bdsDir || serverAbs;
    if (!options.dryRun) bundle = ensureBundledPack(packAbs, bdsDir, { force: !!options.force });
    else bundle = currentBundleManifest(packAbs);
    bpSource = path.join(packAbs, "bundle", "lm_projection_bp");
    rpSource = path.join(packAbs, "bundle", "lm_projection_rp");
    if (!options.dryRun) {
      assert(fs.existsSync(path.join(bpSource, "lm_projection_bp.brpak")) && fs.existsSync(path.join(rpSource, "lm_projection_rp.brpak")), "NOT_BUNDLED", "Optimized bundle artifacts are missing");
    }
  }
  const propsText = fs.readFileSync(path.join(serverAbs, "server.properties"), "utf8");
  const props = parseProperties(propsText);
  const worldName = options.world || props.get("level-name") || "Bedrock level";
  if (worldName.includes("..") || /[\\/:*?"<>|]/.test(worldName)) fail("BAD_WORLD", "World name contains path or filesystem metacharacters");

  const bpTarget = path.join(serverAbs, "behavior_packs", "lm_projection_bp");
  const rpTarget = path.join(serverAbs, "resource_packs", "lm_projection_rp");
  const worldDir = path.join(serverAbs, "worlds", worldName);
  const bpList = path.join(worldDir, "world_behavior_packs.json");
  const rpList = path.join(worldDir, "world_resource_packs.json");
  // Validate both existing lists before copying or modifying anything. A malformed
  // resource list must not leave only the behavior list half-updated.
  const existingBpList = readWorldPackList(bpList);
  const existingRpList = readWorldPackList(rpList);
  if (options.dryRun) {
    return { dryRun: true, serverDir: serverAbs, worldName, bpTarget, rpTarget, version: summary.version, worldDir, packaging, bundleReady: Boolean(bundle), bundleArtifacts: bundle ? bundle.artifacts : null };
  }
  fs.rmSync(bpTarget, { recursive: true, force: true });
  fs.rmSync(rpTarget, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(bpTarget), { recursive: true });
  fs.cpSync(bpSource, bpTarget, { recursive: true });
  fs.cpSync(rpSource, rpTarget, { recursive: true });
  fs.mkdirSync(worldDir, { recursive: true });
  mergeWorldPackList(bpList, PACK_IDS.behavior, summary.version, existingBpList);
  mergeWorldPackList(rpList, PACK_IDS.resource, summary.version, existingRpList);
  if (options.requireResourcePack) {
    backupOnce(path.join(serverAbs, "server.properties"));
    fs.writeFileSync(path.join(serverAbs, "server.properties"), setProperty(propsText, "texturepack-required", "true"));
  }
  const result = {
    dryRun: false, deployedAt: new Date().toISOString(), serverDir: serverAbs, worldName, worldDir,
    bpTarget, rpTarget, version: summary.version, requireResourcePack: !!options.requireResourcePack,
    revision: summary.revision, structures: summary.structures.map((s) => s.name), packaging,
    bundle: bundle ? { cached: bundle.cached === true, artifacts: bundle.artifacts } : null
  };
  fs.writeFileSync(path.join(packAbs, "deployment.json"), jsonPretty(result));
  return result;
}
