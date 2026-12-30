export const DEFAULT_IMPORT_LIMITS = Object.freeze({
  maxInputBytes: 16 * 1024 * 1024,
  maxUncompressedBytes: 64 * 1024 * 1024,
  // Large-structure profile: accepts Sky City-scale schematics directly
  // (111x115x111, 21,585 renderable blocks). Dense 2M-block structures still
  // need future section/LOD work; maxBlocks remains the hard runtime gate.
  // Elongated fine structures (e.g. Star Rail Express 267x31x38, 29,306
  // non-air blocks) keep full multi-material detail; volume/block budgets stay.
  maxDimension: 320,
  maxVolume: 2097152,
  maxBlocks: 32768,
  maxPalette: 4096,
  maxEntities: 4096,
  maxBlockEntities: 4096,
  maxNbtDepth: 64,
  maxNbtNodes: 1000000,
  maxGeometryCubes: 262144,
  maxGeometryBytes: 256 * 1024 * 1024,
  maxAtlasDimension: 512,
  maxLayerCells: 256,
  maxActorCount: 2048
});

export const BYTES_PER_FACE_NOTE = "Geometry bytes are an estimate made before serialization.";

// Exact snapshot written by releases before the large-structure profile. When
// all six gated limits are still these defaults, an existing catalog is
// upgraded in memory to the new defaults; custom limits are preserved.
export const LEGACY_IMPORT_LIMITS_V1 = Object.freeze({
  ...DEFAULT_IMPORT_LIMITS,
  maxDimension: 64,
  maxVolume: 262144,
  maxBlocks: 16384,
  maxGeometryCubes: 32768,
  maxGeometryBytes: 48 * 1024 * 1024,
  maxActorCount: 512
});
