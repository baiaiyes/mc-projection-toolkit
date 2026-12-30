# LM 1.0.16 服内框选和回导

## 1  安装初始包

先备份世界、原包和两份清单，停服。将 BDS 文件夹的两个 brpak 分别放进服务器 behavior_packs\lm_projection_bp 和 resource_packs\lm_projection_rp，替换旧版，避免同 UUID 的包重复加载。世界目录 world_behavior_packs.json 和 world_resource_packs.json 只改 LM 对应条目的 version 为 [1,0,16]，保留其他包。行为包 UUID 末尾 10001，资源包末尾 10002。确认 server.properties 中 content-log-console-output-enabled=true。已有模组和存档保持原样。

回导工具适用于 Windows、Node.js 24、BDS 1.26.71.1。启动器优先使用本机已有的 Node，换机器须安装 Node 并加入 PATH。先打开回导工具中的 bds-path.txt，默认是本机 LM 测试服。改成含 bedrock_server.exe 的实际目录，不加引号。打包时需要在 BDS 上一级创建临时文件夹，如路径含中文或无写权限，可将 LM_STAGE 环境变量指向已有的可写英文目录。

## 2  选区导出

推荐用“开服并自动保存选区.cmd”启动 BDS。同一服务器只能启动一次，已有进程时请先正常停服。控制台执行 tag 玩家名 add lm:admin，仅给可信管理员。此标签也有 LM 其他管理权限。撤销用 tag 玩家名 remove lm:admin。

对准建筑的两个对角方块，依次输入以下命令。两个角都算在内，可以反向选择。

    /lm:pos1
    /lm:pos2
    /lm:frame
    /lm:export my_house

也可用 /lm:pos1 100 64 200 和 /lm:pos2 119 75 219 精确选点。/lm:frame 再次显示粒子边框和尺寸。选点后走动不会改变选区，离线或 /lm:clearbox 会清空。名称用小写字母开头，只用小写字母、数字、下划线，最多 32 位，避免 Windows 保留名和已有结构名。

控制台显示“已保存”后，在回导工具的 exports\导出编号 下找到 my_house.mcstructure。控制台输入 stop 正常停服。若使用面板或自有启动器，保留含所有 LMBOX1 分片的完整 BDS 控制台日志，下载后也能直接拖入转换。仅保存结构时拖到“仅提取结构文件.cmd”。一个日志含多个任务时默认取最后一组，也可在工具目录执行 node convert.mjs "日志路径" 导出编号。请仅处理可信日志，日志含建筑坐标和数据，不要公开上传。

## 3  生成并回导

把 .mcstructure 或完整日志拖到“拖入日志或结构生成投影包.cmd”。等待校验成功，output 最新目录含 BDS 双包、安装说明、结构文件和 reports 转换报告。首次生成 1.0.17，以后自动递增。只部署 BDS 双包，按本次安装说明更新世界清单。备份后停服替换，重启并让客户端重新下载资源包。用木棍打开“新建投影”选择 my_house，或输入 /lm:place my_house 100 64 200。新投影默认单层，使用 /lm:mode p2 full 显示全部，p2 替换成创建时返回的编号。

持续使用同一份回导工具，保留并备份 library.json。它记录上次成功生成的所有结构与版本，丢失后新包会从只有列车的 1.0.16 开始。不要同时启动两次转换。同名会阻止覆盖，可以给 .mcstructure 改名再拖入。回退时一并恢复原包、世界清单和相应的 library.json。

## 边界

每边不超过 64 格，非空气最多 32768 个，状态最多 4096 种。需加载整个选区，单次一个导出任务。导出仅用于投影，包含主层方块名称和状态，不保存生物、箱内物品、告示文字、方块实体数据或独立含水层。部分形状或材质可能近似，可查 reports。模型复杂度仍受转换器限制。若需要指定本地材质包，可将 LM_TEXTURES 环境变量设为已解压的资源包目录。此流程需要服外打包并重启 BDS。

独立服已验证导出、文件还原、回导加载和投影创建，客户端准星、粒子、画面和放置手感需进游戏验收。
