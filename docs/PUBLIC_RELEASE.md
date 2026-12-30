# 公开发布范围

此仓库按维护者选择，仅公开源码、测试、文档和构建脚本。

## 刻意排除

| 内容 | 原因 |
|---|---|
| `*.brpak`, `*.exe`, `.mcaddon`, `.mcpack` | 二进制发布物，不适合源码仓库 |
| `rp/textures`, `rp/models` | 含Mojang官方PNG或由用户投影生成的几何资产 |
| `generated_catalog.js` | 由完整模型/贴图构建生成的数据 |
| `base/catalog.json`、`rp/entity/lm_ghost.entity.json` | 打包/构建时生成的catalog与实体映射 |
| `bds-path.txt`、`runtime/node.exe`、DLL、日志 | 本机绝对路径、内置运行时或测试输出 |
| 世界存档、备份、用户下载投影 | 私人数据及第三方版权 |
| `node_modules`, `build`, `dist`, 缓存 | 可重建产物 |

## 继续开发时

不要将官方PNG从 `bedrock-samples` 直接提交到Public仓库。若项目需要完整可运行版本，请使用Release附件或Private制品库，并在发布前确认Minecraft EULA与资源再分发条款。

不要提交本机绝对路径日志、xuid、UUID标识以外的凭据、access token、SSH私钥。

## 按版本归档

`versions/` 下按版本号保存本机可找到源码的历史快照。当前包含 1.0.7、1.0.9、1.0.14～1.0.29；1.0.10～1.0.13 在本机只有 brpak 成品，没有源码，因此未建立空快照。每个版本目录的 `README.md` 说明来源与范围，`tests/` 为历史测试脚本，可能依赖对应版本的完整运行包或本地 BDS。

各版本快照都遵循同一排除规则：不包含官方PNG、生成的geometry/catalog、内置运行时二进制、成品包、世界存档、日志和本机路径。因此 `versions/` 是历史源码存档，不是可直接导入游戏的发布包。
