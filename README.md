# 灵幕投影（LingMu Projection，LM）

> MC Projection Toolkit

Minecraft Bedrock 投影工具链的公开源码快照：包括离线结构转换器 `lm-projection`、其运行时行为/资源脚本，以及 `MC Structure Studio` 的桌面转换核心与前端。

## 当前重点版本

- 当前公开源码：**1.0.29 候选工作台源码**，最近正式交付说明为 **1.0.28 坐标微调工作台**。运行时脚本来自1.0.29候选构建的完整源目录，生成的数据catalog、纹理与包体不随仓库分发。
- 历史版本源码已按版本归档到 [`versions/`](versions/README.md)：包含 1.0.7、1.0.9、1.0.14～1.0.29 共 18 个版本；1.0.10～1.0.13 本机只有成品 brpak，暂无源码可上传。
- 星穹列车 `star_rail_express`：267×31×38，29,306 个非空气方块，125种方块ID，361种调色板状态，2100 geometry，93,180 cuboid。
- 1.0.15起重构为实体避让、打印安全、坐标微调、资源识别、投影工程/多模式工作台等；详见 `docs/releases` 与交接文档。
- 1.0.29是“含水方块与准星”候选源码；1.0.28是最后一次给出的正式工作台说明。未在仓库内附运行所需二进制、模型和纹理。

## 公开仓库不包含什么

这是 Public 源码/文档/构建脚本仓库，不含：

- Mojang官方原版PNG纹理及其打包产物（再分发需自行确认许可）；
- `.brpak`、exe、node_modules、PyInstaller/Electron构建目录；
- 世界存档、备份、用户下载的投影原文件、生成后的 geometry/catalog；
- 本机路径日志、凭据或任何访问令牌。

因此 clone 后不能直接运行游戏内投影；需要用完整受许可资源按文档构建。完整冻结基线、构建产物与测试证据保存在维护者本地 `artifacts/repair`。

## 目录

| 路径 | 内容 |
|---|---|
| `lm-projection/src`, `bin`, `test` | Node离线转换器源码、CLI、回归测试（旧通用编译部分） |
| `lm-projection/runtime/lm` | 1.0.29候选完整运行时脚本（含printer/selection/site/resources等）、manifest、实体行为定义；不含生成的catalog |
| `lm-projection/workbench` | 1.0.29候选投影工作台：离线转换/工程库/打印索引/服务器与HTML界面源码；不含node.exe/DLL、基础库catalog、纹理图集 |
| `lm-projection/runtime/rp` | 资源包manifest、动画/渲染控制器、HUD UI、语言文本源码；不含geometry/entity映射和PNG |
| `mc-structure-studio/app` | Python NBT/结构核心、canonical、映射、导出、拼合、pywebview API和离线HTML/CSS/JS前端 |
| `mc-structure-studio/tests` | Python核心测试 |
| `docs/DEVELOPMENT_HANDOFF.zh-CN.md` | 截至1.0.14的开发交接架构；旧，但原理/发行流程有参考价值 |
| `docs/releases` | 1.0.7、1.0.9、1.0.10与1.0.15～1.0.28修复目录中的脱敏版本说明 |
| `versions/` | 按版本归档的源码快照索引，每版含运行时、工作台（1.0.16起）、测试与说明链接；见 [`versions/README.md`](versions/README.md) |
| `docs/PUBLIC_RELEASE.md` | 公开发布范围与资产许可说明 |

## 开发入口

先读 [开发交接文档](docs/DEVELOPMENT_HANDOFF.zh-CN.md)。维护者本地完整项目路径和交付流程记录在其中，使用相对路径描述公开仓库。

离线转换器测试（示例需要Node）：

```powershell
cd lm-projection
node --test "test/*.test.mjs"
```

运行时纯规则测试：

```powershell
cd lm-projection/runtime
node test-backend.cjs
node test-hud.cjs
node test-panel.cjs
```

这些运行时测试是脚本模拟/纯函数检查，不等于实机验收，且部分检查依赖本机完整基线包文件。

桌面转换核心：

```powershell
cd mc-structure-studio
python -m pip install -r requirements.txt
python -m pytest -q
```

桌面GUI仍是原型，Electron/PyInstaller分发不稳定；当前可靠用途是离线解析、检查和中间转换，不应直接用于生产一键发布。

## 已知关键问题

1. 运行时旋转对minimal单朝向模型生效，但用户实机截图中有一节内部错乱，原因未确认。
2. 幽灵碰撞箱缩小到0.001改善放置交互，但尚未完整实机验收。
3. 尚无可靠热更新；新增结构/改脚本/改贴图仍需冷更新。
4. 大型单材质橘子洲LOD与中小型列车精细包尚未合并为单发布包。
5. 仅部分使用真实原版纹理；其余为程序回退近似。

## 许可与第三方内容

本仓库不附第三方游戏二进制、世界备份、用户投影文件或原版贴图。Minecraft相关名称与资源归其权利人；第三方项目各自遵循其许可证。
