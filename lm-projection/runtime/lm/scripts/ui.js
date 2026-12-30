import {resourceLabel,resourceHint} from "./resources.js";
import {
  CustomForm,
  ObservableBoolean,
  ObservableNumber,
  ObservableString,
} from "@minecraft/server-ui";
import { COLORS, OPACITIES, layerCount, followMoveTarget, northEastTop, placementGeometry } from "./pure.js";
import { installHud, POSITIONS, readPosition, writePosition } from "./hud.js";

const pages = {
  printer:"安全打印机",
  main: "投影列表",
  place: "新建投影",
  hud: "准星提示",
  help: "使用帮助",
  detail: "投影操作",
  layers: "分层显示",
  range: "连续层范围",
  axis: "分层方向",
  adjust: "核心坐标微调",
  move: "原锚点移动",
  style: "颜色与边界",
  remove: "确认删除",
};
const colors = ["青色", "蓝色", "绿色", "金色", "橙色", "红色", "品红", "白色"];
const axisNames = ["X 轴", "Y 轴", "Z 轴"];
const axes = ["x", "y", "z"];
const posArgs = (p) => [String(p.x), String(p.y), String(p.z)];
const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
const number = (value) => {
  const str = String(value).trim();
  if (!/^-?\d+$/.test(str) || !Number.isSafeInteger(Number(str)))
    throw Error("请输入整数。");
  return Number(str);
};
const displayName = (s) =>
  s?.name === "star_rail_express" && (!s.displayName || s.displayName === s.name)
    ? "星穹列车"
    : s?.displayName || s?.name || "未安装结构";
const labelMode = (p) =>
  ({
    full: "全景",
    layer: "单层 " + p.current,
    range: p.range[0] + "–" + p.range[1] + " 层",
    progressive: "渐进 " + p.current,
  })[p.mode];
const shortError = (err) => {
  const msg = String(err?.message || err);
  const known = {
    LIMIT: "已达到投影数量上限，请先删除不用的投影。",
    BAD_COORDINATE: "坐标超出支持范围。",
    FORBIDDEN: "你没有此投影的操作权限。",
    PREVIEW_BUSY: "有人正在移动这个投影，请稍后再试。",
    NOT_FOUND: "投影已不存在，请返回列表。",
    BAD_LAYER: "层号超出范围，请查看可选层号。",
    MISSING_STRUCTURE: "缺少结构，无法载入此投影。",
  };
  return known[msg.split(":")[0]] || msg.slice(0, 100);
};

export function installProjectionUi(bridge) {
  const {
    world,
    system,
    getState,
    getCatalog,
    actorFrom,
    canManage,
    execute,
    log,
  } = bridge;
  const active = new Map();
  const formGuard = "weaponinspect:external_form";
  const handoff = "weaponinspect:handoff";
  const waitUi = (ticks) =>
    new Promise((resolve) => system.runTimeout(resolve, ticks));
  async function acquireUi(player) {
    if (
      !player.isValid ||
      player.hasTag(formGuard) ||
      player.hasTag(handoff) ||
      player.hasTag("weaponinspect:menu_open")
    )
      return false;
    if (!player.addTag(handoff)) return false;
    try {
      for (let attempt = 0; attempt < 13; attempt++) {
        await waitUi(2);
        if (
          !player.isValid ||
          player.hasTag(formGuard) ||
          player.hasTag("weaponinspect:menu_open")
        )
          return false;
        if (!player.hasTag("weaponinspect:hud_open"))
          return player.addTag(formGuard);
      }
      player.sendMessage("界面仍在切换，请稍后再试。");
      return false;
    } finally {
      if (player.isValid) player.removeTag(handoff);
    }
  }
  async function showWhenReady(player, show, valid) {
    for (let i = 0; i < 4; i++) {
      if (!player.isValid || !valid()) return;
      const result = await show();
      if (result !== "UserBusy" && result?.cancelationReason !== "UserBusy")
        return result;
      if (i < 3) await waitUi(3);
    }
    if (player.isValid) player.sendMessage("请先关闭其他界面再试。");
  }

  const moves = new Map(),
    undo = new Map(),
    pending = new Set();
  let moveSerial = 0;
  const actorFor = (p) => actorFrom({ sourceEntity: p });
  const projections = () => getState()?.projections || {};
  const structure = (p) => getCatalog().structures[p.structure];
  const msg = (p, text) => {
    if (p?.isValid) p.sendMessage("§b[投影] §r" + text);
  };
  const held = (p) =>
    p
      .getComponent("minecraft:inventory")
      ?.container?.getItem(p.selectedSlotIndex)?.typeId === "minecraft:stick";
  const choices = (names) => names.map((label, value) => ({ label, value }));
  const bool = (v = false, w = false) =>
    new ObservableBoolean(v, { clientWritable: w });
  const str = (v = "", w = false) =>
    new ObservableString(v, { clientWritable: w });
  const num = () => new ObservableNumber(0, { clientWritable: true });
  world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
    if (initialSpawn)
      for (const tag of [
        formGuard,
        handoff,
        "weaponinspect:hud_open",
        "weaponinspect:menu_open",
      ])
        if (player.hasTag(tag)) player.removeTag(tag);
  });
  installHud(bridge, moves);

  function openConsole(player, initial = null) {
    if (!player?.isValid || moves.has(player.id)) return;
    const id = player.id;
    if (active.has(id)) return;
    if (!getState()) return msg(player, "投影正在载入，请稍后再试。");
    const forms = Object.fromEntries(
      Object.keys(pages).map((key) => [key, bool()]),
    );
    const title = str("LM 投影"),
      summary = str(),
      status = str(),
      statusVisible = bool();
    const form = new CustomForm(player, title);
    const structures = Object.values(getCatalog().structures);
    const slots = Array.from({ length: 5 }, () => ({
      label: str(),
      visible: bool(),
      id: null,
    }));
    const pageInfo = str(),
      pageNav = bool(),
      noPrev = bool(),
      noNext = bool();
    const subNav = bool(),
      deepNav = bool(),
      simpleNav = bool(),
      hideText = str(),
      undoVisible = bool(),
      detailText = str();
    const posText = str(),

      chosenStruct = num(),
      selectedAxis = num();
    const layerText = str(),
      layerN = str("", true),
      lo = str("", true),
      hi = str("", true);
    const fields = () => [str("", true), str("", true), str("", true)];
    const createXYZ = fields(),
      moveXYZ = fields();
    const fineXYZ=fields(),fineStep=num(),fineInfo=str();
    let fineSnapshot="";
    const pose=p=>JSON.stringify([p.id,p.structure,p.dimension,p.x,p.y,p.z,p.anchor,p.mirror,p.rotation]);
    const coordText=q=>"X "+q.x+"   Y "+q.y+"   Z "+q.z;
    function refreshFine(p){
      const core=northEastTop(p,structure(p));
      fineSnapshot=pose(p);fillXYZ(fineXYZ,core);
      fineInfo.setData("§l东北上角 §r§b"+coordText(core)+"§r\n外框顶层最东、最北的一格，可为空气。按世界方向移动整座投影。");
    }
    const stColor = num(),
      stAlpha = num(),
      stAccent = num(),
      stCurrent = num(),
      border = bool(false, true);
    const showStatus = (text = "", err = false) => {
      status.setData((err ? "§c" : "§a") + text);
      statusVisible.setData(Boolean(text));
    };
    let page = "main",
      selected = null,
      index = 0,
      styleBefore,
      handle;
    const printText=str(),printMode=num(),printRadius=num(),printRate=num();
    const current = () => {
      const p = projections()[selected];
      if (!p || !canManage(actorFor(player), p))
        throw Error("NOT_FOUND: " + selected);
      return p;
    };
    function showList() {
      const actor = actorFor(player);
      const list = Object.values(projections())
        .filter((p) => canManage(actor, p))
        .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
      const count = Math.max(1, Math.ceil(list.length / slots.length));
      index = Math.max(0, Math.min(index, count - 1));
      pageInfo.setData(
        list.length
          ? "§l投影  §r§7" +
              list.length +
              " 个" +
              (count > 1
                ? "    ·    " + (index + 1) + " / " + count + " 页"
                : "")
          : "还没有投影，点击「新建投影」开始。",
      );
      pageNav.setData(count > 1);
      noPrev.setData(index === 0);
      noNext.setData(index === count - 1);
      slots.forEach((slot, i) => {
        const p = list[index * slots.length + i];
        slot.id = p?.id;
        slot.label.setData(
          p
            ? p.id +
                "  " +
                displayName(structure(p)) +
                "  ·  " +
                (p.hidden ? "§8隐藏" : labelMode(p))
            : "",
        );
        slot.visible.setData(!!p);
      });
    }
    const fillXYZ = (obs, p) =>
      obs.forEach((o, i) => o.setData(String(Math.floor(p["xyz"[i]]))));
    const readXYZ = (obs) => obs.map((o) => String(number(o.getData())));
    function syncStyle(p) {
      styleBefore = {
        color: p.style.color,
        opacity: p.style.opacity,
        accent: p.style.accent,
        currentOpacity: p.style.currentOpacity,
        border: !!p.border,
      };
      for (const [ref, items, key] of [
        [stColor, COLORS, "color"],
        [stAlpha, OPACITIES, "opacity"],
        [stAccent, COLORS, "accent"],
        [stCurrent, OPACITIES, "currentOpacity"],
      ])
        ref.setData(Math.max(0, items.indexOf(styleBefore[key])));
      border.setData(styleBefore.border);
    }
    function refreshDetail(p) {
      const model = structure(p);
      const bounds=model?placementGeometry(p,model):null;
      const dims = bounds?.size.join(" × ") || "";
      summary.setData(
        "§l" +
          displayName(model) +
          "§r  §7" +
          dims +
          "\n§r" +
          (model?"东北上角  "+coordText(northEastTop(p,model)):"原锚点  "+coordText(p)) +
          "   ·   " +
          (p.hidden ? "§8已隐藏" : "§2显示中"),
      );
      detailText.setData(
        "显示方式  " +
          labelMode(p) +
          "    ·    " +
          p.axis.toUpperCase() +
          " 轴    ·    " +
          p.rotation +
          "°  ·  原锚点 "+coordText(p),
      );
      hideText.setData(p.hidden ? "显示投影" : "隐藏投影");
      const last = undo.get(p.id);
      undoVisible.setData(
        ["detail","adjust"].includes(page) && last?.owner === id && same(p, last.after) && (!last.pose||last.pose===pose(p)),
      );
    }
    function navigate(next, notice = "", bad = false) {
      const needsItem = ["adjust","printer",
        "detail",
        "move",
        "layers",
        "range",
        "axis",
        "style",
        "remove",
      ].includes(next);
      const p = needsItem ? projections()[selected] : null;
      if (needsItem && (!p || !canManage(actorFor(player), p)))
        return navigate("main", "投影已移除或权限已变化。", true);
      page = next;
      if (!needsItem) selected = null;
      if (page === "main") showList();
      else {
        pageNav.setData(false);
        for (const s of slots) s.visible.setData(false);
      }
      if (p) refreshDetail(p); else undoVisible.setData(false);
      if(page==="adjust")refreshFine(p);
      if(page==="printer")printText.setData(bridge.printer.status(player,p));
      if (page === "hud") {
        const n = readPosition(player);

        posText.setData(
          "当前  §l" +
            POSITIONS[n] +
            "§r\n只更改你的准星提示，TPS 保持在快捷栏上方。",
        );
      }
      if (page === "place") fillXYZ(createXYZ, player.location);
      if (page === "move") fillXYZ(moveXYZ, p);
      if (["layers", "axis", "range"].includes(page)) {
        const model = structure(p);
        if (!model) return navigate("detail", "缺少结构，无法分层。", true);
        selectedAxis.setData(axes.indexOf(p.axis));
        layerN.setData(String(p.current));
        lo.setData(String(p.range[0]));
        hi.setData(String(p.range[1]));
        layerText.setData(
          p.axis.toUpperCase() +
            " 轴  ·  可用层号 0–" +
            (layerCount(model, p) - 1) +
            "  ·  当前 " +
            p.current,
        );
      }
      if (page === "style") syncStyle(p);
      for (const key of Object.keys(forms)) forms[key].setData(key === page);
      subNav.setData(page !== "main");
      deepNav.setData(needsItem && page !== "detail");
      simpleNav.setData((!needsItem && page !== "main") || page === "detail");
      title.setData((p ? p.id + "  ·  " : "LM  ·  ") + pages[page]);
      showStatus(notice, bad);
    }
    function run(action, args, options = {}) {
      if (
        execute(actorFor(player), action, args, { quiet: true, ...options }) ===
        false
      )
        throw Error("保存失败，未应用本次更改。");
      if (["move", "delete","rotate","mirror","anchor","core","nudge"].includes(action)) undo.delete(args[0]);
    }
    function guard(expected, fn) {
      return () => {
        if (
          !player.isValid ||
          active.get(id) !== handle ||
          (expected && page !== expected)
        )
          return;
        try {
          if (selected && !projections()[selected])
            return navigate("main", "投影已被移除。", true);
          fn();
        } catch (err) {
          showStatus(shortError(err), true);
          if (err instanceof TypeError || err instanceof ReferenceError)
            log("UI " + page + " " + String(err));
        }
      };
    }
    function btn(where, label, fn, visible = forms[where]) {
      form.button(label, guard(where, fn), { visible });
    }
    function row(where, items, visible = forms[where]) {
      const buttons = items.map(([label, fn, disabled]) => ({
        label,
        onClick: guard(where, fn),
        options: disabled ? { disabled } : {},
      }));
      if (typeof form.multiButtonRow === "function")
        form.multiButtonRow(buttons, { visible });
      else
        for (const b of buttons)
          form.button(b.label, b.onClick, { ...b.options, visible });
    }
    const label = (where, text) => form.label(text, { visible: forms[where] });
    const coords = (where, refs) =>
      refs.forEach((ref, i) =>
        form.textField("XYZ"[i] + " 坐标", ref, { visible: forms[where] }),
      );
    function step(delta) {
      const p = current(),
        count = layerCount(structure(p), p);
      const n = p.current + delta;
      if (n < 0 || n >= count)
        return showStatus(
          delta < 0 ? "已经是第一层。" : "已经是最后一层。",
          true,
        );
      run("layer", [p.id, "set", String(n)], { focusLayer: true });
      navigate(page, "已切到第 " + n + " 层。");
    }
    function mode(key) {
      run("mode", [current().id, key]);
      navigate("detail", "显示方式已更新。");
    }
    form.label(status, { visible: statusVisible });
    row("main", [
      ["新建投影", () => navigate("place")],
      ["准星提示", () => navigate("hud")],
    ]);
    btn("main","停止我的打印机",()=>{bridge.printer.stop(player.id,"手动停止");showStatus("打印机已关闭")});
    label("main", pageInfo);
    for (const slot of slots)
      btn(
        "main",
        slot.label,
        () => {
          if (!slot.id) return;
          selected = slot.id;
          navigate("detail");
        },
        slot.visible,
      );
    row(
      "main",
      [
        [
          "上一页",
          () => {
            index--;
            showList();
          },
          noPrev,
        ],
        [
          "下一页",
          () => {
            index++;
            showList();
          },
          noNext,
        ],
      ],
      pageNav,
    );
    row("main", [
      ["刷新列表", () => navigate("main")],
      ["使用帮助", () => navigate("help")],
    ]);
    label("hud", posText);
    for (const [index, name] of POSITIONS.entries()) {
      btn("hud", index === 2 ? "关闭方块提示" : name, () => {
        writePosition(player, index);
        navigate("main", "准星提示已设为「" + POSITIONS[readPosition(player)] + "」。");
      });
    }
    label(
      "help",
      "§l管理员框选导出§r\n准星对准两个角，分别输入 /lm:pos1 和 /lm:pos2。用 /lm:frame 预览，/lm:export house 分块导出。/lm:progress 查看进度，/lm:cancel 取消。\n\n§l坐标微调§r\n选择投影 → 核心坐标微调。东北上角为 X 最大、Y 最大、Z 最小的格子。旋转以建筑中心为准。\n\n§l打开面板§r\n手持木棍，对空使用。对准假人时打开假人菜单。\n\n§l移动投影§r\n走动调整水平位置，抬头升高，低头降低。再用木棍确认，攻击或挖掘取消。\n\n§l分层建造§r\n层号从 0 开始。单层只显示选中层，渐进会保留已建层。\n\n§l显示范围§r\n准星第一行是投影目标，第二行对比现场方块类型与含水状态，不核对全部朝向。准星提示只影响自己。投影的位置、样式和显隐对所有人有效。",
    );
    const catalog = getCatalog();
    const entries = structures.map(s => resourceLabel(catalog,s,displayName(s)));
    label("help",resourceHint(catalog));
    for (const entry of entries) label("help",entry);
    if (structures.length) {
      label("place",resourceHint(catalog));
      form.dropdown("结构 · 资源状态",chosenStruct,choices(entries),{visible:forms.place});
      coords("place", createXYZ);
      btn("place", "使用脚下坐标", () => fillXYZ(createXYZ, player.location));
      btn("place", "创建投影", () => {
        const model = structures[chosenStruct.getData()];
        if (!model) throw Error("请选择结构。");
        const before = new Set(Object.keys(projections()));
        run("place", [model.name, ...readXYZ(createXYZ)]);
        selected = Object.keys(projections()).find((k) => !before.has(k));
        if (!selected) throw Error("未找到新投影，请刷新列表。");
        navigate("detail", "投影已创建。");
      });
    } else label("place", "未安装结构，请检查投影包。");

    btn("detail","安全打印机",()=>navigate("printer"));
    label("printer",printText);
    label("printer","仅自己的投影。生存自动扣普通材料，创造仅限实际创造模式。仅填空位，跳过特殊方块。切层、移动、隐藏后停机。");
    form.dropdown("打印模式",printMode,choices(["生存 · 扣背包材料","创造 · 不扣材料"]),{visible:forms.printer});
    form.dropdown("最大距离",printRadius,choices(["4.5 格","3 格","2 格"]),{visible:forms.printer});
    form.dropdown("最高速度",printRate,choices(["5 格/秒","2.5 格/秒","1 格/秒"]),{visible:forms.printer});
    row("printer",[
      ["启动",()=>{bridge.printer.start(player,current(),printMode.getData()===1,[4.5,3,2][printRadius.getData()],[4,8,20][printRate.getData()]);navigate("printer","已启动，关闭菜单后施工")}],
      ["停止",()=>{bridge.printer.stop(player.id,"手动停止");navigate("printer","已停止")}],
      ["刷新",()=>navigate("printer")]
    ]);
    label("detail", summary);
    label("detail", detailText);
    row("detail", [
      ["上一层", () => step(-1)],
      ["下一层", () => step(1)],
    ]);
    row("detail", [
      ["分层显示", () => navigate("layers")],
      ["颜色与边界", () => navigate("style")],
    ]);
    row("detail", [
      ["跟随移动", () => startMove(player, current(), handle)],
      ["核心坐标微调", () => navigate("adjust")],
    ]);
    row("detail", [
      ["向左旋转 90°", () => {
        const p = current(), r = (p.rotation + 270) % 360;
        run("rotate", [p.id, String(r)]);
        navigate("detail", `已向左旋转至 ${r}°。`);
      }],
      ["向右旋转 90°", () => {
        const p = current(), r = (p.rotation + 90) % 360;
        run("rotate", [p.id, String(r)]);
        navigate("detail", `已向右旋转至 ${r}°。`);
      }],
    ]);
    btn(
      "detail",
      "撤销上次移动",
      () => {
        const p = current(),
          last = undo.get(p.id);
        if (!last || last.owner !== id || !same(p, last.after) || (last.pose&&last.pose!==pose(p)))
          return navigate("detail", "位置已变化，不能撤销。", true);
        run("move", [p.id, ...posArgs(last.before)]);
        navigate("detail", "已恢复移动前的位置。");
      },
      undoVisible,
    );
    row("detail", [
      [
        hideText,
        () => {
          const p = current();
          run(p.hidden ? "show" : "hide", [p.id]);
          navigate("detail");
        },
      ],
      ["§c删除投影", () => navigate("remove")],
    ]);
    label("remove", summary);
    label(
      "remove",
      "删除后所有人都将看不到这个投影。已放置的真实方块不受影响。",
    );
    btn("remove", "取消并返回", () => navigate("detail"));
    btn("remove", "§c确认永久删除", () => {
      run("delete", [current().id]);
      navigate("main", "投影已删除。");
    });
    function adjust(action,values){
      const p=current();
      if(fineSnapshot!==pose(p))return navigate("adjust","位置或朝向已变，已刷新，请重新操作。",true);
      const before={x:p.x,y:p.y,z:p.z};
      run(action,[p.id,...values.map(String)]);
      const after=current();
      if(!same(before,after)){

        undo.set(p.id,{before,after:{x:after.x,y:after.y,z:after.z},owner:id,pose:pose(after)});
      }
      navigate("adjust","核心已更新  "+coordText(northEastTop(after,structure(after))));
    }
    label("adjust",fineInfo);
    form.dropdown("每次移动",fineStep,choices(["1 格","5 格","10 格"]),{visible:forms.adjust});
    for(const [i,pair] of [["X− 西","X+ 东"],["Y− 下","Y+ 上"],["Z− 北","Z+ 南"]].entries()){
      row("adjust",pair.map((text,j)=>[text,()=>{
        const delta=[0,0,0];delta[i]=(j?1:-1)*[1,5,10][fineStep.getData()];
        adjust("nudge",delta);
      }]));
    }
    row("adjust",[
      ["撤销上一步",()=>{
        const p=current(),last=undo.get(p.id);
        if(!last||last.owner!==id||!same(p,last.after)||fineSnapshot!==pose(p)||(last.pose&&last.pose!==pose(p)))return navigate("adjust","没有可撤销的移动，或位置已变化。",true);
        run("move",[p.id,...posArgs(last.before)]);navigate("adjust","已撤销上一步。");
      }],
      ["刷新坐标",()=>navigate("adjust")]
    ]);
    label("adjust","直接指定东北上角目标坐标。方向按钮会立即移动并刷新输入框。");
    coords("adjust",fineXYZ);
    btn("adjust","应用核心坐标",()=>adjust("core",readXYZ(fineXYZ)));
    btn("adjust","按原锚点移动",()=>navigate("move"));
    label("move", "请输入投影原锚点的世界坐标，区别于东北上角。");
    coords("move", moveXYZ);
    btn("move", "移动到指定位置", () => {
      const p = current(),
        before = { x: p.x, y: p.y, z: p.z };
      run("move", [p.id, ...readXYZ(moveXYZ)]);
      const after = current();
      if (!same(before, after))
        undo.set(p.id, {
          before,
          after: { x: after.x, y: after.y, z: after.z },pose:pose(after),
          owner: id,
        });
      navigate("detail", "位置已保存。");
    });
    label("layers", layerText);
    row("layers", [
      ["显示全部", () => mode("full")],
      ["只看当前层", () => mode("layer")],
    ]);
    btn("layers", "渐进显示 · 保留已建层", () => mode("progressive"));
    form.textField("目标层号", layerN, { visible: forms.layers });
    btn("layers", "跳到这一层", () => {
      const p = current(),
        n = number(layerN.getData());
      if (n < 0 || n >= layerCount(structure(p), p))
        throw Error("层号超出可用范围。");
      run("layer", [p.id, "set", String(n)], { focusLayer: true });
      navigate("detail", "已切到第 " + n + " 层。");
    });
    row("layers", [
      ["连续层范围", () => navigate("range")],
      ["分层方向", () => navigate("axis")],
    ]);
    label("axis", "选择分层方向后，层号将按新方向计算。");
    form.dropdown("分层方向", selectedAxis, choices(axisNames), {
      visible: forms.axis,
    });
    btn("axis", "应用方向", () => {
      const p = current(),
        axis = axes[selectedAxis.getData()];
      if (!structure(p)?.geometryAxes?.includes(axis))
        throw Error("此结构不支持该方向。");
      run("axis", [p.id, axis]);
      navigate("layers", "已切换分层方向。");
    });
    label("range", layerText);
    form.textField("起始层", lo, { visible: forms.range });
    form.textField("结束层", hi, { visible: forms.range });
    btn("range", "显示选中范围", () => {
      const p = current(),
        a = number(lo.getData()),
        b = number(hi.getData());
      if (a < 0 || b < a || b >= layerCount(structure(p), p))
        throw Error("请按从小到大的顺序填写有效层号。");
      run("range", [p.id, String(a), String(b)]);
      navigate("detail", "已显示第 " + a + "–" + b + " 层。");
    });
    const styleSettings = [
      ["主体颜色", stColor, colors],
      ["主体不透明度", stAlpha, OPACITIES.map((o) => o + "%")],
      ["当前层颜色", stAccent, colors],
      ["当前层不透明度", stCurrent, OPACITIES.map((o) => o + "%")],
    ];
    for (const [name, ref, names] of styleSettings)
      form.dropdown(name, ref, choices(names), { visible: forms.style });
    form.toggle("显示边界线框", border, { visible: forms.style });
    row("style", [
      ["重新读取", () => navigate("style", "已读取当前样式。")],
      [
        "保存样式",
        () => {
          const p = current();
          const values = {
            color: COLORS[stColor.getData()],
            opacity: OPACITIES[stAlpha.getData()],
            accent: COLORS[stAccent.getData()],
            currentOpacity: OPACITIES[stCurrent.getData()],
            border: border.getData(),
          };
          const patch = {};
          for (const [key, value] of Object.entries(values)) {
            if (value === undefined) throw Error("请重新选择样式。");
            if (styleBefore[key] === value) continue;
            const live = key === "border" ? p.border : p.style[key];
            if (live !== styleBefore[key] && live !== value)
              throw Error("其他玩家刚调整了样式，请先重新读取。");
            patch[key] = value;
          }
          if (Object.keys(patch).length) run("panelstyle", [p.id, patch]);
          navigate(
            "detail",
            Object.keys(patch).length ? "样式已保存。" : "样式未改变。",
          );
        },
      ],
    ]);
    const parent = {adjust:"detail",printer:"detail",
      detail: "main",
      layers: "detail",
      range: "layers",
      axis: "layers",
      move: "detail",
      style: "detail",
      remove: "detail",
    };
    form.divider({ visible: subNav });
    btn(null, "返回投影列表", () => navigate("main"), simpleNav);
    row(
      null,
      [
        ["返回", () => navigate(parent[page] || "main")],
        ["投影列表", () => navigate("main")],
      ],
      deepNav,
    );
    form.closeButton();
    handle = {
      form,
      close: () => {
        if (form.isShowing()) form.close();
      },
    };
    selected = initial?.id || null;
    navigate(
      selected ? "detail" : "main",
      initial?.status || "",
      !!initial?.bad,
    );
    active.set(id, handle);
    (async () => {
      let acquired = false;
      try {
        acquired = await acquireUi(player);
        if (
          !acquired ||
          active.get(id) !== handle ||
          (!initial && !held(player))
        )
          return;
        await showWhenReady(
          player,
          () => form.show(),
          () => active.get(id) === handle && (!!initial || held(player)),
        );
      } catch (err) {
        log("Panel " + String(err));
        msg(player, "面板打开失败，请关闭其他窗口后再试。");
      } finally {
        if (active.get(id) === handle) active.delete(id);
        if (acquired && player.isValid) player.removeTag(formGuard);
      }
    })();
  }

  // A preview belongs to one player and one projection. No preview is written
  // to the world store until its owner confirms the final coordinates.
  function move(s, point, options) {
    return execute(s.actor, "move", [s.id, ...posArgs(point)], {
      quiet: true,
      previewToken: s.token,
      ...options,
    });
  }
  function startMove(player, p, handle) {
    bridge.printer.stop(player.id,"移动停机");
    if (player.dimension.id !== p.dimension)
      throw Error("请先进入投影所在维度。");
    if (moves.has(player.id)) return;
    if (!held(player)) throw Error("请手持木棍再开始移动。");
    const before = { x: p.x, y: p.y, z: p.z };
    const s = {
      actor: actorFor(player),
      id: p.id,
      token: player.id + "#" + ++moveSerial,
      before,
      last: before,
      start: player.location,
      pitch: player.getRotation().x,
      dimension: p.dimension,
    };
    if (move(s, before, { persist: false }) === false)
      throw Error("无法启动移动预览。");
    moves.set(player.id, s);
    try {
      handle.close();
    } catch (err) {
      moves.delete(player.id);
      move(s, before, { cancelPreview: true });
      throw err;
    }
    msg(
      player,
      "走动调整位置，抬头升高，低头降低。使用木棍确认，攻击或挖掘取消。",
    );
  }
  function target(player, s) {
    if (player.dimension.id !== s.dimension)
      throw Error("已离开投影所在维度。");
    return followMoveTarget(
      s.start,
      player.location,
      s.pitch,
      player.getRotation().x,
      s.before,
      0.2,
    ).target;
  }
  function finish(id, confirm = false, reopen = true, reason = "已取消移动。") {
    const s = moves.get(id);
    if (!s) return;
    moves.delete(id);
    const player = s.actor.player;
    let saved = false,
      bad = false;
    try {
      if (confirm && player.isValid) {
        const point = target(player, s);
        if (same(point, s.before)) reason = "位置未改变。";
        else {
          if (move(s, point, { persist: true }) === false)
            throw Error("位置保存失败。");
          saved = true;
          undo.set(s.id, { before: s.before, after: point, owner: id });
          reason = "已移动至 " + posArgs(point).join("  ") + "。";
        }
      }
    } catch (err) {
      reason = shortError(err);
      bad = true;
    }
    if (!saved) {
      try {
        if (move(s, s.before, { cancelPreview: true }) === false)
          throw Error("取消预览失败");
      } catch (err) {
        log("Preview rollback " + String(err));
        reason = "无法还原预览，请检查投影位置。";
        bad = true;
      }
    }
    if (!player?.isValid) return;
    if (reopen)
      system.runTimeout(() => {
        if (player.isValid && !moves.has(id) && !active.has(id)) {
          try {
            openConsole(player, { id: s.id, status: reason, bad });
          } catch (e) {
            msg(player, shortError(e));
          }
        }
      }, 3);
    else msg(player, reason);
  }
  system.runInterval(() => {
    for (const [id, s] of moves) {
      const player = s.actor.player;
      try {
        if (
          !player?.isValid ||
          player.dimension.id !== s.dimension ||
          !held(player)
        ) {
          finish(id, false, false, "已结束跟随，投影回到原位。");
          continue;
        }
        const point = target(player, s);
        if (!same(point, s.last)) {
          if (move(s, point, { persist: false }) === false)
            throw Error("移动预览失败。");
          s.last = point;
        }
      } catch (err) {
        log("Follow " + String(err));
        finish(id, false, false, "移动预览中止。");
      }
    }
  }, 2);
  world.afterEvents.playerLeave.subscribe(({ playerId }) => {
    active.delete(playerId);
    pending.delete(playerId);
    finish(playerId, false, false);
  });
  world.afterEvents.itemUse.subscribe(({ source: player, itemStack }) => {
    if (itemStack?.typeId !== "minecraft:stick" || !player?.isValid) return;
    const id = player.id;
    if (pending.has(id) || active.has(id)) return;
    const session = moves.get(id);
    pending.add(id);
    system.run(() => {
      pending.delete(id);
      try {
        if (!player.isValid || !held(player) || moves.get(id) !== session)
          return;
        if (session) {
          finish(id, true);
          return;
        }
        // Ignore the projection itself and dropped items. Leave genuine
        // entity interactions (in particular FFPP) to their existing owners.
        const ignored = ["lm:ghost", "minecraft:item", "minecraft:xp_orb"];
        if (
          player
            .getEntitiesFromViewDirection({ maxDistance: 8 })
            .some((hit) => !ignored.includes(hit.entity?.typeId))
        )
          return;
        openConsole(player);
      } catch (err) {
        log("Stick " + String(err));
        msg(player, shortError(err));
      }
    });
  });
  world.afterEvents.playerSwingStart.subscribe(({ player, swingSource }) => {
    if (!["Attack", "Mine"].includes(String(swingSource)) || !player?.isValid)
      return;
    const id = player.id,
      s = moves.get(id);
    if (s)
      system.run(() => {
        if (moves.get(id) === s) finish(id);
      });
  });
  world.beforeEvents.playerBreakBlock.subscribe((event) => {
    const id = event.player.id,
      s = moves.get(id);
    if (!s) return;
    event.cancel = true;
    system.run(() => {
      if (moves.get(id) === s) finish(id);
    });
  });
  return { openConsole };
}
