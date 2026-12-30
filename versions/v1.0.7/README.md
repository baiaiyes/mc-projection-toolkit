# 灵幕投影 v1.0.7 源码快照

> 早期运行时：木棍控制面板、跟随移动、共享操作、HUD/FFPP 兼容。

## 快照内容

- `runtime/`：以该版本源码包/源码目录整理的运行时代码（行为包脚本、实体定义，资源包清单、渲染控制器与HUD界面等）。
- `tests/`：该版本附带的历史测试脚本。

## 构建说明

本目录是历史版本的**源码快照**，不是可直接导入游戏的成品包。`runtime/` 与 `workbench/` 不含：

- Mojang 官方 PNG 与生成的纹理图集/几何模型；
- `generated_catalog.js`、`base/catalog.json`、`rp/entity/lm_ghost.entity.json` 等生成文件；
- 内置 Node 运行时（node.exe/DLL）、`.brpak`/`.mcpack`/`.exe`、世界数据、日志与 `bds-path.txt`。

需要完整运行包时，请用本版本工作台重新生成，或使用维护者本地按许可保存的成品。

## 版本说明

- [LM投影_1.0.7__使用与安装.md](../../docs/releases/LM投影_1.0.7__使用与安装.md)
