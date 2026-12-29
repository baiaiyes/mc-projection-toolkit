# 从 MC Structure Studio 导出到服务器冷更新

第一阶段 GUI 是纯转换器，不直接改运行中的服务器。推荐在维护窗口执行：

1. 在 GUI 导入原文件，映射页确认/补充映射，转换导出页选择 `.mcstructure` 或 `.mcproj`，设置输出目录和文件名。
2. 普通投影封套使用现有离线管线转换并打包（示例路径按实际项目调整）：
   ```powershell
   $node='node'
   cd <workspace>/lm-projection
   & $node bin\proj.mjs convert "<GUI导出的文件.mcstructure>" --name my_structure --out dist\my_pack --axes auto
   & $node bin\proj.mjs validate --pack-dir dist\my_pack
   & $node bin\proj.mjs brpak --pack-dir dist\my_pack --bds "<bds>" --force
   ```
3. 停服：控制台发送 `stop`，等待 `Quit correctly`，确认 bedrock_server 退出。
4. 冷部署：
   ```powershell
   & $node bin\proj.mjs deploy --pack-dir dist\my_pack --server "<bds>" --world LMFlatTest --brpak --require-resource-pack
   ```
5. 重启 BDS，客户端重连下载资源包，在木棍面板新建投影。

注意：当前测试服部署的是橘子洲专用大型LOD包 `orange_island_pack`。用普通封套整体替换后 `p8` 状态仍保存在世界，但 `orange_island` 不在新包内会休眠为 `MISSING_STRUCTURE`；保留橘子洲与新增普通结构同时存在需要后续合并打包入口。部署不会修改世界存档或玩家库存。
