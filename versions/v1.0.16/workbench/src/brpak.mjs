import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fail, assert } from "./errors.mjs";
import { jsonPretty } from "./util.mjs";

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function bdsBinary(serverDir) {
  const candidates = process.platform === "win32" ? ["bedrock_server.exe", "bedrock_server"] : ["bedrock_server", "bedrock_server.exe"];
  for (const name of candidates) {
    const file = path.join(serverDir, name);
    if (fs.existsSync(file)) return file;
  }
  fail("BDS_NOT_FOUND", `bedrock_server executable was not found under ${serverDir}`);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

/**
 * Returns the validated bundle manifest when it was produced from the current
 * generated loose pack revision, or null when it is missing/stale/corrupt.
 */
export function currentBundleManifest(packDir) {
  const packAbs = path.resolve(packDir);
  const summary = readJson(path.join(packAbs, "build-summary.json"));
  const manifest = readJson(path.join(packAbs, "bundle-manifest.json"));
  if (!summary || !manifest || manifest.schema !== 1) return null;
  if (manifest.revision !== summary.revision || JSON.stringify(manifest.version) !== JSON.stringify(summary.version)) return null;
  if (!manifest.artifacts || !manifest.artifacts.bp || !manifest.artifacts.rp) return null;
  for (const key of ["bp", "rp"]) {
    const item = manifest.artifacts[key];
    const file = path.join(packAbs, item.path);
    if (!fs.existsSync(file)) return null;
    if (fs.statSync(file).size !== item.bytes) return null;
    if (sha256(file) !== item.sha256) return null;
  }
  return manifest;
}

/**
 * Run BDS PackOptimizer on the loose generated packs and store only the two
 * .brpak artifacts in <pack_dir>/bundle/. The optimizer is the official BDS
 * binary in PackOptimizer mode; it exits without starting a game server.
 */
export function buildBundledPack(packDir, bdsDir, options = {}) {
  const packAbs = path.resolve(packDir);
  const serverAbs = path.resolve(bdsDir);
  const summary = readJson(path.join(packAbs, "build-summary.json"));
  assert(summary && Array.isArray(summary.version) && summary.structures.length > 0, "NOT_BUILT", "build-summary.json is missing or empty; run proj build first");
  if (!options.force) {
    const cached = currentBundleManifest(packAbs);
    if (cached) return { ...cached, cached: true };
  }
  const exe = bdsBinary(serverAbs);
  const bpSource = path.join(packAbs, "behavior_pack");
  const rpSource = path.join(packAbs, "resource_pack");
  assert(fs.existsSync(path.join(bpSource, "manifest.json")) && fs.existsSync(path.join(rpSource, "manifest.json")), "NOT_BUILT", "Loose generated pack folders are missing; run proj build first");
  // Keep staging next to the generated pack rather than under the Windows
  // temporary directory: BDS PackOptimizer mode exits 7 when its paths point
  // into the user's Temp folder on the tested installation.
  const workRoot = path.join(packAbs, ".brpak-work");
  fs.rmSync(workRoot, { recursive: true, force: true });
  fs.mkdirSync(workRoot, { recursive: true });
  const input = path.join(workRoot, "input");
  const output = path.join(workRoot, "output");
  const bpInput = path.join(input, "lm_projection_bp");
  const rpInput = path.join(input, "lm_projection_rp");
  const configFile = path.join(workRoot, "config.json");
  let logText = "";
  try {
    fs.cpSync(bpSource, bpInput, { recursive: true });
    fs.cpSync(rpSource, rpInput, { recursive: true });
    fs.writeFileSync(configFile, jsonPretty({
      input_directory: input.replaceAll("\\", "/"),
      output_directory: output.replaceAll("\\", "/"),
      verbose_logging: false
    }));
    const result = spawnSync(exe, [`PackOptimizerConfigPath=${configFile}`], {
      cwd: serverAbs, encoding: "utf8", timeout: options.timeoutMs || 180000,
      maxBuffer: 64 * 1024 * 1024, windowsHide: true
    });
    logText = `${result.stdout || ""}${result.stderr || ""}`;
    if (result.error) fail("PACK_OPTIMIZER_FAILED", `PackOptimizer could not run: ${result.error.message}`);
    if (result.status !== 0) fail("PACK_OPTIMIZER_FAILED", `PackOptimizer exited ${result.status}: ${logText.slice(-800)}`);
    const artifacts = {};
    for (const [key, id] of [["bp", "lm_projection_bp"], ["rp", "lm_projection_rp"]]) {
      const name = `${id}.brpak`;
      const file = path.join(output, id, name);
      if (!fs.existsSync(file)) fail("PACK_OPTIMIZER_FAILED", `Optimizer did not produce ${name}`);
      const bytes = fs.statSync(file).size;
      if (bytes < 100) fail("PACK_OPTIMIZER_FAILED", `Optimizer produced an empty ${name}`);
      artifacts[key] = {
        path: `bundle/${id}/${name}`, id, name, bytes, sha256: sha256(file)
      };
    }
    const bundleDir = path.join(packAbs, "bundle");
    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.mkdirSync(bundleDir, { recursive: true });
    for (const key of ["bp", "rp"]) {
      const item = artifacts[key];
      const target = path.join(packAbs, item.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(output, item.id, item.name), target);
    }
    const manifest = {
      schema: 1,
      generatedAt: new Date().toISOString(),
      tool: "BDS PackOptimizer",
      bdsDir: serverAbs,
      revision: summary.revision,
      version: summary.version,
      artifacts
    };
    fs.writeFileSync(path.join(packAbs, "bundle-manifest.json"), jsonPretty(manifest));
    fs.writeFileSync(path.join(bundleDir, "pack-optimizer.log"), logText);
    return { ...manifest, cached: false };
  } finally {
    try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch { /* best-effort temp cleanup */ }
  }
}

/** Build the optimized bundle only when the cached one is missing or stale. */
export function ensureBundledPack(packDir, bdsDir, options = {}) {
  return buildBundledPack(packDir, bdsDir, options);
}
