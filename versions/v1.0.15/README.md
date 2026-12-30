# 灵幕投影 v1.0.15 源码快照

> 实体避让：幽灵实体停到投影外，用 lm:lift 与 animation.lm.align 反向对齐。

## 快照内容

- `runtime/`：行为包脚本/实体定义与资源包清单、动画、渲染控制器、HUD界面；此阶段尚无独立工作台源码。
- `tests/`：该版本的运行时模拟与放置验证脚本。

## 构建说明

本目录是历史版本的**源码快照**，不是可直接导入游戏的成品包。`runtime/` 与 `workbench/` 不含：

- Mojang 官方 PNG 与生成的纹理图集/几何模型；
- `generated_catalog.js`、`base/catalog.json`、`rp/entity/lm_ghost.entity.json` 等生成文件；
- 内置 Node 运行时（node.exe/DLL）、`.brpak`/`.mcpack`/`.exe`、世界数据、日志与 `bds-path.txt`。

需要完整运行包时，请用本版本工作台重新生成，或使用维护者本地按许可保存的成品。

## 版本说明

- [LM投影_1.0.15_实体避让__更新与测试说明.md](../../docs/releases/LM投影_1.0.15_实体避让__更新与测试说明.md)
