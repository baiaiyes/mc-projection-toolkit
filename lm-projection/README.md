# LM Projection — 基岩版分层结构投影

面向 **Minecraft Bedrock 26.71 / BDS 1.26.71.1（脚本 API 2.12.0、Server UI 2.4.0）** 的官方行为包 + 资源包 + 离线转换 CLI。投影是自定义半透明几何体，不是盔甲架，不修改任何真实方块。**普通生存玩家的主要入口是手持原版木棍打开的持久 DDUI 操作面板**，不需要作弊、OP、管理员标签或聊天命令；`/lm:*` 保留为管理/调试后备入口。

> **验证状态必须分开看**
>
> - 转换器、包生成、分层规则、双槽持久化、权限策略、跟随高度公式、Litematica 解析、自然材质纹理和特殊方块形状审计已通过 **44 个 Node 测试**；真实 Windows Minecraft 26.71 客户端已确认半透明主体、边界、0/90/180/270°、镜像与移动可渲染（最终 Z 轴/烘焙修正见证据记录）。
> - 真实 BDS 1.26.71.1 已完成 `.brpak` 加载、木棍 DDUI 面板、跟随移动（水平随玩家、pitch 控高、右键确认、左键取消、撤销）以及 `allow-cheats=false`、`member`、无 OP 环境下的面板操作验证。
> - 10,648 方块 large 夹具已用当前烘焙旋转代码重建、优化并完成纯规划测量；**真实客户端大结构帧率、两玩家视锥/排序负载仍未完成专门压测**，不能据此保证移动端性能。
> - 首版按确认采用**全局共享显示状态**：普通玩家只能管理自己的投影，管理员可管理全部；真正 per-player 显隐不在官方行为包/资源包能力内。详见 [可行性报告](docs/FEASIBILITY.md)。

## 快速开始

要求 Node.js 20+（开发和验证使用 Node 24），不需要任何 npm 依赖。

```text
node bin/proj.mjs convert examples/structures/bedrock_house_10x10x10.mcstructure ^
  --name bedrock_house --out packs/world_a --axes xyz

node bin/proj.mjs convert examples/structures/java_house_10x10x10.nbt ^
  --name java_house --out packs/world_a --axes auto

node bin/proj.mjs validate --pack-dir packs/world_a
node bin/proj.mjs list --pack-dir packs/world_a
```

Linux/macOS 使用相同的命令，把 `^` 换为 `\`，路径换为 POSIX 路径。转换输出目录是包含下列内容的“封套”：

```text
packs/world_a/
  catalog.json            # CLI 源数据，不部署进行为包
  reports/<name>.json/.md # 逐调色板项转换报告
  behavior_pack/          # 放入 BDS/behavior_packs
  resource_pack/          # 放入 BDS/resource_packs
  build-summary.json
```

停止 BDS 后部署到服务器。可用 `--world` 指定 `level-name`，CLI 会合并世界包列表而不是覆盖其他包：

```text
node bin/proj.mjs brpak --pack-dir packs/world_a --bds "C:\path\to\bedrock-server"
node bin/proj.mjs deploy --pack-dir packs/world_a ^
  --server "C:\path\to\bedrock-server" --world "Bedrock level" --brpak --require-resource-pack
```

`proj brpak` 调用 BDS 自带的官方 PackOptimizer，把输出缓存到 `<pack_dir>/bundle/` 和 `bundle-manifest.json`（含 revision/version/字节数/SHA-256）；`proj deploy --brpak` 在当前缓存过期或缺失时自动重新优化，并只复制 `.brpak`。加 `--force` 可强制重生。`proj build --brpak --bds <dir>` 可在一次构建后直接优化。真实 26.71 Windows 客户端要求这个优化包；loose 文件夹曾导致客户端卡在“正在加载资源包”。`--require-resource-pack` 设置 `texturepack-required=true`。停止 BDS 后部署，玩家重连下载资源包；放置、旋转、镜像、分层、显隐不需要重打包。

进入游戏后，普通玩家切换到木棍即可自动打开 DDUI 操作面板；关闭后使用/右键木棍再次打开。ActionBar 会显示入口提示。完整的放置、坐标、旋转/镜像、锚点、模式/层/范围/轴、颜色/透明度/边界、距离/预算、删除、显隐与跟随移动都在面板中。后备管理命令（需测试/管理入口）：

```text
/lm:help
/lm:structures
/lm:place bedrock_house 100 64 20
/lm:mode p1 layer
/lm:layer p1 next
/lm:style p1 color gold
/lm:hide p1
/lm:show p1
```

完整命令与权限见 [命令参考](docs/COMMANDS.md)。

## 已实现能力

- `.mcstructure`：格式版本 1/2、Little-Endian NBT、26.70 的 zlib 压缩 `structure`、`block_indices` 的 int 数组层、Z 最快的展平顺序、`palette.default.block_palette`、`block_position_data` 方块实体位置/类型。
- Java `.nbt`：gzip、Big-Endian NBT、`DataVersion`、`size`、`palette`、`blocks`、`entities`；方块实体位置/类型。
- Java **Litematica `.litematic`**（适配器初始版本）：gzip Big-Endian NBT、多 `Regions` 合并、带符号 `Position/Size`、紧密跨 long 边界的 LSB-first `BlockStates` 位流、每 Region 独立调色板去重；后出现的非空气 Region 覆盖重叠，空气不擦除。支持状态映射与未知方块 placeholder，Entities/TileEntities 只报告不渲染。默认扩展名自动识别，也可 `--format litematic`；沿用当前导入/渲染硬上限。已用公开真实夹具版本6/7（包含负尺寸与64项调色板）验证；用户真实文件仍待到位。
- **大型结构默认档**：直接接受 `111×115×111`、15,872 映射方块、21,585 映射方块的真实投影规格（单轴≤128、体积≤2,097,152、非空气≤32,768）。默认运行时 `maxBlocks=32768`、`maxActorsPerProjection=1024`、`maxActorsTotal=4096`。旧 catalog 中未改动的旧默认预算会自动迁移，自定义配置则保留。`dist/skycity` 是天空之城独立封套，`dist/perf` revision 33 是保留 p6/p8 的四结构测试包（含 sky_city）。
- 天空之城实测：Litematica v5 / Java DataVersion2730，111×115×111，22,948 候选（1,363 水跳过），21,585 映射。全朝向 profile 为134,428 cuboid/7,544 geometry/约41.29 MiB，会让客户端卡资源加载；默认超过16,384方块自动切 **minimal 单朝向**（mirror none + 0°），降为 **16,798 cuboid、943 geometry、独立 brpak 约6.12 MiB**。合并 perf revision36 为 BP 162,193 + RP 9,595,610 = 约9.31 MiB。独立轻量包 revision35 已部署到超平坦测试世界供加载验证；旋转/镜像未烘焙会明确报 `ORIENTATION_NOT_BAKED`。`--geometry-profile full|minimal|auto` 可显式选择。
- 常见方块状态到预览形状/朝向的转换，含半砖、楼梯、门、活板门、栅栏、墙、玻璃板等；常见原版 ID 保名映射，未映射或有损项在报告中逐项标记。
- `FULL / LAYER / PROGRESSIVE / RANGE`，默认 Y 轴，可烘焙 X/Y/Z；`next/prev/set`、`show/hide`；当前层高亮、已建层变暗、未来层低透明或隐藏。
- 四种朝向全部烘焙为轴对齐几何体；实体永远 `yaw=0,pitch=0`，不会发生客户端旋转插值倾斜。生成时校正 Bedrock 几何本地 +Z 实际朝向世界 -Z 的坐标系；轮廓/边界与实际世界包围盒一致。
- 绕竖直轴旋转与 X/Z 镜像，按包围盒中心原地变换；锚点、边界线框、尺寸/坐标反馈；层号按旋转后的世界轴从包围盒最小侧起算。
- 手持木棍 DDUI 持久面板：响应式分页、不关闭重开；底部单一导航区“返回上一步 / 返回主界面”；历史栈；范围提示动态显示 `0..最大层号` 并自动夹取越界值；可选的跟随移动与撤销。
- 有限视觉档位：8 色 × 4 档透明度（25/40/60/80），样式作用于所有观看者。
- **自然材质纹理**：默认样式改为 `white`（不染色），程序化图集按材质生成木纹/板材接缝、石英矿脉、彩釉玻璃框与反光、石纹、金属拉丝、灯具核心、织物编织与植物斑点；warped/spruce/dark_oak 等木材颜色分开，未知方块仍是洋红棋盘占位。旧封套完整未改动的青色默认会自动迁移为自然白；当前 `p5` 已切到 white。
- **投影准星目标 HUD**：不再使用会占居屏幕中央的 Title/Subtitle。大型 minimal 结构运行时携带投影 cuboid 与原始 cells/palette 的紧凑拾取元数据；每4 tick对16格内准星射线与可见 actor 的局部 cuboid 做 AABB 相交，取最近命中并从命中 tile/源 cell 解析回真实源方块名（带中文表与英文ID回退）。使用右上角小字号计分板侧栏“投影方块”，无命中时隐藏；该侧栏是全局的，只在单玩家在线时显示以避免误导。ActionBar继续用于木棍/跟随移动提示。
- **特殊方块形状审计**：锁链为分段细链而非整方块，末地烛为细杆+朝上/下端帽；悬挂灯笼/普通火把/墙上火把用专用小形状。楼梯保留 half/facing 并区分 straight/inner_left/inner_right/outer_left/outer_right；门保留 cardinal/open/hinge 薄板。Java `water[level=0]` 显示为蓝色波纹半透明水源，流动水仍跳过；`nether_portal` 用沿 axis 的紫色旋涡薄面，不再实心红块。SkyCity 实查含289锁链、26末地烛、37悬挂灯笼、12火把、多状态楼梯、24门格、152水源；44源实体是16物品框/25热带鱼/3河豚，**没有矿车**。Litematica Entities现在保留实际类型/位置并报告但不渲染；矿车等属于实体，当前方块投影不支持，需要单独实体投影功能。
- **大型体素LOD管线**：`proj large-compile <input> --out <dir> --section 32` 只读解码主导材质为占用位图；`proj large-package --lod <overview.json> --out <pack_dir> --revision N` 生成官方BP/RP。橘子洲头360×155×195、1,808,429非空气（石砖99.99989%）：32³为非空131 section→19,661 cuboid；总览131 actor用于FULL，再附加150原始Y切片共3,140 actor用于LAYER/RANGE，单层最多55 actor。材质使用512×512世界尺度平铺UV（16px/格），避免贪心大面拉伸。64³粗评估28 actor/16,823 cuboid，overview-only包约5.52 MiB，为未来近细远粗切换预留。
- **木棍面板重构**：主面板只保留投影列表/新建/帮助；投影首页直接提供跟随移动、坐标移动、全部渲染、按层渲染、下一层/上一层、显隐、撤销；旋转/镜像/RANGE/锚点/样式/预算/诊断/删除集中到唯一“更多设置”页，取消多级分组。文案中文化，白色标注为原色，面板命令使用quiet避免英文回执刷聊天。
- 所有者/管理员权限；双槽校验和持久化；启动清扫孤儿实体；实体不碰撞、无重力/AI/交互；不在远处强制加载区块。
- P2 孤儿清理加固：启动后延迟加载区块里的无主 `lm:ghost` 不会再漏掉；`entityLoad` 延迟一 tick 清理坏 actor，tick 循环每 20 个工作轮周期清扫。真实 BDS smoke：加载带无主实体的 ticking area → 重启 → `testfor @e[type=lm:ghost,tag=!lm_actor]` 返回 `No targets matched selector`，同时 p6/p8 状态保留。正式生存设置恢复为 `difficulty=easy`、`domobspawning/dodaylightcycle/doweathercycle=true`，无作弊/无 OP 保持。
- 离线生成透明几何体、贴图、渲染控制器和转换报告；默认使用原创程序化色块贴图，可选读取用户提供的已解压 Bedrock/Java 资源包（不打包任何 Mojang 贴图）。新实体默认透明贴图，脚本初始化完成前不会闪默认几何。
- 有界解析、压缩炸弹限制、维度/体积/方块数/节点数/深度限制、结构名白名单、安全部署路径与备份。

## 测试

```text
node --test "test/*.test.mjs"
node tools/make-fixtures.mjs
node tools/make-large-fixture.mjs
```

`tools/` 还包含无头 BDS 测试驱动。当前实机以 BDS 1.26.71.1 为准；旧驱动默认路径为 `../.cache/bds/server` 可用 `--server` 覆盖。正常发布配置不包含 `runtime.alwaysActive`。参见 [验证方法与证据](docs/ACCEPTANCE.md)。

仓库内的 [dist/demo](dist/demo) 和 [dist/large](dist/large) 是用最终代码构建的示例封套；两者均不包含测试开关 `alwaysActive`。

## 目录

| 路径 | 职责 |
|---|---|
| `bin/proj.mjs`, `src/cli.mjs` | CLI 参数与错误输出 |
| `src/nbt.mjs` | 有界 NBT 编解码，大小端支持 |
| `src/structures.mjs` | 两种结构格式适配、校验、统一数据结构 |
| `src/mapping.mjs`, `src/shapes.mjs` | 方块/状态映射与简化形状 |
| `src/atlas.mjs`, `src/png.mjs` | 图集/透明样式 PNG、可选外部贴图读取 |
| `src/geometry.mjs` | 旋转/镜像、层/分块、贪心矩形合并、朝向层映射 |
| `src/pack.mjs` | 生成行为包与资源包、四种烘焙朝向、透明默认贴图、Server UI 依赖 |
| `src/runtime/*.js` | Script API 主程序、DDUI 木棍面板/跟随移动、纯规划规则、双槽持久化 |
| `src/brpak.mjs` | 调用官方 BDS PackOptimizer、缓存 .brpak、哈希/revision 校验 |
| `src/deploy.mjs` | loose/brpak 部署和世界包列表合并 |
| `test/` | 44 个单元/集成测试 |
| `tools/` | 夹具和实际 BDS 测试驱动 |
| `docs/` | 可行性、架构、部署、性能、验收和阶段记录 |

## 文档

- [可行性、技术边界与风险](docs/FEASIBILITY.md)
- [架构与数据格式](docs/ARCHITECTURE.md)
- [命令、权限和样式](docs/COMMANDS.md)
- [Windows/Linux 部署、更新、回滚](docs/DEPLOYMENT.md)
- [性能预算、降级与实测数据](docs/PERFORMANCE.md)
- [验收用例状态与客户端检查表](docs/ACCEPTANCE.md)
- [各阶段新增文件、运行方式、测试与限制](docs/PHASES.md)

## 本项目明确不做的事

- 不在运行时读取服务器任意文件；所有动态结构必须由管理员离线转换并更新资源包。
- 不向单个客户端发送假方块，不承诺真正按玩家显隐；不依赖第三方服务端、代理或客户端模组。
- 不复刻原版方块模型、动画、红石、容器 NBT 或实体；它只做辅助建造的半透明预览。
- 不改真实世界方块，也不把投影当成真实结构加载工具。
