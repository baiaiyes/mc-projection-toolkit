# 灵幕投影 v1.0.29 源码快照

> 含水方块与准星：含水状态保留/识别与准星提示的候选源码（未正式发布）。

## 快照内容

- `runtime/`：1.0.29候选完整运行时脚本、manifest、实体行为定义，以及资源包的动画、渲染控制器、HUD UI和语言文本。
- `workbench/`：1.0.29候选工作台源码：离线转换、工程/结构库、打印索引、服务器、桌面启动与 HTML 界面。
- `tests/`：候选版本验证脚本。

## 构建说明

本目录是历史版本的**源码快照**，不是可直接导入游戏的成品包。`runtime/` 与 `workbench/` 不含：

- Mojang 官方 PNG 与生成的纹理图集/几何模型；
- `generated_catalog.js`、`base/catalog.json`、`rp/entity/lm_ghost.entity.json` 等生成文件；
- 内置 Node 运行时（node.exe/DLL）、`.brpak`/`.mcpack`/`.exe`、世界数据、日志与 `bds-path.txt`。

需要完整运行包时，请用本版本工作台重新生成，或使用维护者本地按许可保存的成品。
