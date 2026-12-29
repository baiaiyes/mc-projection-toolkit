# MC Structure Studio

离线 Windows 桌面结构/投影转换器（第一阶段，不含游戏内渲染或 BDS 运行时）。

## 运行与打包

```bat
python -m pip install -r requirements.txt
python -m app.main
build_windows.bat
```

输出为 `dist\MCStructureStudio.exe`（单文件、无控制台）。桌面壳使用 Windows 自带 Microsoft Edge 的离线 `--app` 窗口 + 仅监听 `127.0.0.1` 随机端口的Python本地RPC；不访问外网。之所以不采用pywebview打包：其Windows后端依赖pythonnet，在本机PyInstaller onefile/onedir中均无法解析.NET混合程序集，因此改成不依赖pythonnet的稳定方案。

## 支持格式

- `.mcstructure` Little-Endian NBT，含 format v1/v2、内部 zlib 压缩 structure、`block_indices`主索引、palette.default.block_palette、block_position_data、entities。
- Java `.nbt` gzip Big-Endian，读取 DataVersion/size/palette/blocks/entities。
- Litematica `.litematic` v5–v7 导入，gzip Big-Endian、多Region可合并、带符号Size、tight LSB位流。**第一阶段不支持Litematica导出**，目标页明确禁用并报错，不会伪装成功。
- `.mcproj` UTF-8 JSON canonical，可重新打开并导出。
- **多片拼合工作台**：可一次添加多个结构片；按每片占用率俯视轮廓显示，鼠标拖动X/Z，输入X/Y/Z整数偏移，↑↓调整覆盖优先顺序。读取到Bedrock `structure_world_origin` 时按相对世界原点自动摆放，否则自动横向排列。合并以所有片声明尺寸的并集归一化到`[0,0,0]`；非空气重叠默认报错，可选后放覆盖或先放优先；拼合后成为当前canonical，可直接预览、映射、旋转/镜像并导出。界面显示简化足迹轮廓，不替代真实分层预览。

格式识别先检查gzip魔数并从NBT根字段判断；不只看扩展名。损坏/不支持文件明确报错。

## 转换能力与限制

- 目标：Bedrock `.mcstructure`、Java gzip `.nbt`、`.mcproj`。
- 映射含常见完整方块、台阶、楼梯、门/活板门、原木轴、chain/end_rod/water/nether_portal状态的基础转换。
- 未知方块可见于映射页和报告。策略：跳过（默认）、洋红混凝土占位、立即报错。
- 旋转/镜像目前精确变换方块坐标和尺寸；**不会重写所有方向状态**，方向状态可能成为警告，属于已知限制。
- 跨格式不是逐字节无损；颜色、连接状态、部分state/metadata可能近似；方块实体保留NBT并写回目标支持位置；实体只写目标支持的基础结构。
- `mcstructure`写出使用format_version 1未压缩结构；客户端/服务器兼容性需按目标游戏版本验收。

## 映射预设

映射页可按Java方块ID编辑目标Bedrock ID，保存到 `%APPDATA%\MCStructureStudio\mappings.json`（不可写时回退到系统临时目录），或导入/导出JSON。值为字符串ID或 `{"id":"...","states":{}}`。

## 测试

```bat
python -m pytest -q
```

`samples` 含真实 Litematica/Bedrock/Java 样本，以及3×4×5往返样本。测试覆盖三格式读取、Java→Bedrock→Java、尺寸/坐标、未知策略、坏文件拒绝。

## 已知限制

- 无原版Mojang贴图；预览使用自生成色块。
- Litematica源实体/方块实体保留在canonical/mcproj，写入其它格式支持程度有限。
- GUI单文件版支持HTML5拖放/文件选择（文件只经本机回环地址交给Python解析器）；需要 Windows 10/11 的 Microsoft Edge 桌面组件（WebView2环境通常已安装Edge）。
- 大结构预览为简化的2D分层等距色块，不用于证明游戏内渲染。
- 多片拼合只在俯视图拖动X/Z，Y高度用数字精确输入；拼合结果按方块重叠检测，不自动猜测无world origin文件的拼接关系。应在拖拽后先用分层预览和拼合报告确认。
- 同一临时Edge应用profile同时只建议打开一个Studio窗口；关闭该应用窗口后后台exe会退出。
