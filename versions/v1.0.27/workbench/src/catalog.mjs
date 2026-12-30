import fs from "node:fs";
import path from "node:path";
import { parseStructure, detectFormat } from "./structures.mjs";
import { makeBaseAtlas } from "./atlas.mjs";
import { makeReport, reportMarkdown, reportJson } from "./report.mjs";
import { DEFAULT_IMPORT_LIMITS, LEGACY_IMPORT_LIMITS_V1 } from "./limits.mjs";
import { defaultConfig, normalizeConfig } from "./config.mjs";
import { assertName, sha256, jsonPretty } from "./util.mjs";
import { fail as throwFail, assert } from "./errors.mjs";
import { buildPacks } from "./pack.mjs";

const AXIS_RE = /^(auto|[xyz]{1,3})$/;
const AUTO_ALL_AXES_THRESHOLD = 4096;

export function catalogPath(packDir) {
  return path.join(packDir, "catalog.json");
}

export function readCatalog(packDir) {
  const file = catalogPath(packDir);
  if (!fs.existsSync(file)) return null;
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { throwFail("BAD_CATALOG", `Cannot parse ${file}: ${err.message}`); }
  if (!parsed || parsed.schema !== 1 || !parsed.structures) throwFail("BAD_CATALOG", "catalog.json has an unsupported schema");
  const saved = parsed.limits || {};
  const gated = ["maxDimension", "maxVolume", "maxBlocks", "maxGeometryCubes", "maxGeometryBytes", "maxActorCount"];
  parsed.limits = { ...DEFAULT_IMPORT_LIMITS, ...saved };
  // Upgrade each untouched field independently so a custom limit in one field
  // does not freeze unrelated fields at old defaults.
  for (const key of gated) if (saved[key] === undefined || saved[key] === LEGACY_IMPORT_LIMITS_V1[key]) parsed.limits[key] = DEFAULT_IMPORT_LIMITS[key];
  // Runtime budgets are also snapshotted in old catalogs. Only the complete
  // untouched legacy triangle is migrated; any custom setting keeps all three
  // user values as-is.
  const cfg = parsed.config;
  if (cfg && cfg.runtime && cfg.defaults
      && cfg.runtime.maxActorsPerProjection === 256 && cfg.runtime.maxActorsTotal === 320
      && cfg.defaults.maxBlocks === 16384) {
    cfg.runtime.maxActorsPerProjection = 1024;
    cfg.runtime.maxActorsTotal = 4096;
    cfg.defaults.maxBlocks = 32768;
  }
  // Existing catalogs from the first large-structure build kept the old
  // 56-block effective cap even though projections requested 128.
  if (cfg && cfg.runtime && cfg.runtime.maxActorsPerProjection === 1024
      && cfg.runtime.maxActorsTotal === 4096 && cfg.runtime.maxActivationRadius === 56) {
    cfg.runtime.maxActivationRadius = 128;
  }
  // Natural material colors are the new default. Migrate only the complete
  // untouched legacy style preset; custom styles remain untouched.
  if (cfg && cfg.defaults && cfg.defaults.color === "cyan" && cfg.defaults.opacity === "60"
      && cfg.defaults.accent === "gold" && cfg.defaults.currentOpacity === "80"
      && cfg.defaults.builtOpacity === "25" && cfg.defaults.futureOpacity === "25"
      && cfg.defaults.future === "ghost" && cfg.defaults.builtDim !== false) {
    cfg.defaults.color = "white";
  }
  return parsed;
}

export function emptyCatalog() {
  return {
    schema: 1,
    revision: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    config: defaultConfig(),
    limits: { ...DEFAULT_IMPORT_LIMITS },
    axesAutoThreshold: AUTO_ALL_AXES_THRESHOLD,
    structures: {}
  };
}

export function writeCatalog(packDir, catalog) {
  fs.mkdirSync(packDir, { recursive: true });
  catalog.updatedAt = new Date().toISOString();
  fs.writeFileSync(catalogPath(packDir), jsonPretty(catalog));
}

function parseAxes(value, blocks, threshold) {
  if (!AXIS_RE.test(value)) throwFail("BAD_AXES", "--axes accepts auto, x, y, z, or a combination such as xy or xyz");
  if (value === "auto") return blocks <= threshold ? ["x", "y", "z"] : ["y"];
  const axes = ["x", "y", "z"].filter((c) => value.includes(c));
  if (!axes.length) throwFail("BAD_AXES", "No valid axis in --axes");
  return axes;
}

function writeReports(packDir, name, report) {
  const dir = path.join(packDir, "reports");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.json`), reportJson(report));
  fs.writeFileSync(path.join(dir, `${name}.md`), reportMarkdown(report));
  return { json: `reports/${name}.json`, markdown: `reports/${name}.md` };
}

export function convertToPack(packDir, inputFile, name, options = {}) {
  assertName(name);
  const old = readCatalog(packDir) ?? emptyCatalog();
  const catalog = JSON.parse(JSON.stringify(old));
  const limits = { ...DEFAULT_IMPORT_LIMITS, ...(catalog.limits || {}) };
  const stat = fs.statSync(inputFile);
  assert(stat.isFile(), "BAD_INPUT", "Input is not a regular file");
  assert(stat.size > 0, "BAD_INPUT", "Input file is empty");
  assert(stat.size <= limits.maxInputBytes, "INPUT_TOO_LARGE", `Input is ${stat.size} bytes, above ${limits.maxInputBytes}`);
  const bytes = fs.readFileSync(inputFile);
  let format = options.format || "auto";
  if (format === "auto") {
    const lower = inputFile.toLowerCase();
    if (lower.endsWith(".mcstructure")) format = "mcstructure";
    else if (lower.endsWith(".litematic")) format = "litematic";
    else if (lower.endsWith(".nbt")) format = "java";
    else throwFail("UNKNOWN_FORMAT", "Cannot infer format; pass --format java, mcstructure or litematic");
  }
  const structure = parseStructure(bytes, format, limits, { filename: path.basename(inputFile) });
  assert(structure.cells.length > 0, "EMPTY_STRUCTURE", "Structure has no renderable non-air blocks after mapping");
  const threshold = Number.isInteger(catalog.axesAutoThreshold) ? catalog.axesAutoThreshold : AUTO_ALL_AXES_THRESHOLD;
  const large=structure.size.some(n=>n>64)||structure.cells.length>32768;
  if(structure.size[1]>384)throwFail("BAD_SIZE","Y 轴最多 384 格");
  structure.sectioned=large;
  const axes = large ? ["y"] : parseAxes(options.axes || "auto", structure.cells.length, threshold);
  const textureRoot = options.textureSource ? fs.realpathSync(options.textureSource) : null;
  if (textureRoot && !fs.statSync(textureRoot).isDirectory()) throwFail("BAD_TEXTURE_SOURCE", "--texture-source must be an extracted resource pack directory");
  const atlas = makeBaseAtlas(structure, textureRoot, { maxAtlasDimension: limits.maxAtlasDimension });
  structure.name = name;
  structure.displayName = name;
  structure.sourceSha256 = sha256(bytes);
  structure.sourceFile = path.basename(inputFile);
  structure.sourceBytes = bytes.length;
  structure.materialRevision=27;
  structure.geometryAxes = axes;
  const requestedProfile = options.geometryProfile || "auto";
  assert(["auto", "full", "minimal"].includes(requestedProfile), "BAD_GEOMETRY_PROFILE", "--geometry-profile must be auto, full or minimal");
  structure.geometryProfile = requestedProfile === "auto" ? (structure.cells.length > 16384 ? "minimal" : "full") : requestedProfile;
  // With generated swatches, merging a solid full-cube layer into larger cuboids
  // keeps the preview readable and the pack small. User-supplied textures need a
  // per-block UV scale, so merging is disabled for that high-fidelity mode.
  structure.mergeFullCubes = !textureRoot;
  structure.atlasTiles = atlas.positions;
  structure.baseAtlasSize = { width: atlas.width, height: atlas.height };
  structure.baseAtlasPng = atlas.png.toString("base64");
  structure.sourceFormat = structure.format;
  const warnings = [];
  if (axes.length < 3) warnings.push(`Only axis ${axes.join(", ")} is baked for this structure by default. Re-import with --axes xyz to enable all three; large packs grow with every baked axis.`);
  const report = makeReport(structure, {
    name, fileName: path.basename(inputFile), bytes: bytes.length, sha256: structure.sourceSha256,
    textureSource: textureRoot || null, geometryProfile: structure.geometryProfile
  }, atlas, { axes: options.axes || "auto", axesThreshold: threshold, limits, bakedAxes: axes, extraWarnings: warnings, mergeFullCubes: structure.mergeFullCubes, geometryProfile: structure.geometryProfile });
  structure.report = report;
  structure.resourceWarnings = warnings;
  catalog.structures[name] = structure;
  catalog.limits = limits;
  catalog.config = normalizeConfig(catalog.config);
  catalog.revision = (catalog.revision || 0) + 1;
  const reports = writeReports(packDir, name, report);
  structure.reports = reports;
  writeCatalog(packDir, catalog);
  if(options.deferBuild)return {catalog,report};
  let build;
  try {
    build = buildPacks(catalog, packDir);
  } catch (err) {
    if (old.schema === 1) {
      fs.writeFileSync(catalogPath(packDir), jsonPretty(old));
      try { buildPacks(old, packDir); } catch { /* original build may itself be broken; surface the first error */ }
    } else {
      fs.rmSync(packDir, { recursive: true, force: true });
    }
    throw err;
  }
  return { catalog, report, reportPaths: reports, summary: build.summary };
}

export function listCatalog(catalog) {
  return Object.values(catalog.structures).sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({
    name: s.name, format: s.format, dimensions: s.size, blocks: s.cells.length,
    axes: s.geometryAxes, mappings: s.stats.mappingByBlocks, warnings: s.resourceWarnings || []
  }));
}

export function deleteFromPack(packDir, name) {
  assertName(name);
  const catalog = readCatalog(packDir);
  assert(catalog, "NO_CATALOG", "pack_dir has no catalog.json");
  assert(catalog.structures[name], "NOT_FOUND", `Structure ${name} does not exist`);
  delete catalog.structures[name];
  catalog.revision = (catalog.revision || 0) + 1;
  writeCatalog(packDir, catalog);
  for (const ext of [".json", ".md"]) fs.rmSync(path.join(packDir, "reports", name + ext), { force: true });
  if (Object.keys(catalog.structures).length === 0) {
    fs.rmSync(path.join(packDir, "behavior_pack"), { recursive: true, force: true });
    fs.rmSync(path.join(packDir, "resource_pack"), { recursive: true, force: true });
    fs.writeFileSync(path.join(packDir, "build-summary.json"), jsonPretty({ name: "LM Projection generated packs", revision: catalog.revision, structures: [], totals: { structures: 0, geometries: 0, textures: 0, cubes: 0 } }));
    return { catalog, summary: null };
  }
  const built = buildPacks(catalog, packDir);
  return { catalog, summary: built.summary };
}

export function rebuildPack(packDir) {
  const catalog = readCatalog(packDir);
  assert(catalog, "NO_CATALOG", "pack_dir has no catalog.json");
  assert(Object.keys(catalog.structures).length > 0, "EMPTY_CATALOG", "No structures to build; import one first");
  return buildPacks(catalog, packDir);
}
