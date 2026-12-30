import { fail } from "./errors.mjs";

export const PACK_IDS = Object.freeze({
  behavior: "a847b3b0-2f5e-4fa3-9e1a-62d5b3c10001",
  resource: "a847b3b0-2f5e-4fa3-9e1a-62d5b3c10002",
  behaviorDataModule: "b1d1e100-6e50-4d47-b33b-3eae1a0a0101",
  behaviorScriptModule: "b1d1e100-6e50-4d47-b33b-3eae1a0a0102",
  resourceModule: "b1d1e100-6e50-4d47-b33b-3eae1a0a0201"
});

export const SERVER_API_VERSION = "2.12.0";
export const SERVER_UI_VERSION = "2.4.0";
export const MIN_ENGINE_VERSION = Object.freeze([1, 26, 70]);

export function defaultConfig() {
  return {
    schema: 1,
    adminTags: ["lm:admin"],
    adminIds: [],
    runtime: {
      maxProjections: 16,
      maxPerPlayer: 4,
      // Shared world projections: every player can view and manage the same
      // projections. Per-player ownership/quota is ignored when true.
      sharedControl: true,
      maxActorsPerProjection: 1024,
      // Enough for one 943-entity Sky City plus existing demo projections
      // when several are active simultaneously (2048/3 would truncate it).
      maxActorsTotal: 4096,
      actorOpsPerTick: 16,
      tickInterval: 2,
      scriptBudgetMs: 2,
      // Projection boxes can be taller than the old 56-block cap. Keep large
      // structures active while the player flies above their roof.
      maxActivationRadius: 128
    },
    defaults: {
      distance: 48,
      maxBlocks: 32768,
      // White tint preserves the generated material colors (natural swatches).
      color: "white",
      opacity: "60",
      accent: "gold",
      currentOpacity: "80",
      builtOpacity: "25",
      futureOpacity: "25",
      future: "ghost",
      builtDim: true,
      border: true
    }
  };
}

export function normalizeConfig(input) {
  const base = defaultConfig();
  if (!input || typeof input !== "object") return base;
  return {
    schema: 1,
    adminTags: Array.isArray(input.adminTags) ? input.adminTags.filter((x) => typeof x === "string" && x.length < 80) : base.adminTags,
    adminIds: Array.isArray(input.adminIds) ? input.adminIds.filter((x) => typeof x === "string" && x.length < 160) : [],
    runtime: { ...base.runtime, ...(input.runtime || {}) },
    defaults: { ...base.defaults, ...(input.defaults || {}) }
  };
}

export function validateConfig(config) {
  const failIf = (cond, msg) => { if (cond) fail("BAD_CONFIG", msg); };
  failIf(!config || config.schema !== 1, "config.schema must be 1");
  failIf(!Array.isArray(config.adminTags) || !Array.isArray(config.adminIds), "adminTags and adminIds must be arrays");
  for (const [key, lo, hi] of [
    ["maxProjections", 1, 256], ["maxPerPlayer", 1, 128], ["maxActorsPerProjection", 1, 4096],
    ["maxActorsTotal", 1, 8192], ["actorOpsPerTick", 1, 256], ["tickInterval", 1, 100],
    ["scriptBudgetMs", 1, 50], ["maxActivationRadius", 4, 128]
  ]) {
    const v = config.runtime[key];
    failIf(!Number.isInteger(v) || v < lo || v > hi, `config.runtime.${key} must be an integer in [${lo}, ${hi}]`);
  }
  const d = config.defaults;
  failIf(!Number.isInteger(d.distance) || d.distance < 4 || d.distance > 128, "config.defaults.distance must be in [4,128]");
  failIf(!Number.isInteger(d.maxBlocks) || d.maxBlocks < 1 || d.maxBlocks > 32768, "config.defaults.maxBlocks must be in [1,32768]");
  failIf(typeof d.color !== "string" || typeof d.accent !== "string", "defaults.color/accent must be strings");
  if (typeof d.border !== "boolean" || typeof d.builtDim !== "boolean") fail("BAD_CONFIG", "defaults.border and builtDim must be booleans");
  if (!["ghost", "hidden"].includes(d.future)) fail("BAD_CONFIG", "defaults.future must be ghost or hidden");
  return config;
}
