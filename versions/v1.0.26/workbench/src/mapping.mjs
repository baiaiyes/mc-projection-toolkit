import { fail } from "./errors.mjs";

const FACING = new Set(["north", "south", "east", "west"]);
const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "pale_oak", "bamboo", "crimson", "warped"];
const COLORS = new Set(["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"]);

const SKIP_JAVA = new Set([
  "air", "cave_air", "void_air", "structure_void", "barrier", "light", "moving_piston",
  "water", "lava", "flowing_water", "flowing_lava", "bubble_column"
]);

const JAVA_ALIASES = Object.freeze({
  grass_block: "grass_block",
  snow: "snow_layer",
  iron_bars: "iron_bars",
  nether_portal: "portal",
  dirt_path: "dirt_path",
  cobweb: "web",
  sweet_berry_bush: "sweet_berry_bush",
  short_grass: "short_grass",
  tall_grass: "tall_grass"
});

const TEXTURE_CANDIDATES = Object.freeze({
  oak_trapdoor:["oak_trapdoor","trapdoor"], dark_oak_trapdoor:["dark_oak_trapdoor","trapdoor_dark_oak"],
  stone_bricks:["stone_bricks","stonebrick"],quartz_block:["quartz_block_side","quartz_block_top"],
  grass_block: ["grass_top", "grass_block_top", "grass_block"],
  snow_layer: ["snow", "snow_layer"],
  web: ["web", "cobweb"],
  short_grass: ["short_grass", "grass", "tallgrass"],
  tall_grass: ["tall_grass", "double_plant_grass_top", "grass"],
  oak_planks: ["oak_planks", "planks_oak"],
  spruce_planks: ["spruce_planks", "planks_spruce"],
  birch_planks: ["birch_planks", "planks_birch"],
  jungle_planks: ["jungle_planks", "planks_jungle"],
  acacia_planks: ["acacia_planks", "planks_acacia"],
  dark_oak_planks: ["dark_oak_planks", "planks_big_oak"],
  stone: ["stone"],
  glass: ["glass"],
  glass_pane: ["glass", "glass_pane_top"]
});

const GRAY_WORDS = ["stone", "cobble", "deepslate", "andesite", "diorite", "granite", "gravel", "tuff", "basalt", "blackstone", "clay"];
const WOOD_WORDS = ["oak", "spruce", "birch", "jungle", "acacia", "mangrove", "cherry", "bamboo", "crimson", "warped", "planks", "log", "wood", "fence", "chest", "barrel", "crafting_table", "lectern", "bookshelf", "ladder", "door", "trapdoor"];
const GREEN_WORDS = ["grass", "moss", "lime", "green", "leaves", "kelp", "vine", "cactus", "bamboo", "fern", "bush", "lily", "emerald"];
const BLUE_WORDS = ["blue", "cyan", "water", "ice", "lapis", "diamond", "prismarine", "soul", "sky"];
const RED_WORDS = ["red", "nether", "crimson", "brick", "tnt", "ruby", "copper"];
const YELLOW_WORDS = ["yellow", "gold", "hay", "honey", "glowstone", "sponge"];
const ORANGE_WORDS = ["orange", "acacia", "copper"];
const PURPLE_WORDS = ["purple", "magenta", "purple", "amethyst", "purpur", "chorus"];
const PINK_WORDS = ["pink", "cherry"];
const BROWN_WORDS = ["brown", "dirt", "mud", "soil", "podzol", "mycelium", "soul_sand", "soul_soil", "terracotta", "wood"];
const SAND_WORDS = ["sand", "sandstone", "end_stone"];
const WHITE_WORDS = ["white", "quartz", "snow", "iron", "calcite", "diorite", "bone"];
const BLACK_WORDS = ["black", "obsidian", "coal", "sculk", "dark"];

const COLOR_BY_WORD = Object.freeze({
  white: "#e8e8e8", orange: "#d97828", magenta: "#b84fc0", light_blue: "#65a9e8", yellow: "#e8d448",
  lime: "#7dcc32", pink: "#e88aa8", gray: "#787878", light_gray: "#a8a8a8", cyan: "#36b8c4",
  purple: "#8932b8", blue: "#3b59c4", brown: "#795332", green: "#4f8f32", red: "#bc3b32", black: "#252525"
});

const COLOR_RULES = [
  [WHITE_WORDS, "#dfe3e6"],
  [BLUE_WORDS, "#4e9bb8"],
  [GREEN_WORDS, "#5d9b40"],
  [RED_WORDS, "#a5483b"],
  [YELLOW_WORDS, "#d8bd45"],
  [PURPLE_WORDS, "#8a55aa"],
  [PINK_WORDS, "#d78199"],
  [SAND_WORDS, "#d6c78d"],
  [BROWN_WORDS, "#8a6242"],
  [ORANGE_WORDS, "#cc8138"],
  [BLACK_WORDS, "#303238"],
  [GRAY_WORDS, "#85898c"],
  [WOOD_WORDS, "#9a7a4f"]
];

function stripNamespace(name) {
  if (typeof name !== "string" || !name) fail("BAD_BLOCK_NAME", "Block name must be a non-empty string");
  const i = name.indexOf(":");
  return i < 0 ? name : name.slice(i + 1);
}

function namespaceOf(name) {
  const i = name.indexOf(":");
  return i < 0 ? "minecraft" : name.slice(0, i);
}

function materialBase(base, states = {}) {
  if(base==="wooden_door")return "oak_planks";
  if(base==="wooden_button"||base==="fence_gate"||base==="standing_sign"||base==="wall_sign")return "oak_planks";
  if(base==="trapdoor")return "oak_trapdoor";
  if(base.endsWith("_trapdoor"))return base;
  if(base==="wooden_slab"||base==="double_wooden_slab")return (states.wood_type||"oak")+"_planks";
  if(/^stone_block_slab[1-4]?$/.test(base))return states.stone_slab_type||states.stone_slab_type_2||states.stone_slab_type_3||states.stone_slab_type_4||"stone";
  let m = base;
  // Shape suffixes are stripped so that stairs, slabs and doors share a texture tile.
  for (const suffix of ["_double_slab", "_pressure_plate", "_fence_gate", "_wall_sign", "_trapdoor", "_stairs", "_slab", "_fence", "_door", "_button", "_carpet", "_pane", "_wall", "_sign"]) {
    if (m.endsWith(suffix)) { m = m.slice(0, -suffix.length); break; }
  }
  m=({stone_brick:"stone_bricks",brick:"bricks",mud_brick:"mud_bricks",nether_brick:"nether_bricks",deepslate_tile:"deepslate_tiles",deepslate_brick:"deepslate_bricks",quartz:"quartz_block",purpur:"purpur_block"})[m]||m;
  if (m === "glass") return "glass";
  if (m === "snow") return "snow_layer";
  const planks = /^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak|bamboo|crimson|warped)$/;
  if (planks.test(m)) return `${m}_planks`;
  if (m === "wood" || m === "log" || m.endsWith("_wood") || m.endsWith("_log")) return m;
  return m;
}

export function colorForBlock(base, states = {}) {
  const woodPattern = base.match(/^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak|bamboo|crimson|warped)_/);
  const colorName = states.color ?? base.match(new RegExp(`^(${[...COLORS].join("|")})_`))?.[1];
  if (colorName && COLOR_BY_WORD[colorName]) return COLOR_BY_WORD[colorName];
  if (woodPattern) {
    const wood = woodPattern[1];
    const naturalWood = {
      oak: "#b69262", spruce: "#795b3d", birch: "#d9c99a", jungle: "#9e7548", acacia: "#b96a43",
      dark_oak: "#59402d", mangrove: "#7e5148", cherry: "#d4a0a4", pale_oak: "#c0b7a3",
      bamboo: "#aaa64f", crimson: "#8c3d4f", warped: "#3d9891"
    };
    if (base.includes("leaves")) return "#4a873c";
    if (naturalWood[wood]) return naturalWood[wood];
    if (base.includes("stripped") || base.endsWith("_planks") || base.endsWith("_log") || base.endsWith("_wood")) return "#a98150";
    return "#9b774a";
  }
  const strippedWood = base.match(/^stripped_(oak|spruce|birch|jungle|acacia|mangrove|cherry|pale_oak|bamboo|crimson|warped)_/);
  if (strippedWood) {
    const strippedColors = {
      oak: "#b99a6d", spruce: "#8b6c4d", birch: "#d8c9a2", jungle: "#a57d52", acacia: "#ba7550",
      mangrove: "#855a50", cherry: "#d4aaa8", pale_oak: "#c9c0ac", bamboo: "#b3ae61", crimson: "#944b5b", warped: "#4ba59d"
    };
    if (strippedColors[strippedWood[1]]) return strippedColors[strippedWood[1]];
  }
  if (base.includes("quartz")) return "#e4dfd2";
  if (base === "water") return "#3aa6d6";
  if (base === "nether_portal") return "#a64bd8";
  if (base.includes("sea_lantern")) return "#8fd9cd";
  if (base.includes("glowstone")) return "#e8bd54";
  if (base.includes("redstone_lamp")) return "#b77a4a";
  if (base.includes("lantern")) return "#e2a342";
  if (base.includes("torch") || base.includes("end_rod")) return "#f1d37d";
  if (base.includes("anvil")) return "#656b73";
  if (base.includes("chain") || base.includes("iron")) return "#9da6ad";
  if (base.includes("warped")) return "#3d9891";
  if (base.includes("carpet") || base.includes("wool")) return COLOR_BY_WORD[colorName] || "#a4a8a2";
  if (base === "redstone_wire" || base === "powered_rail" || base === "detector_rail" || base === "activator_rail") return "#9c403b";
  for (const [words, color] of COLOR_RULES) {
    if (words.some((w) => base.includes(w))) return color;
  }
  return "#8e9599";
}

function tileFor(base, states) {
  const key = materialBase(base, states).replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "") || "unknown";
  let color = colorForBlock(base, states);
  if (key === "grass_block") color = "#629547";
  if (key === "water") color = "#3aa6d6";
  if (key === "nether_portal") color = "#a64bd8";
  if (base === "glass" || base === "glass_pane") color = "#a8dfe8";
  if (base.includes("leaves")) color = "#4d8e3e";
  const candidates = [...new Set([...(TEXTURE_CANDIDATES[key] || []), key, base])].map((s) => s.replace(/[^a-z0-9_]/g, "_"));
  return { key, color, candidates };
}

function javaFacing(props) {
  return FACING.has(props.facing) ? props.facing : null;
}

function facingToBedrockStairs(facing) {
  return { north: 3, south: 2, east: 0, west: 1 }[facing] ?? 0;
}

function facingToBedrockTrapdoor(facing) {
  return { west: 0, east: 1, north: 2, south: 3 }[facing] ?? 0;
}

function stairFacingFromBedrock(v) {
  return ({ 0: "east", 1: "west", 2: "south", 3: "north" })[Number(v)] || "east";
}

function trapdoorFacingFromBedrock(v) {
  return ({ 0: "west", 1: "east", 2: "north", 3: "south" })[Number(v)] || "west";
}

function shapeFromJava(base, props) {
  if (base.endsWith("_stairs")) {
    return { kind: "stairs", facing: javaFacing(props) || "north", half: props.half === "top" ? "top" : "bottom", shape: ["straight", "inner_left", "inner_right", "outer_left", "outer_right"].includes(props.shape) ? props.shape : "straight" };
  }
  if (base.endsWith("_slab")) {
    if (props.type === "double") return { kind: "cube" };
    return { kind: "slab", half: props.type === "top" ? "top" : "bottom" };
  }
  if (base.endsWith("_door")) {
    return { kind: "door", facing: javaFacing(props) || "north", open: props.open === true || props.open === "true", hinge: props.hinge === "right" ? "right" : "left", half: props.half === "upper" ? "top" : "bottom" };
  }
  if (base.endsWith("_trapdoor")) {
    return { kind: "trapdoor", facing: javaFacing(props) || "north", open: props.open === true || props.open === "true", half: props.half === "top" ? "top" : "bottom" };
  }
  if (base.endsWith("_fence") || base.endsWith("_fence_gate")) return { kind: "fence", facing: javaFacing(props) || null };
  if (base.endsWith("_wall") && !base.endsWith("_wall_sign") && !base.endsWith("_wall_banner") && !base.endsWith("_wall_torch") && !base.endsWith("_wall_skull") && !base.endsWith("_wall_head")) return { kind: "wall" };
  if (base.endsWith("_pane") || base === "iron_bars" || base.endsWith("_bars")) return { kind: "pane" };
  if (base.endsWith("_carpet") || base === "moss_carpet") return { kind: "carpet" };
  if (base.endsWith("_pressure_plate")) return { kind: "pressure_plate" };
  if (base.endsWith("_button")) return { kind: "button", facing: javaFacing(props) || null };
  if (base.endsWith("_sign")) return { kind: "sign", facing: javaFacing(props) || null };
  if (base === "snow") {
    const layers = Math.max(1, Math.min(8, Number(props.layers) || 1));
    return { kind: layers >= 8 ? "cube" : "slab", half: "bottom", height: layers / 8 };
  }
  if (base === "chain") return { kind: "chain", axis: ["x", "y", "z"].includes(props.axis) ? props.axis : "y" };
  if (base === "end_rod") return { kind: "rod", facing: ["up", "down", "north", "south", "east", "west"].includes(props.facing) ? props.facing : "up" };
  if (base === "lantern" || base === "soul_lantern") return { kind: "lantern", hanging: toBool(props.hanging) };
  if (base === "nether_portal") return { kind: "portal", axis: props.axis === "x" ? "x" : "z" };
  if (base === "torch" || base === "redstone_torch") return { kind: "torch", facing: "up" };
  if (base.endsWith("_torch")) return { kind: "torch", facing: javaFacing(props) || "north", wall: true };
  if (base === "ladder" || base === "vine" || base.endsWith("_vines")) return { kind: "pane" };
  if (base.endsWith("_bed")) return { kind: "slab", half: "bottom", height: 0.5625 };
  if (base === "flower_pot" || base === "brewing_stand" || base === "cauldron" || base === "composter") return { kind: "slab", half: "bottom", height: 0.875 };
  return { kind: "cube" };
}

function normalizeStateValue(v) {
  if (v && typeof v === "object" && typeof v.value !== "undefined") return normalizeStateValue(v.value);
  return v;
}

function normalizeStates(states) {
  const out = {};
  if (!states || typeof states !== "object") return out;
  for (const [k, raw] of Object.entries(states)) {
    let v = normalizeStateValue(raw);
    if (typeof v === "boolean") v = v ? 1 : 0;
    // Bedrock NBT often stores boolean block states as byte 0/1 and enums as names.
    out[k] = v;
  }
  return out;
}

function toBool(v) {
  return v === true || v === 1 || v === "true" || v === "1";
}

function javaBedrockName(base) {
  if (JAVA_ALIASES[base]) return JAVA_ALIASES[base];
  return base;
}

function mapJava(name, rawStates) {
  const ns = namespaceOf(name);
  const base = stripNamespace(name);
  const props = normalizeStates(rawStates);
  if (ns !== "minecraft") {
    return placeholder(name, rawStates, "Modded namespace cannot be mapped to a vanilla Bedrock block");
  }
  const javaWaterSource = base === "water" && (props.level === undefined || Number(props.level) === 0);
  if (SKIP_JAVA.has(base) && !javaWaterSource) {
    return { sourceName: name, sourceStates: rawStates, skip: true, reason: base.includes("water") || base.includes("lava") || base === "bubble_column" ? "Fluids are not rendered by the preview" : "Invisible or non-building block" };
  }
  let bedrockName = `minecraft:${javaBedrockName(base)}`;
  let bedrockStates = {};
  let targetBase = javaBedrockName(base);
  const isDoor = base.endsWith("_door");
  const isTrapdoor = base.endsWith("_trapdoor");
  const isSlab = base.endsWith("_slab") && !base.endsWith("_double_slab");
  const isStairs = base.endsWith("_stairs");

  if (isSlab) {
    if (props.type === "double") {
      targetBase = `${base.slice(0, -5)}_double_slab`;
      bedrockName = `minecraft:${targetBase}`;
    } else {
      bedrockStates["minecraft:vertical_half"] = props.type === "top" ? "top" : "bottom";
    }
  } else if (isStairs) {
    const facing = javaFacing(props) || "north";
    bedrockStates.upside_down_bit = props.half === "top" ? 1 : 0;
    bedrockStates.weirdo_direction = facingToBedrockStairs(facing);
    if (props.shape && props.shape !== "straight") bedrockStates["minecraft:corner"] = props.shape;
  } else if (isDoor) {
    bedrockStates["minecraft:cardinal_direction"] = javaFacing(props) || "north";
    bedrockStates.open_bit = toBool(props.open) ? 1 : 0;
    bedrockStates.upper_block_bit = props.half === "upper" ? 1 : 0;
    bedrockStates.door_hinge_bit = props.hinge === "right" ? 1 : 0;
  } else if (isTrapdoor) {
    bedrockStates.direction = facingToBedrockTrapdoor(javaFacing(props) || "north");
    bedrockStates.open_bit = toBool(props.open) ? 1 : 0;
    bedrockStates.upside_down_bit = props.half === "top" ? 1 : 0;
  } else if ((base.endsWith("_log") || base.endsWith("_wood") || base === "log" || base === "wood" || base === "bamboo_block") && typeof props.axis === "string") {
    bedrockStates.pillar_axis = props.axis;
  } else if (base === "water") {
    bedrockStates.liquid_depth = 0;
  }

  // A small explicit set can be identified as exact for the render-irrelevant states we consume.
  // Everything else that uses a name-preserving heuristic is deliberately marked approximate.
  let kind = "approximate";
  const notes = [];
  if (["stone", "dirt", "cobblestone", "sand", "gravel", "glass", "oak_planks", "bricks", "gold_block", "iron_block"].includes(base)) kind = "exact";
  if (isSlab || isStairs || isDoor || isTrapdoor) {
    kind = "approximate";
    notes.push("Shape and orientation are modeled; unsupported sub-states (for example waterlogging, stair corner shape) are omitted");
  }
  if (base.endsWith("_fence") || base.endsWith("_wall") || base.endsWith("_pane") || base === "iron_bars") {
    notes.push("Connection states are not rendered; a representative center shape is shown");
  }
  return {
    sourceName: name, sourceStates: rawStates, skip: false,
    bedrock: { name: bedrockName, states: bedrockStates },
    mapping: { kind, note: notes.join("; ") || "Vanilla name-preserving mapping; verify unusual/new blocks against the installed game" },
    shape: shapeFromJava(base, props),
    tile: tileFor(base, props)
  };
}

function shapeFromBedrock(base, s) {
  if (base.startsWith("double_") || base.endsWith("_double_slab")) return { kind: "cube" };
  if (base.endsWith("_stairs")) {
    return { kind: "stairs", facing: stairFacingFromBedrock(s.weirdo_direction ?? 0), half: toBool(s.upside_down_bit) ? "top" : "bottom", shape: typeof (s["minecraft:corner"] ?? s.corner) === "string" ? (s["minecraft:corner"] ?? s.corner) : "straight" };
  }
  if (base.endsWith("_slab") || /^stone_block_slab[1-4]?$/.test(base)) {
    return { kind: "slab", half: toBool(s.top_slot_bit) || s["minecraft:vertical_half"] === "top" || s["vertical_half"] === "top" ? "top" : "bottom" };
  }
  if (base.endsWith("_door")) {
    const f = typeof s["minecraft:cardinal_direction"] === "string" ? s["minecraft:cardinal_direction"] : typeof s.cardinal_direction === "string" ? s.cardinal_direction : "north";
    return { kind: "door", facing: FACING.has(f) ? f : "north", open: toBool(s.open_bit), hinge: toBool(s.door_hinge_bit) ? "right" : "left", half: toBool(s.upper_block_bit) ? "top" : "bottom" };
  }
  if (base==="trapdoor" || base.endsWith("_trapdoor")) {
    return { kind: "trapdoor", facing: s["minecraft:cardinal_direction"] || trapdoorFacingFromBedrock(s.direction ?? 0), open: toBool(s.open_bit), half: toBool(s.upside_down_bit) ? "top" : "bottom" };
  }
  if (base.endsWith("_fence") || base.endsWith("_fence_gate")) return { kind: "fence", facing: FACING.has(s["minecraft:cardinal_direction"]) ? s["minecraft:cardinal_direction"] : null };
  if (base.endsWith("_wall") && !base.endsWith("_wall_sign") && !base.endsWith("_wall_banner") && !base.endsWith("_wall_torch")) return { kind: "wall" };
  if (base.endsWith("_pane") || base === "iron_bars") return { kind: "pane" };
  if (base.endsWith("_carpet")) return { kind: "carpet" };
  if (base.endsWith("_pressure_plate")) return { kind: "pressure_plate" };
  if (base.endsWith("_button")) return { kind: "button", facing: null };
  if (base.endsWith("_sign")) return { kind: "sign", facing: null };
  if (base === "snow_layer") {
    const layers = Math.max(1, Math.min(8, Number(s.height ?? s.layers ?? 1) || 1));
    return layers >= 8 ? { kind: "cube" } : { kind: "slab", half: "bottom", height: layers / 8 };
  }
  if (base === "chain") return { kind: "chain", axis: ["x", "y", "z"].includes(s.pillar_axis ?? s.axis) ? (s.pillar_axis ?? s.axis) : "y" };
  if (base === "end_rod") return { kind: "rod", facing: FACING.has(s.facing_direction) ? s.facing_direction : "up" };
  if (base === "lantern" || base === "soul_lantern") return { kind: "lantern", hanging: toBool(s.hanging) };
  if (base === "nether_portal" || base === "portal") return { kind: "portal", axis: s.portal_axis === "x" || s.axis === "x" ? "x" : "z" };
  if (base.endsWith("_torch")) return { kind: "torch", ...(base === "wall_torch" || base === "redstone_wall_torch" ? { wall: true, facing: FACING.has(s.torch_facing_direction) ? s.torch_facing_direction : "north" } : { facing: "up" }) };
  return { kind: "cube" };
}

function mapBedrock(name, rawStates) {
  const ns = namespaceOf(name);
  const base = stripNamespace(name);
  const states = normalizeStates(rawStates);
  if (ns !== "minecraft") return placeholder(name, rawStates, "Custom namespace has no render recipe");
  if (base === "air" || base === "structure_void" || base === "barrier" || base === "light_block" || base === "light") {
    return { sourceName: name, sourceStates: rawStates, skip: true, reason: "Invisible or non-building block" };
  }
  return {
    sourceName: name, sourceStates: rawStates, skip: false,
    bedrock: { name, states },
    mapping: { kind: "native", note: "Native Bedrock palette entry; shape is derived from its block states" },
    shape: shapeFromBedrock(base, states),
    tile: tileFor(base, states)
  };
}

function placeholder(name, states, note) {
  return {
    sourceName: name, sourceStates: states, skip: false,
    bedrock: null,
    mapping: { kind: "placeholder", note },
    shape: { kind: "cube" },
    tile: { key: "__placeholder", color: "#c83cc8", candidates: [], placeholder: true }
  };
}

export function mapBlock(format, name, states) {
  if (format === "java" || format === "litematic") return mapJava(name, states);
  if (format === "mcstructure") return mapBedrock(name, states);
  fail("BAD_FORMAT", `Unknown structure format ${format}`);
}

export function paletteKey(name, states) {
  const norm = {};
  for (const key of Object.keys(states || {}).sort()) {
    const raw = normalizeStateValue(states[key]);
    norm[key] = typeof raw === "bigint" ? raw.toString() : raw;
  }
  return `${name}|${JSON.stringify(norm)}`;
}

export function javaRegistryName(base) {
  return `minecraft:${base}`;
}

export const MAPPING_META = Object.freeze({
  woods: WOODS,
  colors: [...COLORS],
  notes: [
    "Java mappings are display semantics, not a command generator.",
    "Approximate mappings are reported separately and never silently promoted to exact."
  ]
});
