import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { currentBundleManifest } from "../src/brpak.mjs";

test("optimized bundle cache is accepted only for matching revision and intact hashes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lm-brpak-"));
  try {
    const summary = { revision: 7, version: [1, 0, 7], structures: [{ name: "house" }] };
    fs.writeFileSync(path.join(dir, "build-summary.json"), JSON.stringify(summary));
    const artifacts = {};
    for (const [key, id] of [["bp", "lm_projection_bp"], ["rp", "lm_projection_rp"]]) {
      const rel = `bundle/${id}/${id}.brpak`;
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(`PK-test-${key}-${"x".repeat(100)}`));
      const bytes = fs.statSync(file).size;
      artifacts[key] = { path: rel, id, name: `${id}.brpak`, bytes, sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") };
    }
    const manifest = { schema: 1, revision: 7, version: [1, 0, 7], artifacts };
    fs.writeFileSync(path.join(dir, "bundle-manifest.json"), JSON.stringify(manifest));
    assert.equal(currentBundleManifest(dir).revision, 7);
    // Any stale revision must force re-optimization even when files exist.
    fs.writeFileSync(path.join(dir, "build-summary.json"), JSON.stringify({ ...summary, revision: 8 }));
    assert.equal(currentBundleManifest(dir), null);
    fs.writeFileSync(path.join(dir, "build-summary.json"), JSON.stringify(summary));
    // Hash validation protects deployment from partially written/corrupted artifacts.
    fs.appendFileSync(path.join(dir, artifacts.rp.path), "corrupt");
    assert.equal(currentBundleManifest(dir), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
