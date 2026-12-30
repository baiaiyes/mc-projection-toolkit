// Persistence helpers. No imports from Node or @minecraft/server: `world` is the
// small interface getDynamicProperty/setDynamicProperty, which makes this testable.
const STORE_SCHEMA = 1;
const PREFIX = "lmproj_store_";
const MAX_JSON_CHARS = 20000;

function checksum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function encodeEnvelope(state) {
  const json = JSON.stringify(state);
  if (json.length > MAX_JSON_CHARS) throw new Error(`STATE_TOO_LARGE: ${json.length} characters exceeds ${MAX_JSON_CHARS}`);
  return JSON.stringify({ schema: STORE_SCHEMA, length: json.length, checksum: checksum(json), payload: json });
}

export function decodeEnvelope(text) {
  if (typeof text !== "string") return null;
  let outer;
  try { outer = JSON.parse(text); } catch { return null; }
  if (!outer || outer.schema !== STORE_SCHEMA || typeof outer.payload !== "string" || typeof outer.checksum !== "string") return null;
  if (outer.payload.length !== outer.length || checksum(outer.payload) !== outer.checksum) return null;
  try {
    const state = JSON.parse(outer.payload);
    if (!state || state.schema !== 1 || !state.projections || typeof state.projections !== "object") return null;
    return state;
  } catch { return null; }
}

export function loadState(world, fallbackState) {
  let cur = null;
  try { cur = world.getDynamicProperty(PREFIX + "cur"); } catch { return fallbackState; }
  const order = cur === "b" ? ["b", "a"] : ["a", "b"];
  for (const slot of order) {
    let raw;
    try { raw = world.getDynamicProperty(PREFIX + slot); } catch { continue; }
    const state = decodeEnvelope(raw);
    if (state) return state;
  }
  return fallbackState;
}

export function saveState(world, state) {
  const envelope = encodeEnvelope(state);
  let cur = null;
  try { cur = world.getDynamicProperty(PREFIX + "cur"); } catch { cur = null; }
  const slot = cur === "a" ? "b" : "a";
  const key = PREFIX + slot;
  const result = world.setDynamicProperty(key, envelope);
  if (result === false) throw new Error("Dynamic property write returned false");
  if (world.getDynamicProperty(key) !== envelope) throw new Error("Dynamic property read-back verification failed");
  const pointer = world.setDynamicProperty(PREFIX + "cur", slot);
  if (pointer === false) throw new Error("Could not commit persistence pointer");
  return { slot, chars: envelope.length };
}

export function stateStoreKeys() {
  return { pointer: PREFIX + "cur", a: PREFIX + "a", b: PREFIX + "b" };
}

export const STORE_LIMITS = Object.freeze({ schema: STORE_SCHEMA, maxJsonChars: MAX_JSON_CHARS });
