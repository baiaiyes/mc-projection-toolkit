import { createHash } from "node:crypto";
import { fail } from "./errors.mjs";

export const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const TEXTURE_KEY_RE = /^[a-z0-9_]{1,64}$/;

export function assertName(name, what = "name") {
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    fail("BAD_NAME", `${what} must match ${NAME_RE}; got ${JSON.stringify(name)}`);
  }
  return name;
}

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function shortHash(data, length = 12) {
  return sha256(data).slice(0, length);
}

export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function clampInt(value, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.trunc(value)));
}

export function checkedInt(value, name, min = -2147483648, max = 2147483647) {
  if (typeof value === "bigint") value = Number(value);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail("BAD_INTEGER", `${name} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

export function stableSortKeys(value) {
  if (Array.isArray(value)) return value.map(stableSortKeys);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stableSortKeys(value[key]);
    return out;
  }
  return value;
}

export function jsonPretty(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

export function round(value, places = 5) {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

export function positionKey(x, y, z) {
  return `${x},${y},${z}`;
}

export function rgbToHex(rgb) {
  return "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

export function hexToRgb(hex) {
  const h = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) fail("BAD_COLOR", `Invalid color ${hex}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
