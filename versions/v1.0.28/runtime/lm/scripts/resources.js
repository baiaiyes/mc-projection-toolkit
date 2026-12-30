export function resourceLabel(catalog, s, name) {
  const key = catalog.resourceKeys?.[s.name];
  return {rawtext:[{text:name+"  §7"+s.size.join("×")+"§r  §e"},
    key ? {translate:key} : {text:"无标识"}, {text:"§r"}]};
}
export function resourceHint(catalog) {
  const update = catalog.hot?.mode === "standard"
    ? "请重进并下载服务器资源包，仍异常请联系管理员。"
    : "请启用配套的玩家资源包，停用旧版并重进。";
  return "§l投影资源  1.0."+catalog.revision+"§r\n§a已识别§r 表示资源标识匹配。§e未识别、无标识或空白§r 时，"+update;
}
