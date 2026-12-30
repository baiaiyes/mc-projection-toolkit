import { jsonPretty } from "./util.mjs";
import { STYLE_COLORS, STYLE_OPACITIES } from "./atlas.mjs";

export function makeReport(structure, meta, atlas, options = {}) {
  const st = structure.stats;
  const warnings = [
    ...(structure.reportHints || []),
    ...(atlas?.fallbacks?.length ? [`Texture source fallback: ${atlas.fallbacks.length} tile(s) used generated swatches`] : []),
    ...(options.extraWarnings || [])
  ];
  const report = {
    schema: 1,
    name: meta.name,
    input: {
      file: meta.fileName,
      format: structure.format,
      sourceVersion: structure.sourceVersion,
      dataVersion: structure.dataVersion,
      bytes: meta.bytes,
      sha256: meta.sha256,
      parserMeta: structure.parserMeta
    },
    dimensions: structure.size,
    totals: {
      volume: st.volume,
      nonAirBlocks: st.blocks,
      skippedBlocks: st.skippedBlocks,
      paletteEntries: st.paletteEntries,
      skippedPaletteEntries: st.skippedPaletteEntries,
      tileTextures: st.tiles,
      blockEntities: structure.blockEntities.length,
      entities: structure.entities.length
    },
    mappingCountsByBlocks: st.mappingByBlocks,
    mappingCountsByPalette: st.mappingByPalette,
    mappingItems: structure.paletteReport,
    skippedPalette: structure.skippedPalette,
    blockEntities: structure.blockEntities,
    entities: structure.entities,
    geometry: {
      requestedAxes: options.axes,
      bakedAxes: options.bakedAxes || null,
      profile: options.geometryProfile || "full",
      canonicalMirrors: options.bakedAxes ? (options.geometryProfile === "minimal" ? ["none"] : ["none", "x"]) : null,
      rotationMode: options.geometryProfile === "minimal" ? "single baked orientation none_0 (rotation/mirror disabled)" : "all four rotations baked; entities stay at yaw 0",
      anchorBaking: "canonical zero anchor; runtime applies the placement anchor",
      axesThreshold: options.axesThreshold ?? null,
      fullCubeMerging: options.mergeFullCubes !== false
    },
    textures: {
      source: meta.textureSource || "generated swatches",
      baseAtlas: atlas ? { width: atlas.width, height: atlas.height, tiles: atlas.positions.length } : null,
      usedSourceFiles: atlas?.usedSources || [],
      fallbacks: atlas?.fallbacks || [],
      finiteStyles: {
        colors: STYLE_COLORS.map((c) => c.name),
        opacities: STYLE_OPACITIES.map((o) => o.key),
        texturesPerStructure: STYLE_COLORS.length * STYLE_OPACITIES.length
      }
    },
    limits: options.limits || null,
    warnings,
    notes: [
      "This is a non-solid display preview. It never writes blocks to the world.",
      "Java mappings are version-marked and not exact for every block or property.",
      "Block entities are recorded by position and type only; their NBT and behavior are intentionally omitted.",
      "Entities in the source structure are reported but not rendered."
    ]
  };
  return report;
}

export function reportMarkdown(report) {
  const t = report.totals;
  const lines = [];
  lines.push(`# Conversion report: ${report.name}`, "");
  lines.push(`- Input: \`${report.input.file}\``);
  lines.push(`- Format: **${report.input.format}** (${report.input.sourceVersion})`);
  lines.push(`- SHA-256: \`${report.input.sha256}\``);
  lines.push(`- Dimensions: **${report.dimensions.join(" × ")}**`);
  lines.push(`- Volume: ${t.volume}; non-air cells: **${t.nonAirBlocks}**; skipped cells: ${t.skippedBlocks}`);
  lines.push(`- Palette entries: ${t.paletteEntries}; texture tiles: ${t.tileTextures}`);
  lines.push(`- Block entities: ${t.blockEntities}; source entities: ${t.entities} (supported carts use static geometry)`);
  lines.push(`- Baked axes: ${report.geometry.bakedAxes ? report.geometry.bakedAxes.join(", ") : "not built yet"}`);
  lines.push("", "## Mapping summary", "");
  lines.push("| Mapping | Palette entries | Blocks |", "|---|---:|---:|");
  for (const kind of ["exact", "approximate", "native", "placeholder", "skipped"]) {
    lines.push(`| ${kind} | ${report.mappingCountsByPalette[kind] || 0} | ${report.mappingCountsByBlocks[kind] || 0} |`);
  }
  lines.push("", "## Palette mapping", "");
  lines.push("| Source | Bedrock target | Kind | Shape | Note |", "|---|---|---|---|---|");
  const esc = (s) => String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
  for (const item of report.mappingItems) {
    const src = `${item.source.name} ${JSON.stringify(item.source.states)}`;
    const target = item.bedrock ? `${item.bedrock.name} ${JSON.stringify(item.bedrock.states)}` : "—";
    lines.push(`| ${esc(src)} | ${esc(target)} | ${item.mapping.kind} | ${esc(item.shape.kind)} | ${esc(item.mapping.note)} |`);
  }
  if (report.skippedPalette.length) {
    lines.push("", "## Skipped palette entries", "");
    for (const s of report.skippedPalette) lines.push(`- ${s.sourceName} (${s.blocks} cells): ${s.reason}`);
  }
  if (report.warnings.length) {
    lines.push("", "## Warnings", "");
    for (const w of report.warnings) lines.push(`- ${w}`);
  }
  lines.push("", "## Notes", "");
  for (const n of report.notes) lines.push(`- ${n}`);
  lines.push("");
  return lines.join("\n");
}

export function reportJson(report) {
  return jsonPretty(report);
}
