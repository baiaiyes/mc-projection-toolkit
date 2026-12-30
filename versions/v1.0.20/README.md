# 灵幕投影 v1.0.20 源码快照

> 橡木方向：木质方块朝向与显示修正。

## 快照内容

- `runtime/`：由该版本工作台的基础运行时模板整理的行为包/资源包源码；打包时生成的 geometry/catalog/entity映射和纹理不在仓库内。
- `workbench/`：该版本工作台的离线转换、项目/打印/服务器与界面源码。

## 构建说明

本目录是历史版本的**源码快照**，不是可直接导入游戏的成品包。`runtime/` 与 `workbench/` 不含：

- Mojang 官方 PNG 与生成的纹理图集/几何模型；
- `generated_catalog.js`、`base/catalog.json`、`rp/entity/lm_ghost.entity.json` 等生成文件；
- 内置 Node 运行时（node.exe/DLL）、`.brpak`/`.mcpack`/`.exe`、世界数据、日志与 `bds-path.txt`。

需要完整运行包时，请用本版本工作台重新生成，或使用维护者本地按许可保存的成品。

## 版本说明

- [LM投影_1.0.20_橡木方向_服务器双包版__服务器更新说明.txt](../../docs/releases/LM投影_1.0.20_橡木方向_服务器双包版__服务器更新说明.txt)
