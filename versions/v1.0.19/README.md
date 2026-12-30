# 灵幕投影 v1.0.19 源码快照

> 不停服追加与服务器双包版：热追加、基岩服务器工作台。

## 快照内容

- `runtime/`：由该版本工作台的基础运行时模板整理的行为包/资源包源码；打包时生成的 geometry/catalog/entity映射和纹理不在仓库内。
- `workbench/`：该版本工作台的离线转换、项目/打印/服务器与界面源码。
- `tests/`：该版本的工作台验证脚本。

## 构建说明

本目录是历史版本的**源码快照**，不是可直接导入游戏的成品包。`runtime/` 与 `workbench/` 不含：

- Mojang 官方 PNG 与生成的纹理图集/几何模型；
- `generated_catalog.js`、`base/catalog.json`、`rp/entity/lm_ghost.entity.json` 等生成文件；
- 内置 Node 运行时（node.exe/DLL）、`.brpak`/`.mcpack`/`.exe`、世界数据、日志与 `bds-path.txt`。

需要完整运行包时，请用本版本工作台重新生成，或使用维护者本地按许可保存的成品。

## 版本说明

- [LM投影_1.0.19_不停服追加__使用说明.md](../../docs/releases/LM投影_1.0.19_不停服追加__使用说明.md)
- [LM投影_1.0.19_服务器双包版__服务器更新说明.txt](../../docs/releases/LM投影_1.0.19_服务器双包版__服务器更新说明.txt)
