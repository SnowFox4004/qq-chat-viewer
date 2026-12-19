# QQ Chat Viewer (`qq-chat-viewer`)

一个现代化、隐私优先、支持桌面端与移动端浏览的本地 **QQNT 聊天记录 Web 查看器**。基于 **FastAPI + SQLite FTS5 + React 19 + TypeScript + Tailwind CSS** 构建，底层复用 [Tealina28/QQNT_Export](https://github.com/Tealina28/QQNT_Export) 解析引擎。

> [!IMPORTANT]
> **严格只读 & 100% 本地运行**：所有原始 QQ 数据库（`nt_msg.db` 等）均以只读模式打开，绝不修改原文件；索引库与转码缓存仅保存在本地 `./data/`（已加入 `.gitignore`）。

## 主要特性

- **仿 QQ NT 界面与移动端适配**：支持浅色/深色主题、会话分类（私聊 / 群聊 / 我的设备）、左右气泡区分、实时自动加载上下文、无抖动锚点定位。
- **高效检索与定位**：
  - `Ctrl+K` 毫秒级全文搜索（SQLite FTS5 Trigram + 短词回退），一键跳转原上下文。
  - 交互式热度月历，支持年份/月份快速切换与首末日直达。
  - 按消息类型（图片/表情、文本、引用、语音、视频、文件、合并转发、卡片、系统通知、通话）、发送者、日期区间组合筛选。
  - 引用消息多策略精准回跳。
- **原生级媒体与表情体验**：
  - **图片/表情包自动区分**：CRC64 多级定位本地缓存（`chatraw` → `chatimg` → `chatthumb_hd` → `chatthumb`），魔数识别 GIF/WebP 动图；缓存缺失时展示优雅的占位卡片（不暴露无意义 MD5）。
  - **原生相册级灯箱**：三槽跟手左右滑动切图、自动按「图片/视频」与「表情包」分类浏览、内置视频播放、双指捏合 / 滚轮 / 双击聚焦缩放与自由拖动、一键精准定位回聊天流。
  - **原生 QQ 小表情**：自动从本地 `MobileQQ/emoji/res/nt_yellow_face_cache` 解析 APNG/GIF/PNG 系统小黄脸。
  - **语音 / 视频 / 文件 / 头像**：支持腾讯 SILK 语音按需转码为 WAV 缓存播放、本地头像解析（`head/_hd` 与 `nt_data/avatar`）。
- **可视化导入向导**：内置「数据源与导入」面板，支持手动输入或系统弹窗选择目录、实时路径合法性校验、8 阶段进度条、吞吐速度与媒体命中率统计。

## 快速开始

### 1. 环境要求
- Python 3.11+（推荐安装 [uv](https://docs.astral.sh/uv/)）
- Node.js 20+（pnpm 或 npm，用于构建前端）
- 已解密的 QQNT 明文数据库目录（至少包含 `nt_msg.db`，可选含 `profile_info.db`、`group_info.db`、`emoji.db`）

### 2. 获取解析引擎 `QQNT_Export`
将 `Tealina28/QQNT_Export` 克隆到 `./vendor/QQNT_Export`（系统启动后会自动探测该路径，也可在网页端自行指定任意目录）：

```bash
git clone https://github.com/Tealina28/QQNT_Export.git vendor/QQNT_Export
```

### 3. 一键启动

**Windows (PowerShell)：**
```powershell
# 仅本机访问 (http://127.0.0.1:8765)
.\start.ps1

# 允许同一局域网下的手机/平板访问 (0.0.0.0:8765)
.\start.ps1 -Lan
```

**macOS / Linux：**
```bash
chmod +x start.sh
./start.sh          # 仅本机访问
./start.sh --lan    # 允许局域网/手机访问
```

### 4. 配置数据源并导入
1. 打开浏览器访问 `http://127.0.0.1:8765`。
2. 首次启动会自动弹出「数据源与导入」窗口，选择你的明文数据库目录（必填）及本地媒体缓存目录（图片、语音、短视频、文件、头像，均为可选）。
3. 校验通过后点击「保存配置」→「开始导入」，等待数秒建立本地索引库即可开始浏览。

> 也可以复制 `config.example.toml` 为 `config.local.toml` 手动配置。

## 环境变量（可选）

| 变量名 | 说明 | 默认值 |
| --- | --- | --- |
| `QQ_VIEWER_HOST` | 监听地址（`127.0.0.1` 或 `0.0.0.0`） | `127.0.0.1` |
| `QQ_VIEWER_PORT` | 监听端口 | `8765` |
| `QQ_VIEWER_CONFIG` | 自定义配置文件路径 | `./config.local.toml` |
| `QQ_VIEWER_DATA_DIR` | 索引库与语音转码缓存目录 | `./data` |

## 致谢与许可

- 数据库与 Protobuf 消息解析复用 [Tealina28/QQNT_Export](https://github.com/Tealina28/QQNT_Export)。
- 本项目基于 [MIT License](./LICENSE) 开源。请仅用于浏览与备份**你自己的**合法聊天记录数据，勿用于任何侵犯他人隐私的用途。
