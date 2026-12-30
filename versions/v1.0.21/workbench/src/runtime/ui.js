import {
  CustomForm, ObservableBoolean, ObservableNumber, ObservableString
} from "@minecraft/server-ui";
import { DisplaySlotId, ObjectiveSortOrder } from "@minecraft/server";
import { layerCount, followMoveTarget } from "./pure.js";

/**
 * Wooden-stick projection console implemented with DDUI CustomForm.
 * One form stays open while buttons mutate reactive labels/toggles/visibility.
 * Every mutation still goes through the command layer (same permissions/save rules).
 */
export function installProjectionUi(bridge) {
  const { world, system, getState, getCatalog, actorFrom, isAdmin, canManage, execute, log, pickProjectedBlock } = bridge;
  const active = new Map();
  const stickHeld = new Map();
  // Interactive "follow player" move sessions, keyed by player entity id.
  const moveSessions = new Map();
  // Last confirmed follow move per projection; enables one-click undo.
  const lastMoves = new Map();
  const COLOR_KEYS = ["cyan", "blue", "green", "gold", "orange", "red", "magenta", "white"];
  const COLOR_LABELS = ["青色", "蓝色", "绿色", "金色", "橙色", "红色", "品红", "白（原色）"];
  const OPACITIES = ["25", "40", "60", "80"];
  const FUTURES = ["ghost", "hidden"];
  const MAX_SLOTS = 16;
  const PAGE_TITLES = {
    main: "选择投影", help: "帮助", place: "新建投影", detail: "投影操作",
    location: "位置与变换", display: "显示与分层", appearance: "样式与外观",
    manage: "投影管理", more: "更多设置", move: "输入坐标移动", rotate: "旋转与镜像", modes: "模式与层", range: "显示范围",
    anchor: "本地锚点", style: "样式与透明度", visibility: "显隐与边界",
    budget: "距离与预算", actors: "实体诊断", remove: "删除确认"
  };

  function errorText(err) { return err && err.message ? err.message : String(err); }
  function actorFor(player) { return actorFrom({ sourceEntity: player }); }
  function talk(player, text, color = "§b") { try { player.sendMessage(`${color}[LM]§r ${text}`); } catch { /* player left */ } }
  function logError(context, err) {
    log(`UI_ERROR ${context}: ${err && err.stack ? err.stack : errorText(err)}`);
  }
  function projection(id) { return getState().projections[id]; }
  function structOf(p) { return p ? getCatalog().structures[p.structure] : null; }
  function short(p) {
    const s = structOf(p);
    const mode = p.mode === "full" ? "全部" : p.mode === "layer" ? `第${p.current}层` : p.mode === "range" ? "范围" : "渐进";
    return `${p.id} · ${s ? (s.displayName || s.name) : "结构缺失"} · ${mode}${p.hidden ? " · 隐藏" : ""}`;
  }
  function colorName(key) {
    const i = COLOR_KEYS.indexOf(key);
    return i >= 0 ? COLOR_LABELS[i] : String(key);
  }
  function modeName(p) {
    if (p.mode === "full") return "全部渲染";
    if (p.mode === "layer") return `按层渲染（第${p.current}层）`;
    if (p.mode === "range") return `范围渲染（${p.range[0]}～${p.range[1]}层）`;
    return `渐进渲染（当前第${p.current}层）`;
  }
  function detailBody(p) {
    const s = structOf(p);
    return [
      `${p.id} · ${s ? (s.displayName || s.name) : "结构缺失"}${s ? ` ${s.size.join("×")}` : ""}`,
      `${modeName(p)} · ${p.hidden ? "已隐藏" : "显示中"} · 沿${String(p.axis).toUpperCase()}轴分层`,
      `位置 (${p.x}, ${p.y}, ${p.z}) · 显示距离 ${p.distance} 格 · 显示预算 ${p.maxBlocks}`,
      `主颜色：${colorName(p.style.color)} · 透明度 ${p.style.opacity}% · 边界：${p.border ? "开" : "关"}`
    ].join("\n");
  }
  function intText(value) {
    const text = String(value).trim();
    if (!/^-?\d+$/.test(text)) return NaN;
    const n = Number(text);
    return Number.isSafeInteger(n) ? n : NaN;
  }

  function openConsole(player, initial = null) {
    if (!player || !player.isValid) return;
    const actor = actorFor(player);
    const playerId = player.id;
    const existing = active.get(playerId);
    if (existing) { try { existing.refresh(); } catch { /* leaving */ } return; }

    const pageNames = Object.keys(PAGE_TITLES);
    let page = "main";
    let selectedId = null;
    const pageHistory = [];
    const pageObs = Object.fromEntries(pageNames.map((n) => [n, new ObservableBoolean(n === "main")]));
    const P = pageObs;
    const title = new ObservableString("LM 投影操作面板");
    const status = new ObservableString("请选择操作。");
    const mainInfo = new ObservableString("");
    const backDisabled = new ObservableBoolean(true);
    const undoVisible = new ObservableBoolean(false);
    const undoLabel = new ObservableString("撤销上次移动");
    const context = new ObservableString("");
    const helpInfo = new ObservableString("");
    const actorInfo = new ObservableString("");
    const slotIds = [];
    const slotLabels = [];
    const slotVisible = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      slotIds.push(null);
      slotLabels.push(new ObservableString(""));
      slotVisible.push(new ObservableBoolean(false));
    }

    // Place controls
    const pStruct = new ObservableNumber(0, { clientWritable: true });
    const pX = new ObservableString("0", { clientWritable: true });
    const pY = new ObservableString("64", { clientWritable: true });
    const pZ = new ObservableString("0", { clientWritable: true });
    const pRot = new ObservableNumber(0, { clientWritable: true });
    const pMirror = new ObservableNumber(0, { clientWritable: true });
    const pAxis = new ObservableNumber(0, { clientWritable: true });
    // Move controls
    const mX = new ObservableString("", { clientWritable: true });
    const mY = new ObservableString("", { clientWritable: true });
    const mZ = new ObservableString("", { clientWritable: true });
    // Layer / range / anchor / budget
    const layerN = new ObservableString("", { clientWritable: true });
    const rangeLo = new ObservableString("", { clientWritable: true });
    const rangeHi = new ObservableString("", { clientWritable: true });
    const rangeHint = new ObservableString("");
    const aX = new ObservableString("", { clientWritable: true });
    const aY = new ObservableString("", { clientWritable: true });
    const aZ = new ObservableString("", { clientWritable: true });
    const distance = new ObservableNumber(48, { clientWritable: true });
    const maxBlocks = new ObservableString("32768", { clientWritable: true });
    // Style controls
    const stColor = new ObservableNumber(0, { clientWritable: true });
    const stOpacity = new ObservableNumber(2, { clientWritable: true });
    const stAccent = new ObservableNumber(3, { clientWritable: true });
    const stCurrent = new ObservableNumber(3, { clientWritable: true });
    const stBuilt = new ObservableNumber(0, { clientWritable: true });
    const stFutureO = new ObservableNumber(0, { clientWritable: true });
    const stFuture = new ObservableNumber(0, { clientWritable: true });
    const stBuiltDim = new ObservableBoolean(true, { clientWritable: true });
    const stBorder = new ObservableBoolean(true, { clientWritable: true });

    function setStatus(text, isError = false) {
      try { status.setData(isError ? `§c错误：${text}` : `§a${text}`); } catch { /* form closed */ }
    }
    function guard(name, fn) {
      return () => {
        try { fn(); }
        catch (err) { logError(name, err); setStatus(errorText(err), true); talk(player, errorText(err), "§c"); }
      };
    }
    function apply(action, args, okText) {
      try {
        // UI already gives concise localized status feedback. Keep command
        // execution quiet so English backend acknowledgements do not double
        // up in chat.
        execute(actor, action, args, { quiet: true });
        if (["move", "rotate", "mirror", "anchor", "delete"].includes(action)) lastMoves.delete(selectedId);
        refresh();
        setStatus(okText || "已应用。");
        return true;
      } catch (err) {
        logError(`command ${action} ${args.join(" ")}`, err);
        setStatus(errorText(err), true);
        talk(player, errorText(err), "§c");
        return false;
      }
    }
    function syncFieldsFromProjection(p) {
      mX.setData(String(p.x)); mY.setData(String(p.y)); mZ.setData(String(p.z));
      layerN.setData(String(p.current));
      rangeLo.setData(String(p.range[0])); rangeHi.setData(String(p.range[1]));
      aX.setData(String(p.anchor[0])); aY.setData(String(p.anchor[1])); aZ.setData(String(p.anchor[2]));
      distance.setData(Math.max(4, Math.min(128, p.distance)));
      maxBlocks.setData(String(p.maxBlocks));
      stColor.setData(Math.max(0, COLOR_KEYS.indexOf(p.style.color)));
      stOpacity.setData(Math.max(0, OPACITIES.indexOf(p.style.opacity)));
      stAccent.setData(Math.max(0, COLOR_KEYS.indexOf(p.style.accent)));
      stCurrent.setData(Math.max(0, OPACITIES.indexOf(p.style.currentOpacity)));
      stBuilt.setData(Math.max(0, OPACITIES.indexOf(p.style.builtOpacity)));
      stFutureO.setData(Math.max(0, OPACITIES.indexOf(p.style.futureOpacity)));
      stFuture.setData(Math.max(0, FUTURES.indexOf(p.style.future)));
      stBuiltDim.setData(p.style.builtDim !== false);
      stBorder.setData(p.border === true);
    }
    function fillPlaceDefaults() {
      const loc = player.location || { x: 0, y: 64, z: 0 };
      pX.setData(String(Math.floor(loc.x))); pY.setData(String(Math.floor(loc.y))); pZ.setData(String(Math.floor(loc.z)));
      pRot.setData(0); pMirror.setData(0); pAxis.setData(0);
      const structures = Object.values(getCatalog().structures);
      if (!structures.length) pStruct.setData(0);
      else if (pStruct.getData() < 0 || pStruct.getData() >= structures.length) pStruct.setData(0);
    }
    function actorText(p) {
      try {
        const list = world.getDimension(p.dimension).getEntities({ type: "lm:ghost", tags: [`lm_p_${p.id}`] });
        let text = `实体数量 ${list.length}\n`;
        for (const e of list) {
          try {
            const r = e.getRotation(), l = e.location;
            text += `模型 ${e.getProperty("lm:geo")} · 贴图 ${e.getProperty("lm:tex")} · 朝向 (${r.x}, ${r.y}) · 位置 (${l.x.toFixed(2)}, ${l.y.toFixed(2)}, ${l.z.toFixed(2)})\n`;
          } catch { text += "（有一项诊断读取失败）\n"; }
        }
        if (!list.length) text += "没有加载的渲染实体：可能已隐藏、超出激活距离或区块未加载。";
        return text;
      } catch (err) { logError("actor diagnostics", err); return `读取失败：${errorText(err)}`; }
    }
  function helpBody() {
    const s = Object.values(getCatalog().structures);
      let text = `玩家：${actor.name || actor.id}（${isAdmin(actor) ? "管理员" : "普通玩家"}）\n\n`;
      text += "木棍面板\n• 使用/右键木棍打开面板；切换到木棍不会自动弹窗\n• 投影材质显示在屏幕顶部，由每位玩家独立拾取\n• 不需要作弊、管理员权限或聊天命令\n\n";
      text += "已安装结构\n" + (s.length ? s.map((x) => `• ${x.displayName || x.name}：${x.size.join("×")}${x.geometryProfile === "minimal" ? "（大型轻量模型，仅默认朝向）" : "（支持旋转/镜像）"}\n`).join("") : "• 暂无\n");
      return text;
    }
    function refresh() {
      const list = Object.values(getState().projections).filter((p) => canManage(actor, p))
        .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
      const mainVisible = page === "main";
      mainInfo.setData(`${isAdmin(actor) ? "管理员" : "玩家"} · ${list.length} 个投影`);
      for (let i = 0; i < MAX_SLOTS; i++) {
        const item = list[i];
        slotIds[i] = item ? item.id : null;
        slotLabels[i].setData(item ? short(item) : "");
        slotVisible[i].setData(mainVisible && Boolean(item));
      }
      helpInfo.setData(helpBody());
      backDisabled.setData(pageHistory.length === 0);
      const p = selectedId ? projection(selectedId) : null;
      const rangeStruct = p ? structOf(p) : null;
      if (p && rangeStruct) {
        const count = layerCount(rangeStruct, p);
        rangeHint.setData(`可填范围：0..${Math.max(0, count - 1)}（共 ${count} 层）；超出上限会自动改为 ${Math.max(0, count - 1)}。`);
      } else rangeHint.setData("");
      const lm = selectedId ? lastMoves.get(selectedId) : null;
      const canUndo = Boolean(lm && lm.ownerId === actor.id);
      undoVisible.setData(canUndo && page === "detail");
      undoLabel.setData(canUndo ? `撤销上次移动 → (${lm.before.x},${lm.before.y},${lm.before.z})` : "撤销上次移动");
      if (p) {
        context.setData(detailBody(p));
        actorInfo.setData(page === "actors" ? actorText(p) : "");
        title.setData(`LM 投影 · ${selectedId} · ${PAGE_TITLES[page]}`);
      } else {
        context.setData("");
        title.setData(`LM 投影操作面板 · ${PAGE_TITLES[page] || ""}`);
      }
    }
    function applyPage(next) {
      page = next;
      for (const name of pageNames) pageObs[name].setData(name === next);
      setStatus("");
      const p = selectedId ? projection(selectedId) : null;
      if (next === "main") selectedId = null;
      if (next === "help") helpInfo.setData(helpBody());
      if (next === "place") fillPlaceDefaults();
      if (p && ["move", "more", "modes", "range", "anchor", "style", "budget"].includes(next)) syncFieldsFromProjection(p);
      refresh();
    }
    function go(next) {
      if (next !== page) pageHistory.push({ page, selectedId });
      applyPage(next);
    }
    function goBack() {
      const previous = pageHistory.pop();
      if (!previous) { backDisabled.setData(true); return; }
      selectedId = previous.selectedId || null;
      applyPage(previous.page);
    }
    function choose(id) { selectedId = id; go("detail"); }

    const form = new CustomForm(player, title);
    // Main page
    form.label(mainInfo, { visible: P.main });
    for (let i = 0; i < MAX_SLOTS; i++) {
      form.button(slotLabels[i], guard(`choose ${i}`, () => { if (slotIds[i]) choose(slotIds[i]); }), { visible: slotVisible[i] });
    }
    form.button("＋ 新建投影", guard("open place", () => go("place")), { visible: P.main });
    form.button("帮助 / 结构列表", guard("open help", () => go("help")), { visible: P.main });

    // Help
    form.label(helpInfo, { visible: P.help });

    // Place
    form.label("选择结构并填写整数坐标。朝向/轴可在放置后的“更多设置”里调整。", { visible: P.place });
    form.dropdown("结构", pStruct, Object.values(getCatalog().structures).map((s, i) => ({ label: `${s.displayName || s.name} ${s.size.join("×")}`, value: i })), { visible: P.place });
    form.textField("坐标 X", pX, { visible: P.place });
    form.textField("坐标 Y", pY, { visible: P.place });
    form.textField("坐标 Z", pZ, { visible: P.place });
    form.button("填入当前脚下坐标", guard("place current position", () => {
      const l = player.location; pX.setData(String(Math.floor(l.x))); pY.setData(String(Math.floor(l.y))); pZ.setData(String(Math.floor(l.z)));
      setStatus("坐标已填为当前位置。");
    }), { visible: P.place });
    form.button("确认新建", guard("place", () => {
      const structures = Object.values(getCatalog().structures);
      const s = structures[pStruct.getData()];
      if (!s) { setStatus("没有可用结构。", true); return; }
      const x = intText(pX.getData()), y = intText(pY.getData()), z = intText(pZ.getData());
      if (![x, y, z].every(Number.isFinite)) { setStatus("坐标必须是整数。", true); return; }
      const rotation = 0, mirror = "none", axis = "y";
      const before = new Set(Object.keys(getState().projections));
      if (apply("place", [s.name, String(x), String(y), String(z), String(rotation), mirror, axis])) {
        const created = Object.keys(getState().projections).find((id) => !before.has(id));
        if (created) { selectedId = created; pageHistory.length = 0; pageHistory.push({ page: "main", selectedId: null }); go("detail"); }
      }
    }), { visible: P.place });

    // Detail + shared context on every projection subpage
    const contextPages = ["detail", "manage", "more", "location", "display", "appearance", "move", "rotate", "modes", "range", "anchor", "style", "visibility", "budget", "actors", "remove"];
    for (const sub of contextPages) form.label(context, { visible: P[sub] });
    form.button("跟随移动（右键确认）", guard("start follow move", () => startFollowMove(player, actor, selectedId)), { visible: P.detail });
    form.button("输入坐标移动…", guard("open move", () => go("move")), { visible: P.detail });
    form.button("全部渲染（整栋）", guard("mode full", () => apply("mode", [selectedId, "full"], "已切换为全部渲染。")), { visible: P.detail });
    form.button("按层渲染（只看当前层）", guard("mode layer", () => apply("mode", [selectedId, "layer"], "已切换为按层渲染。")), { visible: P.detail });
    form.button("下一层（层 +1）", guard("layer next", () => apply("layer", [selectedId, "next"], "已切到下一层。")), { visible: P.detail });
    form.button("上一层（层 -1）", guard("layer prev", () => apply("layer", [selectedId, "prev"], "已切到上一层。")), { visible: P.detail });
    form.button("显示 / 隐藏切换", guard("toggle hidden", () => { const p = projection(selectedId); if (!p) return; apply(p.hidden ? "show" : "hide", [selectedId], p.hidden ? "已显示。" : "已隐藏。"); }), { visible: P.detail });
    form.button(undoLabel, guard("undo last move", () => {
      const lm = selectedId ? lastMoves.get(selectedId) : null;
      if (!lm || lm.ownerId !== actor.id) { undoVisible.setData(false); setStatus("没有可撤销的移动。", true); return; }
      if (apply("move", [selectedId, String(lm.before.x), String(lm.before.y), String(lm.before.z)], "已撤销上次移动。")) {
        lastMoves.delete(selectedId);
        refresh();
      }
    }), { visible: undoVisible });
    form.button("§c管理投影 / 删除…", guard("open manage", () => go("manage")), { visible: P.detail });
    form.button("更多设置…", guard("open more", () => go("more")), { visible: P.detail });

    // Project management is a dedicated, easy-to-find secondary page instead
    // of burying the destructive action at the bottom of the long More page.
    form.label("投影管理", { visible: P.manage });
    form.label("删除只移除此投影及其实体，不会破坏世界建筑。此操作不可撤销。", { visible: P.manage });
    form.button("§c确认删除此投影", guard("delete from manage", () => {
      if (apply("delete", [selectedId], "投影已删除。")) { pageHistory.length = 0; selectedId = null; applyPage("main"); }
    }), { visible: P.manage });

    // Move
    form.label("修改世界锚点坐标；按整数格移动。", { visible: P.move });
    form.textField("X 坐标", mX, { visible: P.move });
    form.textField("Y 坐标", mY, { visible: P.move });
    form.textField("Z 坐标", mZ, { visible: P.move });
    form.button("应用移动", guard("move apply", () => {
      const x = intText(mX.getData()), y = intText(mY.getData()), z = intText(mZ.getData());
      if (![x, y, z].every(Number.isFinite)) { setStatus("坐标必须是整数。", true); return; }
      apply("move", [selectedId, String(x), String(y), String(z)], "移动已应用。");
    }), { visible: P.move });

    // More: only useful display controls. Low-frequency/unsupported advanced
    // operations remain available through scriptevent lm:cmd but are not
    // cluttering the everyday GUI.
    form.label("选层与施工进度", { visible: P.more });
    form.textField("当前层（0 起）", layerN, { visible: P.more });
    form.button("跳到该层", guard("layer set", () => {
      const n = intText(layerN.getData());
      if (!Number.isFinite(n)) { setStatus("层号必须是整数。", true); return; }
      apply("layer", [selectedId, "set", String(n)], `当前层已设为 ${n}。`);
    }), { visible: P.more });
    form.button("渐进渲染（按施工进度）", guard("mode progressive", () => apply("mode", [selectedId, "progressive"], "已切换为渐进渲染。")), { visible: P.more });

    // Range
    form.label(rangeHint, { visible: P.more });
    form.textField("范围起始层", rangeLo, { visible: P.more });
    form.textField("范围结束层", rangeHi, { visible: P.more });
    form.button("应用连续层范围", guard("range apply", () => {
      const rawLo = intText(rangeLo.getData()), rawHi = intText(rangeHi.getData());
      if (![rawLo, rawHi].every(Number.isFinite)) { setStatus("范围必须是整数。", true); return; }
      const p = projection(selectedId);
      if (!p) { setStatus("投影不存在。", true); return; }
      const struct = structOf(p);
      if (!struct) { setStatus("结构缺失。", true); return; }
      const max = Math.max(0, layerCount(struct, p) - 1);
      let lo = Math.max(0, Math.min(max, rawLo));
      let hi = Math.max(0, Math.min(max, rawHi));
      if (lo > hi) { const swap = lo; lo = hi; hi = swap; }
      const adjusted = lo !== rawLo || hi !== rawHi;
      rangeLo.setData(String(lo)); rangeHi.setData(String(hi));
      if (apply("range", [selectedId, String(lo), String(hi)], adjusted ? `已自动限制可填范围：${lo}..${hi}（最大 ${max}）。` : `范围已设为 ${lo}..${hi}。`)) {
        if (adjusted) talk(player, `范围已自动限制为 ${lo}..${hi}。`, "§e");
      }
    }), { visible: P.more });

    // Style
    form.label("样式与透明度（修改后点下方应用）", { visible: P.more });
    form.dropdown("主颜色（白=保留原材质色）", stColor, COLOR_LABELS.map((label, i) => ({ label, value: i })), { visible: P.more });
    form.dropdown("主透明度", stOpacity, OPACITIES.map((v, i) => ({ label: `${v}%`, value: i })), { visible: P.more });
    form.dropdown("当前层高亮色", stAccent, COLOR_LABELS.map((label, i) => ({ label, value: i })), { visible: P.more });
    form.dropdown("当前层透明度", stCurrent, OPACITIES.map((v, i) => ({ label: `${v}%`, value: i })), { visible: P.more });
    form.toggle("显示边界线框", stBorder, { visible: P.more });
    form.button("应用样式", guard("style apply", () => {
      const p = projection(selectedId);
      if (!p) { setStatus("投影不存在。", true); return; }
      const next = {
        color: COLOR_KEYS[stColor.getData()], opacity: OPACITIES[stOpacity.getData()],
        accent: COLOR_KEYS[stAccent.getData()], currentOpacity: OPACITIES[stCurrent.getData()],
        builtOpacity: OPACITIES[stBuilt.getData()], futureOpacity: OPACITIES[stFutureO.getData()],
        future: FUTURES[stFuture.getData()]
      };
      let changed = 0;
      for (const [key, value] of Object.entries(next)) if (String(p.style[key]) !== String(value)) { changed++; execute(actor, "style", [selectedId, key, String(value)]); }
      if (Boolean(stBuiltDim.getData()) !== Boolean(p.style.builtDim !== false)) { changed++; execute(actor, "style", [selectedId, "builtDim", String(Boolean(stBuiltDim.getData()))]); }
      if (Boolean(stBorder.getData()) !== Boolean(p.border === true)) { changed++; execute(actor, "style", [selectedId, "border", String(Boolean(stBorder.getData()))]); }
      refresh();
      setStatus(changed ? `已应用 ${changed} 项样式设置。` : "样式没有变化。");
    }), { visible: P.more });
    form.button("重新读取当前样式", guard("style reset", () => { const p = projection(selectedId); if (p) syncFieldsFromProjection(p); setStatus("已从当前投影重新读取。"); }), { visible: P.more });

    // Visibility
    form.label("以下为全局设置，影响所有观看者。", { visible: P.visibility });
    form.button("显示投影（全局）", guard("show", () => apply("show", [selectedId], "投影已显示。")), { visible: P.visibility });
    form.button("隐藏投影（全局）", guard("hide", () => apply("hide", [selectedId], "投影已隐藏。")), { visible: P.visibility });
    form.button("开启边界线框", guard("border on", () => apply("style", [selectedId, "border", "true"], "边界已开启。")), { visible: P.visibility });
    form.button("关闭边界线框", guard("border off", () => apply("style", [selectedId, "border", "false"], "边界已关闭。")), { visible: P.visibility });

    // Actors
    form.label(actorInfo, { visible: P.actors });
    form.button("刷新诊断", guard("actors refresh", () => { const p = projection(selectedId); if (p) actorInfo.setData(actorText(p)); setStatus("已刷新实体诊断。"); }), { visible: P.actors });

    // Delete
    form.label("确认后会删除投影并清理实体。", { visible: P.remove });
    form.button("确认删除", guard("delete confirm", () => { if (apply("delete", [selectedId], "投影已删除。")) { pageHistory.length = 0; selectedId = null; applyPage("main"); } }), { visible: P.remove });

    form.divider();
    form.label(status);
    // Bottom navigation group. DDUI has no custom sticky-footer API, so this is
    // the final layout row; the compact groups above keep the main p6 page short.
    const bottomActions = [
      { label: "返回上一步", onClick: guard("back", () => goBack()), options: { disabled: backDisabled } },
      { label: "返回主界面", onClick: guard("main", () => go("main")) }
    ];
    if (typeof form.multiButtonRow === "function") form.multiButtonRow(bottomActions);
    else for (const action of bottomActions) form.button(action.label, action.onClick, action.options);
    const handle = {
      form,
      refresh: guard("refresh", () => refresh()),
      close: () => { try { if (form.isShowing()) form.close(); } catch (err) { logError("close", err); } }
    };
    active.set(playerId, handle);
    if (initial && initial.id && projection(initial.id) && canManage(actor, projection(initial.id))) {
      selectedId = initial.id;
      page = initial.page || "detail";
      for (const name of pageNames) pageObs[name].setData(name === page);
      pageHistory.push({ page: "main", selectedId: null });
    }
    refresh();
    if (initial && initial.status) setStatus(initial.status);
    // DDUI forms are persistent: the same instance remains visible while the
    // callback refreshes observable labels, toggles, fields, and page visibility.
    Promise.resolve(form.show()).then((reason) => {
      if (active.get(playerId) === handle) active.delete(playerId);
      log(`UI closed player=${player.name || playerId} reason=${String(reason)}`);
    }).catch((err) => {
      if (active.get(playerId) === handle) active.delete(playerId);
      logError("show", err);
      talk(player, `操作面板打开失败：${errorText(err)}`, "§c");
    });
  }

  // Pitch only spans -90..90 degrees. At 0.2 blocks per degree a full up/down
  // look covers about +/-18 blocks, while a 5 degree tilt moves one block.
  const FOLLOW_HEIGHT_PER_DEGREE = 0.2;
  function followTargetFor(player, session) {
    const l = player.location;
    let pitch = 0;
    try { pitch = Number(player.getRotation().x) || 0; } catch { pitch = session.startPitch || 0; }
    const target = followMoveTarget(session.start, l, session.startPitch, pitch, session.before, FOLLOW_HEIGHT_PER_DEGREE);
    return { ...target, pitch };
  }

  function startFollowMove(player, actor, id) {
    const p = projection(id);
    if (!p) return;
    const l = player.location;
    let startPitch = 0;
    try { startPitch = Number(player.getRotation().x) || 0; } catch { startPitch = 0; }
    // A fresh move session replaces any older undo entry for this projection.
    lastMoves.delete(id);
    moveSessions.set(player.id, {
      id, actorId: actor.id, actor,
      start: { x: l.x, y: l.y, z: l.z },
      startPitch,
      before: { x: p.x, y: p.y, z: p.z },
      last: { x: p.x, y: p.y, z: p.z }
    });
    const current = active.get(player.id);
    if (current) { active.delete(player.id); current.close(); }
    talk(player, "跟随移动已开始：移动身体调整水平投影，抬头升高/低头降低投影高度；右键木棍确认，左键直接取消并恢复原位。", "§e");
    try { player.onScreenDisplay.setActionBar(`§e[LM 移动] ${id} · 移动调水平 · 抬头升/低头降 · 右键确认 · 左键取消`); } catch { /* optional HUD */ }
  }

  function updateFollowMoves() {
    if (!moveSessions.size) return;
    let players = [];
    try { players = world.getAllPlayers(); } catch { return; }
    for (const [playerId, session] of [...moveSessions]) {
      const player = players.find((p) => p.id === playerId);
      if (!player) {
        moveSessions.delete(playerId);
        restoreFollowMove(session, null, "玩家已离线，未确认的跟随移动已恢复原位。", false);
        continue;
      }
      const actor = actorFor(player);
      const p = projection(session.id);
      if (!p || !canManage(actor, p)) {
        moveSessions.delete(playerId);
        talk(player, "移动对象已不存在或无权管理，跟随移动结束。", "§c");
        continue;
      }
      try {
        if (player.dimension.id !== p.dimension) {
          moveSessions.delete(playerId);
          restoreFollowMove(session, player, "已切换维度，移动已取消并恢复原位。", true);
          continue;
        }
        const { dx, dz, dy, pitch, target } = followTargetFor(player, session);
        if (target.x !== session.last.x || target.y !== session.last.y || target.z !== session.last.z) {
          // quiet + transient: update live state/entities without chat spam or
          // persisting the world blob on each integer step. Confirmation writes
          // the final position once.
          const ok = execute(actor, "move", [session.id, String(target.x), String(target.y), String(target.z)], { quiet: true, persist: false });
          if (ok === false) throw new Error("实时更新未提交");
          session.last = target;
        }
        try { player.onScreenDisplay.setActionBar(`§e[LM 移动] (${target.x},${target.y},${target.z}) · 水平Δ(${dx},${dz}) · 高度ΔY ${dy >= 0 ? "+" : ""}${dy} · pitch ${pitch.toFixed(1)}° · 抬头升/低头降 · 右键确认 · 左键取消`); } catch { /* optional HUD */ }
      } catch (err) {
        logError(`follow move ${session.id}`, err);
        talk(player, `跟随移动失败：${errorText(err)}`, "§c");
        moveSessions.delete(playerId);
        restoreFollowMove(session, player, "移动失败，已尝试恢复原位。", true);
      }
    }
  }

  function restoreFollowMove(session, player, message, reopen) {
    const actor = session.actor || (player ? actorFor(player) : null);
    let restored = true;
    let resultMessage = message;
    try {
      const p = projection(session.id);
      if (p && actor && canManage(actor, p) && (p.x !== session.before.x || p.y !== session.before.y || p.z !== session.before.z)) {
        const args = [session.id, String(session.before.x), String(session.before.y), String(session.before.z)];
        restored = execute(actor, "move", args, { quiet: true }) !== false;
        if (!restored) {
          // Durable save failed: at minimum keep the live in-memory/rendered
          // position consistent with the last confirmed disk state.
          restored = execute(actor, "move", args, { quiet: true, persist: false }) !== false;
          resultMessage = `${message} 注意：磁盘保存失败，仅内存/显示已恢复。`;
        }
      }
    } catch (err) {
      restored = false;
      logError(`restore follow move ${session.id}`, err);
    }
    lastMoves.delete(session.id);
    if (player && player.isValid) {
      talk(player, resultMessage, restored ? "§e" : "§c");
      try { player.onScreenDisplay.setActionBar(restored ? `§e[LM] ${session.id} 已取消并恢复原位` : `§c[LM] ${session.id} 恢复原位失败`); } catch { /* optional HUD */ }
      if (reopen && restored) openConsole(player, { id: session.id, page: "detail", status: resultMessage });
    }
    return restored;
  }

  function confirmFollowMove(player, session) {
    moveSessions.delete(player.id);
    const p = projection(session.id);
    const actor = actorFor(player);
    if (!p || !canManage(actor, p)) { talk(player, "移动对象已不存在，已结束。", "§c"); return; }
    try {
      const { target } = followTargetFor(player, session);
      const moved = target.x !== session.before.x || target.y !== session.before.y || target.z !== session.before.z;
      if (!moved) {
        talk(player, `${session.id} 位置未改变。`);
        openConsole(player, { id: session.id, page: "detail", status: "位置未改变。" });
        return;
      }
      // Always persist on confirmation, even when the last transient preview
      // already reached the same integer target.
      if (execute(actor, "move", [session.id, String(target.x), String(target.y), String(target.z)], { quiet: true }) === false) {
        let rolledBack = false;
        try {
          rolledBack = execute(actor, "move", [session.id, String(session.before.x), String(session.before.y), String(session.before.z)], { quiet: true, persist: false }) !== false;
        } catch (rollbackErr) { logError(`rollback failed save ${session.id}`, rollbackErr); }
        talk(player, rolledBack ? "保存失败，移动未确认；已把内存预览回滚到开始前坐标。" : "保存失败，移动未确认；回滚预览也失败，请重新连接。", "§c");
        openConsole(player, { id: session.id, page: "detail", status: rolledBack ? "保存失败，已回滚到开始前坐标；未生成撤销。" : "保存失败且回滚失败，请重新连接。" });
        return;
      }
      lastMoves.set(session.id, { before: session.before, after: target, ownerId: actor.id, at: Date.now() });
      talk(player, `${session.id} 已确认移动到 (${target.x}, ${target.y}, ${target.z})。可在控制页撤销。`, "§a");
      try { player.onScreenDisplay.setActionBar(`§a[LM] ${session.id} 移动已确认 → (${target.x}, ${target.y}, ${target.z})`); } catch { /* optional HUD */ }
      openConsole(player, { id: session.id, page: "detail", status: `已移动到 (${target.x}, ${target.y}, ${target.z})。可点“撤销上次移动”。` });
    } catch (err) {
      logError(`confirm follow move ${session.id}`, err);
      talk(player, `确认移动失败：${errorText(err)}`, "§c");
      openConsole(player, { id: session.id, page: "detail", status: `确认失败：${errorText(err)}` });
    }
  }

  function cancelFollowMove(player) {
    if (!player || !player.isValid) return;
    const session = moveSessions.get(player.id);
    if (!session) return;
    moveSessions.delete(player.id);
    restoreFollowMove(session, player, "已取消移动，投影已恢复到开始跟随前的原位。", true);
  }

  function stickInHand(player) {
    try {
      const inv = player.getComponent("minecraft:inventory");
      const item = inv && inv.container ? inv.container.getItem(player.selectedSlotIndex) : undefined;
      return Boolean(item && item.typeId === "minecraft:stick");
    } catch { return false; }
  }
  // Top-right small-font HUD. Built-in title/subtitle is fixed at screen centre,
  // so a scoreboard sidebar is used for a compact upper-right projected-block
  // name. The score is only there because Bedrock requires a scored participant.
  const BLOCK_NAMES_ZH = {
    white_concrete: "白色混凝土", stone_bricks: "石砖", quartz_slab: "石英台阶", quartz_stairs: "石英楼梯", quartz_block: "石英块",
    smooth_quartz_slab: "平滑石英台阶", spruce_planks: "云杉木板", spruce_slab: "云杉木台阶", spruce_stairs: "云杉木楼梯",
    spruce_trapdoor: "云杉木活板门", spruce_fence: "云杉木栅栏", stripped_spruce_log: "去皮云杉原木",
    warped_planks: "诡异木板", warped_slab: "诡异木台阶", warped_stairs: "诡异木楼梯", warped_trapdoor: "诡异木活板门",
    warped_door: "诡异木门", warped_fence: "诡异木栅栏", warped_fence_gate: "诡异木栅栏门", stripped_warped_stem: "去皮诡异菌柄",
    dark_oak_planks: "深色橡木木板", dark_oak_stairs: "深色橡木楼梯", dark_oak_trapdoor: "深色橡木活板门",
    dark_oak_fence: "深色橡木栅栏", dark_oak_fence_gate: "深色橡木栅栏门", stripped_dark_oak_log: "去皮深色橡木原木",
    oak_trapdoor: "橡木活板门", oak_fence: "橡木栅栏", oak_leaves: "橡树树叶",
    white_stained_glass: "白色染色玻璃", brown_stained_glass: "棕色染色玻璃", glass: "玻璃", iron_bars: "铁栏杆",
    grass_block: "草方块", sand: "沙子", gold_block: "金块", polished_granite: "磨制花岗岩", obsidian: "黑曜石",
    chain: "锁链", sea_lantern: "海晶灯", glowstone: "荧石", lantern: "灯笼", torch: "火把", wall_torch: "墙上火把",
    redstone_torch: "红石火把", end_rod: "末地烛", redstone_lamp: "红石灯", redstone_wire: "红石粉", repeater: "红石中继器",
    daylight_detector: "阳光探测器", anvil: "铁砧", bell: "钟", chest: "箱子", composter: "堆肥桶", honey_block: "蜂蜜块",
    observer: "侦测器", sticky_piston: "黏性活塞", piston_head: "活塞头", stone_button: "石按钮", sea_pickle: "海泡菜",
    white_carpet: "白色地毯", cyan_carpet: "青色地毯", brown_carpet: "棕色地毯", yellow_carpet: "黄色地毯",
    rose_bush: "玫瑰丛", lilac: "丁香", peony: "牡丹", oak_leaves: "橡树树叶", vine: "藤蔓", kelp: "海带",
    kelp_plant: "海带植株", seagrass: "海草", fire_coral: "火珊瑚", horn_coral: "角珊瑚", bubble_coral: "气泡珊瑚",
    brain_coral: "脑纹珊瑚", tube_coral_fan: "管珊瑚扇", potted_blue_orchid: "蓝兰花盆栽", potted_poppy: "虞美人盆栽",
    potted_cactus: "仙人掌盆栽", cobblestone_wall: "圆石墙",
  
    oak_slab: '橡木台阶', oak_stairs: '橡木楼梯', red_concrete: '红色混凝土', deepslate_tiles: '深板岩砖', acacia_fence_gate: '金合欢木栅栏门', granite_wall: '花岗岩墙', deepslate_tile_wall: '深板岩砖墙', spruce_log: '云杉原木', jack_o_lantern: '南瓜灯', black_concrete: '黑色混凝土', gray_concrete: '灰色混凝土', oak_planks: '橡木木板', crafting_table: '工作台', dark_oak_door: '深色橡木门', dark_oak_wall_sign: '深色橡木墙上告示牌', scaffolding: '脚手架', green_concrete: '绿色混凝土', potted_red_tulip: '盆栽红色郁金香', red_wall_banner: '红色墙旗', gray_carpet: '灰色地毯', blue_orchid: '兰花', grass: '草', potted_cherry_sapling: '盆栽樱花树苗', amethyst_cluster: '紫水晶簇', stripped_oak_log: '去皮橡木原木', black_stained_glass: '黑色染色玻璃', potted_lily_of_the_valley: '盆栽铃兰', potted_allium: '盆栽绒球葱', iron_trapdoor: '铁活板门', cake: '蛋糕', oak_button: '橡木按钮', spruce_door: '云杉木门', sandstone_wall: '砂岩墙', calcite: '方解石', yellow_stained_glass: '黄色染色玻璃', light_blue_wool: '淡蓝色羊毛', white_wool: '白色羊毛', pink_concrete: '粉色混凝土', bookshelf: '书架', potted_oak_sapling: '盆栽橡树树苗', smooth_quartz: '平滑石英块', pink_bed: '粉色床', beehive: '蜂巢', stone_pressure_plate: '石质压力板', potted_oxeye_daisy: '盆栽滨菊', brewing_stand: '酿造台', shroomlight: '菌光体', deepslate_tile_slab: '深板岩砖台阶', water: '水', red_carpet: '红色地毯', cartography_table: '制图台', lectern: '讲台', cherry_stairs: '樱花木楼梯', smooth_stone_slab: '平滑石头台阶', loom: '织布机', pink_carpet: '粉色地毯', dark_oak_slab: '深色橡木台阶', chiseled_bookshelf: '雕纹书架', smithing_table: '锻造台', grindstone: '砂轮', oak_fence_gate: '橡木栅栏门', smooth_quartz_stairs: '平滑石英楼梯', spruce_fence_gate: '云杉木栅栏门', cyan_bed: '青色床', red_wool: '红色羊毛', smooth_sandstone: '平滑砂岩', smooth_sandstone_stairs: '平滑砂岩楼梯', jukebox: '唱片机', potted_dead_bush: '盆栽枯萎的灌木', birch_planks: '白桦木板', deepslate: '深板岩', red_bed: '红色床', bamboo: '竹子', azalea: '杜鹃花丛', fern: '蕨', flowering_azalea_leaves: '盛开的杜鹃花叶', tripwire: '绊线', big_dripleaf_stem: '大型垂滴叶茎', azalea_leaves: '杜鹃花叶', sugar_cane: '甘蔗', big_dripleaf: '大型垂滴叶', light_blue_wall_banner: '淡蓝色墙旗', dropper: '投掷器', polished_deepslate_slab: '磨制深板岩台阶', polished_deepslate: '磨制深板岩', acacia_fence: '金合欢木栅栏', deepslate_tile_stairs: '深板岩砖楼梯', birch_slab: '白桦木台阶', black_wool: '黑色羊毛', birch_stairs: '白桦木楼梯', birch_trapdoor: '白桦木活板门', yellow_stained_glass_pane: '黄色染色玻璃板', smooth_stone: '平滑石头', diorite_wall: '闪长岩墙', birch_fence: '白桦木栅栏'};
  let projectedObjective = null;
  // Per-player fallback when a world-global sidebar cannot represent every
  // online player's own crosshair target.
  const projectedActionLabels = new Map();
  // undefined means "not evaluated in this session". null is a real evaluated
  // result meaning no aim target; on the first pass it must clear a stale
  // scoreboard sidebar persisted by a previous server session.
  let projectedLastLabel = undefined;
  let projectedHudWarned = false;
  function projectedName(sourceId) {
    if (!sourceId) return null;
    const bare = sourceId.replace(/^minecraft:/, "").replace(/^example:/, "");
    return BLOCK_NAMES_ZH[bare] || bare.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  const projectedBarState = new Map();
  let projectedBarCleanup = false;
  function updateProjectedHud() {
    let players = [];
    try { players = world.getAllPlayers().filter((p) => p && p.isValid); } catch { return; }
    try {
      if (!projectedBarCleanup) { projectedBarCleanup = true; const old = world.scoreboard.getObjective("lm_proj_target"); if (old) world.scoreboard.removeObjective(old); }
    } catch { /* old sidebar optional */ }
    const activeIds = new Set();
    for (const p of players) {
      activeIds.add(p.id);
      let hit = null, label = "";
      try { hit = typeof pickProjectedBlock === "function" ? pickProjectedBlock(p, 32) : null; if (hit) label = hit.tileIndex < 0 ? "投影边界线框" : projectedName(hit.sourceId) || "未知投影方块"; }
      catch (err) { if (!projectedHudWarned) { projectedHudWarned = true; log(`PROJECTED_HUD_PICK_ERROR ${err && err.stack ? err.stack : err}`); } }
      const prev = projectedBarState.get(p.id), now = Date.now();
      if (prev && prev.label === label && (label === "" || now - prev.at < 1800)) continue;
      try {
        if (label) {
          // Per-player compact ActionBar; RP ui/hud_screen.json repositions it
          // from vanilla bottom-center to the top-center of the screen.
          p.onScreenDisplay.setActionBar(`§b投影方块 §r§f· ${label}`);
          if (hit && (!prev || prev.label !== label)) log(`PROJECTED_HUD_SHOW player=${p.name} label=${label} source=${hit.sourceId} distance=${hit.distance.toFixed(2)}`);
        } else if (prev && prev.label) {
          p.onScreenDisplay.setActionBar(" ");
          log(`PROJECTED_HUD_HIDE player=${p.name} previous=${prev.label}`);
        }
        projectedBarState.set(p.id, { label, at: now });
      } catch { /* player leaving */ }
    }
    for (const id of [...projectedBarState.keys()]) if (!activeIds.has(id)) projectedBarState.delete(id);
  }

  function scanSticks() {
    let players = [];
    try { players = world.getAllPlayers(); } catch { return; }
    const alive = new Set();
    for (const player of players) {
      alive.add(player.id);
      const has = stickInHand(player);
      const had = stickHeld.get(player.id) === true;
      stickHeld.set(player.id, has);
      if (moveSessions.has(player.id)) continue;
      if (!has) continue;
      try { player.onScreenDisplay.setActionBar("§b§l[LM 投影]§r 手持木棍 · 使用/右键打开操作面板"); } catch { /* optional HUD */ }
      if (!had) system.runTimeout(() => {
        try { if (player.isValid && stickInHand(player)) openConsole(player); }
        catch (err) { logError("auto open", err); }
      }, 2);
    }
    for (const id of [...stickHeld.keys()]) if (!alive.has(id)) stickHeld.delete(id);
  }
  try {
    // Right-click/use is the only way to open the console. Merely selecting
    // the stick never opens a form or writes an ActionBar prompt.
    // Projected-surface ray pick at 5 Hz; shown as a per-player top title.
    system.runInterval(updateProjectedHud, 4);
    // 10 Hz updates: smooth enough for first-person movement, half the state
    // and entity-origin writes of a per-tick full-rate move.
    system.runInterval(updateFollowMoves, 2);
    world.afterEvents.itemUse.subscribe((event) => {
      if (!event.itemStack || event.itemStack.typeId !== "minecraft:stick") return;
      system.run(() => {
        try {
          if (!event.source || !event.source.isValid) return;
          const session = moveSessions.get(event.source.id);
          if (session) { confirmFollowMove(event.source, session); return; }
          // Do not steal right-click from entity add-ons (e.g. dummy/player
          // rename menus). A wooden stick aimed at any entity is left entirely
          // to that add-on; use the stick while aiming air/blocks to open LM.
          try {
            const targeted = event.source.getEntitiesFromViewDirection({ maxDistance: 8 });
            if (targeted && targeted.length > 0) return;
          } catch { /* API shape unavailable: keep normal open behavior */ }
          openConsole(event.source);
        }
        catch (err) { logError("itemUse open", err); }
      });
    });
    // Left click = Attack (air/entity) or Mine (block). Right-click item use is
    // UseItem/Interact and never enters this branch.
    world.afterEvents.playerSwingStart.subscribe((event) => {
      const source = String(event.swingSource || "");
      if (source !== "Attack" && source !== "Mine") return;
      if (!event.player || !event.player.isValid || !moveSessions.has(event.player.id)) return;
      system.run(() => {
        try { cancelFollowMove(event.player); }
        catch (err) { logError("left click cancel", err); }
      });
    });
    // While following, a left click on a block must not damage the world.
    world.beforeEvents.playerBreakBlock.subscribe((event) => {
      try {
        if (event.player && moveSessions.has(event.player.id)) {
          event.cancel = true;
          const player = event.player;
          system.run(() => { try { cancelFollowMove(player); } catch (err) { logError("break cancel", err); } });
        }
      } catch { /* event shape mismatch: swing handler remains active */ }
    });
  } catch (err) {
    logError("event registration", err);
  }
  log("wooden-stick DDUI projection console registered (follow move enabled)");
  return { openConsole };
}
