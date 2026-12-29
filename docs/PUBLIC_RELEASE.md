# 公开发布范围

此仓库按维护者选择，仅公开源码、测试、文档和构建脚本。

## 刻意排除

| 内容 | 原因 |
|---|---|
| `*.brpak`, `*.exe`, `.mcaddon`, `.mcpack` | 二进制发布物，不适合源码仓库 |
| `rp/textures`, `rp/models` | 含Mojang官方PNG或由用户投影生成的几何资产 |
| `generated_catalog.js` | 由完整模型/贴图构建生成的数据 |
| 世界存档、备份、用户下载投影 | 私人数据及第三方版权 |
| `node_modules`, `build`, `dist`, 缓存 | 可重建产物 |

## 继续开发时

不要将官方PNG从 `bedrock-samples` 直接提交到Public仓库。若项目需要完整可运行版本，请使用Release附件或Private制品库，并在发布前确认Minecraft EULA与资源再分发条款。

不要提交本机绝对路径日志、xuid、UUID标识以外的凭据、access token、SSH私钥。
