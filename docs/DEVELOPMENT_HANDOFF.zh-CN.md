# MC 投影工具链开发交接文档

> 更新日期：2026-12-29  
> 适用对象：接手 LM Projection / MC Structure Studio 的开发者  
> 重要原则：本文件区分「已验证基线」与「实验性改动」。不要把后者描述为已游戏内验收。

---

## 1. 项目目标与现状

两条工作线：

1. **LM Projection（lm-projection）**：Minecraft Bedrock BDS 的离线结构转换器 + 行为包/资源包运行时。将 Java 结构 / Bedrock 结构 / Litematica 投影转换成游戏内的透明 ghost 实体模型，支持移动、分层、样式、HUD、共享控制。
2. **MC Structure Studio（mc-structure-studio）**：桌面 GUI，用于解析、预览、映射、拼合、格式转换与生成统一 `.mcproj` 中间模型。它还不是稳定的 BDS 一键发布器。

当前最新 LM 工作版本：**1.0.14**。  
已确认稳定基线：**1.0.9**（用户修复后版本，回归测试与实机HUD验收通过）。  
1.0.10～1.0.14是在1.0.9基线上新增的旋转/放置碰撞实验改动，其中仍有已知缺陷，见第9节。

---

## 2. 目录与版本地图

桌面根：`<user>\Desktop`

### 2.1 冻结的可靠基线

`修复\LM投影_1.0.9_中央大字修复\`

- `BDS\lm_projection_bp.brpak`
- `BDS\lm_projection_rp.brpak`
- `源码和测试_无需安装.zip`
- 安装说明.md

工作区冻结副本：`dshh\lm-projection\baselines\LM_1.0.9\`

- `lm\`：行为包展开目录
- `rp\`：资源包展开目录
- `test-backend.cjs`、`test-hud.cjs`、`test-panel.cjs`
- `BDS\`：对应1.0.9成品

**不要修改这个冻结目录。**

### 2.2 当前活动源码

`dshh\lm-projection\work\LM_1.0.14\`

- `lm\manifest.json`、`rp\manifest.json`：版本均`[1,0,14]`
- `lm\scripts\`：`config.js`、`generated_catalog.js`、`hud.js`、`main.js`、`pure.js`、`store.js`、`ui.js`
- `lm\entities\lm_ghost.json`
- `rp\`：实体定义、geometry、纹理、UI HUD布局、渲染控制器
- `build\`：PackOptimizer暂存与输出（不要作为发布来源）
- `BDS\`：1.0.14本地构建副本

**注意**：活动源码来自1.0.9修复包解压，不是旧`lm-projection\src\runtime`。旧`src/runtime`是较早的原型代码，缺少用户修复的高度、路由HUD、假人优先级、TPS、忙等锁等，不能用于后续构建。

### 2.3 最新交付包

优先位置（用户指定以后放优先`桌面\修复`）：

`修复\LM投影_1.0.14_放置碰撞修复\BDS\`

- `lm_projection_bp.brpak`：2,830,853字节
- `lm_projection_rp.brpak`：28,984,917字节

桌面根`lm_projection_bp.brpak` / `lm_projection_rp.brpak`是同一副本，但以后优先放`修复\`下。

独立数据转换工程：`dshh\lm-projection\dist\star_rail_pack_realtex\`

### 2.4 其他相关项目

- `dshh\mc-structure-studio\`：Python核心+前端+Electron实验，详见第8节。
- `Desktop\修复\`下还有用户或前序开发的：
  - WeaponInspect 1.11.11（最新）
  - FlashFakePlayerPack Shared 1207（最新）
  - `修复说明.md`描述三包兼容修复；以用户最后验收的版本为准。
- 这些附加包与LM是独立项目，修改LM时不要覆盖它们的兼容逻辑。

---

## 3. LM运行时架构

### 3.1 数据与实体

- 实体类型：`lm:ghost`
- `lm/entities/lm_ghost.json`：固定模型类型，带动态属性：
  - `lm:geo`：geometry编号
  - `lm:tex`：纹理变体编号
- 每个渲染actor是一个`lm:ghost`实体，带标签`lm_actor`、`lm_p_<投影id>`、`lm_g_<geo>`。
- 客户端看不到真实方块被写入世界；投影只是实体外观。
- 世界状态保存在world dynamic properties，通过`store.js`双槽+校验和原子写入；投影跟随世界存档，重连/重启保留。

### 3.2 主运行循环

`main.js`关键流程：

1. `init()`加载state/catalog。
2. `planProjection(p, struct, options)`纯函数生成期望actor列表（geo、tex、role、layer、offset、yaw）。
3. `reconcileProjection(id,budget)`对比实际实体与期望：
   - 删除多余/重复actor；
   - 切换`lm:geo`/`lm:tex`；
   - 对齐位置和yaw；
   - 分批生成缺失actor，每tick有限操作预算。
4. `isNearPlayers()`决定投影是否激活；不活跃则期望actor为空并清理显示实体。
5. 行为包命令/木棍UI通过`execute(actor, action,args, options)`修改状态并持久化。

### 3.3 显示模式

`pure.js`中`MODES`：

- `full`全景
- `layer`单层
- `range`连续层
- `progressive`按施工进度，高亮current，built/future用不同样式

样式包括color/opacity/accent/currentOpacity/builtOpacity/futureOpacity/future/builtDim/border。可用颜色cyan/blue/green/gold/orange/red/magenta/white；透明度25/40/60/80。

### 3.4 归一化、移动与中心

- `placementGeometry`以p.x/y/z、anchor、rotation/mirror计算cell0、实体原点、世界AABB、中心。
- `centerPreservingTransform`旋转/镜像时保持世界包围盒中心尽量不移动。
- 移动命令直接改p.x/y/z；`move`/`followMove`热生效，不需改包。
- `tidyProjection`在状态变更后规范化字段。

### 3.5 激活距离

`pure.js:isNearPlayers`按玩家到整个投影包围盒的最近距离，不是只算中心；半径=min(p.distance, CONFIG.runtime.maxActivationRadius)。

1.0.14配置：

```js
CONFIG.runtime.maxActivationRadius = 256
CONFIG.runtime.sharedControl = true
```

`distance`命令范围4..256；普通新投影默认48。旋转minimal模型时main.js自动：

```js
if (struct.geometryProfile === "minimal" && !struct.overviewPieces)
  dp.distance = Math.max(dp.distance, 256);
```

这是为解决“旋转后actor因默认48格激活半径被清空，看起来消失”。

---

## 4. 星穹列车投影

### 4.1 源数据

原始文件：`downloads\星穹列车.litematic`  
Litematica v6 / DataVersion 3465，单Region，267×31×38，29,306非空气方块，125种方块ID，361种调色板状态，66源实体（不渲染），0方块实体。

### 4.2 转换

通过`lm-projection`普通多材质精细管线转换，直接使用原始`.litematic`，**不要**把GUI导出的`.mcproj`当最终包。

构建输出：`dist\star_rail_pack_realtex\`

- name：`star_rail_express`（UI显示“星穹列车”，不是橘子洲）
- geometry：2100
- cuboids：93,180
- `geometryProfile=minimal`：只烘焙`none_0`默认朝向，运行时旋转靠第5节实验逻辑
- 纹理：95个图集tile，其中43类从Mojang bedrock-samples官方PNG取得；52类回退程序生成纹理
- 源实体不渲染
- DataVersion 3465不在已验证夹具列表，映射按名称尽力近似，报告有警告

### 4.3 资源依赖注意

真实PNG取自Mojang `bedrock-samples`仓库作为本地项目纹理。对外公开分发完整RP前需确认Minecraft资源许可/EULA边界；不要把原版纹理声称为自有素材。

---

## 5. 运行时旋转1.0.10～1.0.14（实验，未完全验收）

### 5.1 动机

普通全朝向烘焙会给列车增加数倍geometry/贴图；因此对minimal单朝向模型做刚体yaw旋转，不新增geometry。

### 5.2 当前实现

`pure.js:getOrientation(structure,mirror,rotation)`：

- baked朝向存在：返回baked，runtimeRotation=0；
- 仅当`mirror==="none"`、`geometryProfile==="minimal"`、无`overviewPieces`、`none_0`存在时：
  - 从none_0 bounds绕轴原点计算旋转后的轴对齐bounds；
  - 生成临时orientation data，不写回CATALOG；
  - 返回`runtimeRotation=r`、`yaw=r`（1.0.13起实体yaw与偏移同向）；
  - `axes`沿用none_0 layers。

`planProjection`普通分支：

- 普通baked朝向行为不变；
- 若runtimeRotation非0，每个actor.offset调用`rotateRuntimeOffset`：
  - r90: (x,z)→(-z,x)
  - r180: (-x,-z)
  - r270: (z,-x)
- actor yaw=r；`actorDestination=placement.entityLocation+rotatedOffset`。
- border actor的offset也同步旋转。
- miniprofile方向坐标须与实体yaw正方向一致。**1.0.12改成-r时造成碎片化，1.0.13恢复+r。**

命令：

```text
/lm:rotate <id> 0|90|180|270
scriptevent lm:cmd rotate <id> 90
```

UI：`ui.js`投影首页新增“向左旋转90°”“向右旋转90°”，摘要显示当前角度。

### 5.3 HUD拾取

`main.js:pickProjectedBlock`对runtimeRotation：

- actor中心=base+rotatedOffset；
- `localRayForActor`把世界视线反向旋转到未旋转actor局部坐标做AABB拾取；
- 命中后世界hit通过反向旋转映射回canonical cell做材质名称查找；
- 1.0.13起helper inverse随yaw符号同步调整。

**此处坐标系很容易改错。若继续改旋转，先写纯函数测试验证actor位置、yaw、HUD拾取三者一致。**

### 5.4 尚未解决的缺陷

用户实测1.0.13截图显示：整体车体已转向，但**中间有一节内部构件错乱**；是否所有同geo actor同yaw、个别actor未完成更新、或特殊节几何/异常offset尚未确认。此问题未修复。建议下一接手人：

1. 先复现并记录投影id、rotation、玩家坐标、截图；
2. 立即执行`scriptevent lm:cmd actors <id>`导出actor清单，解析日志中yaw/pitch/坐标统计；
3. 对比同一geo是否出现多个yaw，检查reconcile是否在大量actor更新中有未完成或缓存旧值；
4. 如需稳妥可先实现“旋转事务”：先标记全部旧actor待替换，再分tick重建成新yaw/新位置，避免混合朝向；
5. 做0/90/180/270连续旋转与快速连点压力测试；验证HUD材质、FULL/LAYER/RANGE均正确。

不要未经实测把1.0.14描述为旋转完全正常。

---

## 6. 1.0.9可靠基线的已实现功能

来自用户修复版及基线测试：

- 共享投影控制`sharedControl:true`：所有玩家可看/管理同一套投影，owner仅信息；全局maxProjections16，maxPerPlayer被忽略。
- 木棍面板：木棍右键/使用打开，不自动弹窗；不与假人右键抢交互（FFPP优先级、忙等重试、重复防护）。
- 精简面板与分页、删除确认、撤销移动、跟随移动、分层、范围、轴、样式、放置。
- HUD修复：
  - `hud.js`独立管理；
  - 原生/路由标题标签、背景、副标题、普通标题公告处理；
  - 每个玩家自己的准星提示，位置可设顶部居中/屏幕右侧/关闭；
  - 保留TPS显示在快捷栏上方；
  - 1.0.9解决了“中央大字/原始LM:R|标记”等问题，提供短时标题路由。
- 与WeaponInspect/假人兼容修复以`修复说明.md`为准。
- 这些不应在后续小改动中被覆盖。

1.0.14又包含：

- runtime rotation（第5节）；
- empty entity collision box调整（第7节）；
- distance cap256自动。

---

## 7. 1.0.14放置碰撞修复（未游戏内回归）

现象：投影显示时有时不能放方块/使用方块，隐藏投影后正常。

定位：幽灵实体`lm/entities/lm_ghost.json`的`minecraft:collision_box`为0.1×0.1，大量actor原点贴近投影表面，可能命中不可见实体吞掉交互。运行时没有playerPlaceBlock取消；只有共享projection移动/假人交互相关事件。

1.0.14改动：

```json
"minecraft:collision_box":{"width":0.001,"height":0.001}
```

其他`physics.has_collision=false`、pushable=false、damage_sensor、health等保持。包内已核对0.001。未完成实机回归；如仍有极少数原点命中，可研究完全不可交互的实体设计或改变actor原点，但不要恢复0.1。

---

## 8. MC Structure Studio（桌面转换器）

路径：`dshh\mc-structure-studio\`

### 8.1 Python核心

`app\core\nbt_io.py`：有界自实现NBT，LE/BE、gzip、错误码。

`app\core\engine.py`：

- `load_file`格式识别；
- Java `.nbt`、Bedrock `.mcstructure`、Litematica `.litematic`读取；
- canonical模型；
- 映射、坐标旋转/镜像（只完整换坐标/尺寸，复杂方向状态未全重写）；
- 写`.mcstructure`、Java`.nbt`、`.mcproj`；
- 多片拼合`assemble_parts`：偏移、顺序覆盖策略、重叠检测。

测试：`python -m pytest -q`，**5 passed**（此前实测）。

### 8.2 GUI

`app\web\`：离线HTML/CSS/JS页面：导入、拼合工作台、结构信息、预览、映射、转换、设置。

`app\api.py`、`app\shell.py`：本地HTTP RPC、上传/转换/预设。

**当前限制**：

- GUI导出三格式中没有可直接安装的BDS发布包；`.mcproj`只是中间JSON，不可直接上线。
- 内置映射覆盖不足；蒙德城166MB mcproj报告120未知ID；不要直接上线缺块结果。
- Electron/PyInstaller/Edge启动分发尝试多轮仍不稳定。用户临时使用`electron\dist-nonadmin\win-unpacked\MC Structure Studio.exe`，但不是可靠通用发行物。后续若接手桌面端，建议重做可靠打包，不要继续叠启动器。
- GUI目前不是LM投影更新入口；LM更新走`work\LM_1.0.14`源码/brpak。

---

## 9. 已完成/未完成边界

### 已完成或实机确认

- 橘子洲专用大型单材质LOD可用（revision64）：131 section overview + 3140 slices，总overview+cuboid19661，平铺UV、中性色、HUD、层切换。
- 列车多材质转换和游戏内显示；官方纹理部分成功。
- 1.0.9基线的GUI/HUD/共享/假人交互兼容用户验收。
- 冷更新brpak流程和实际服务器部署。
- 在线热操作：移动、分层、样式、显隐、共享编辑、旋转（待修缺陷）。

### 未完成

- 旋转后个别节错乱未定位。
- 1.0.14碰撞改善未完整验收。
- 无真热更新；新增结构/改脚本/贴图仍需冷更新、玩家重连。
- 星穹列车与橘子洲不在一个包中：当前star rail包只含列车；p8旧存档会MISSING_STRUCTURE，revision64备份仍在`dist\orange_island_pack_rev64_backup`。
- 普通多结构一键发布CLI尚未封装；现有`proj convert`可逐个追加同out，但可能覆盖用户修复版脚本，需以修复基线重新封装。
- 月亮魔女小屋、铃兰已下载分析，尚未纳入列车集合发布。
- 蒙德城等超大复杂建筑未支持。
- GUI可靠分发与一键BDS导出未完成。
- 完整规则/状态/全部官方贴图仍未达100%。

---

## 10. 构建、版本与发布流程

### 10.1 修改源码

只在`work\LM_1.0.14\lm`或`rp`改。不要编辑冻结baseline或直接从旧`src/runtime`复制。

改版本时必须同步：

1. `lm/manifest.json`：header.version、modules.version（data/script）、依赖RP的version；
2. `rp/manifest.json`：header.version、modules.version；
3. `lm/scripts/generated_catalog.js`开头CATALOG的revision、packVersion；
4. 测试里硬编码版本（如test-hud.cjs）。
5. 资源包内容变化一定要升版本，否则客户端按UUID+版本缓存不重新下载。

### 10.2 跑测试

```powershell
$node='<user>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
cd lm-projection\work\LM_1.0.14
& $node test-backend.cjs
& $node test-hud.cjs
& $node test-panel.cjs
```

3个脚本目前均PASS（1.0.14只重跑了受版本影响的test-hud；代码改动前1.0.13三套全PASS）。测试是脚本模拟/纯函数，不等于实机。

### 10.3 官方PackOptimizer打包

不要直接在Windows Temp作为输入（历史exit7）。在work目录staging：

```text
build\<name>\input\lm_projection_bp   ←复制 lm
build\<name>\input\lm_projection_rp   ←复制 rp
build\<name>\output\                  ←空
build\<name>\config.json
```

config：

```json
{
  "input_directory":"C:/.../build/<name>/input",
  "output_directory":"C:/.../build/<name>/output",
  "verbose_logging":false
}
```

运行：

```powershell
Push-Location workspace\.cache\bds\server-1.26.71.1
.\bedrock_server.exe "PackOptimizerConfigPath=...\config.json"
Pop-Location
```

输出：

```text
output\lm_projection_bp\lm_projection_bp.brpak
output\lm_projection_rp\lm_projection_rp.brpak
```

用zipfile校验testzip/manifest.version；写入新`Desktop\修复\LM投影_<版本>_<主题>\BDS`，再按用户偏好通知，除非用户要求不要覆盖桌面根旧包。

### 10.4 部署到BDS

1. 控制台`stop`，确认BDS退出；备份世界+BP/RP。
2. 替换：
   - `behavior_packs\lm_projection_bp\lm_projection_bp.brpak`
   - `resource_packs\lm_projection_rp\lm_projection_rp.brpak`
3. 当前世界`worlds\<world>\world_behavior_packs.json`仅更新LM：
   - UUID`a847b3b0-2f5e-4fa3-9e1a-62d5b3c10001`，version当前目标`[1,0,14]`
4. `world_resource_packs.json`：
   - UUID`a847b3b0-2f5e-4fa3-9e1a-62d5b3c10002`，version`[1,0,14]`
   保留其他附加包条目。
5. 启动，玩家重连下载RP；不要同UUID同时加载两版本。

本地LM测试服：`dshh\.cache\bds\server-1.26.71.1`，曾用端口19134（catppt另占19133），wrapper`bds\live-wrapper.mjs`后台启动，日志`live-server-showcoords.log`，控制队列`live-command-queue.txt`。截至交接，本地服最后一次部署为1.0.13（旋转测试），1.0.14只完成打包/桌面交付，不代表本地已重启到1.0.14。接手重新确认运行进程/端口。

---

## 11. 推荐后续路线

按优先级：

1. **先修旋转单节错乱**：日志诊断、全actor事务重建、0/90/180/270压力测试；没有验证前不要继续在这套刚体旋转上叠功能。
2. **实机验证1.0.14碰撞修复**：投影显示时在表面放置/挖掘/右键容器等，测不同角度与密集区域。
3. **整理发布源**：把1.0.14工作源码、测试、构建脚本纳入git或版本目录；写可重复打包脚本，避免手工改manifest。
4. **多结构发布**：在保留1.0.14修复前提下，提供CLI批量导入多个中小型结构到同一catalog/一套BP/RP；当前`proj convert`默认旧runtime生成器不可直接覆盖修复版。
5. **真实纹理补齐与报告**：列车52/95程序回退，逐项映射官方PNG；保留来源清单。
6. **GUI**：将其定位为检查/中间转换，或重做稳定桌面分发；不要让它直接加载旧LM运行时。
7. 热更新/通用可缩放图元仅做独立实验，不作为当前生产承诺。

---

## 12. 交接检查清单

- [ ] 从`baselines\LM_1.0.9`确认冻结基线未被改。
- [ ] 从`work\LM_1.0.14`确认manifest版本1.0.14。
- [ ] 跑三套Node测试；检查zip包内 `entities/lm_ghost.json`碰撞箱0.001。
- [ ] 找到最新`修复\LM投影_1.0.14_放置碰撞修复\BDS`两个brpak。
- [ ] 备份目标世界、两份清单、当前BP/RP后才部署。
- [ ] 先单机/测试服测试旋转与放置，保留1.0.9回滚包。
- [ ] 不要覆盖`修复`里WeaponInspect 1.11.11与FFPP1207/用户验收修复，除非明确在改那些项目。

