# Resonance — 本地优先的桌面音乐播放器

一个面向「自己管理本地曲库」的桌面播放器。首版聚焦 **本地播放 + 曲库**：扫描文件夹、解析元数据与封面、舒适地浏览与播放。

当前状态：工程骨架、主进程、曲库、播放引擎、完整界面、FFmpeg 兜底解码均已实现，并通过类型检查、生产构建、启动冒烟与端到端转码/播放验证。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Electron 45 + 自定义无边框标题栏（Windows 原生 overlay） |
| 渲染层 | React 19 + TypeScript + Rsbuild 2 |
| 状态管理 | Zustand 5 |
| 元数据 | `music-metadata` 12（ID3 / FLAC / Vorbis 标签 + 内嵌封面） |
| 兜底解码 | FFmpeg 4.1（预编译二进制，随应用分发，仅在原生不可解码时启用） |
| 列表性能 | `@tanstack/react-virtual`（万首曲目虚拟滚动） |
| 图标 / 字体 | Phosphor Icons、Geist / Geist Mono（自托管，SIL OFL） |
| 主进程打包 | esbuild（bundle，不依赖运行时 node_modules） |
| 打包分发 | electron-builder 26（NSIS） |
| 包管理 | pnpm 12 + Node >= 22 |

设计语言：克制、偏暗的工具感，原生 CSS 设计令牌，暗/亮双主题，完整空/加载/错误状态，尊重 `prefers-reduced-motion`。

---

## 快速开始

```bash
pnpm install          # 安装依赖（postinstall 会把 FFmpeg 二进制拷到 resources/ffmpeg/）
pnpm dev              # Rsbuild 开发服务器 + Electron 热启动（http://localhost:5273）
pnpm build            # 生产构建：dist/（渲染层）+ dist-electron/（主进程）
pnpm start            # 启动已构建的应用
pnpm typecheck        # TypeScript 类型检查
pnpm smoke            # 冒烟测试：渲染层挂载 + 托盘三链路 + 混音器信号 → 自动退出
pnpm smoke --transcode <文件>   # 额外校验 FFmpeg 转码、缓存命中与协议播放
pnpm smoke --shot[=light]       # 打开混音器并截图到 .smoke-mixer*.png（视觉回归用）
pnpm dist             # 打包 Windows 安装包（需可访问 electron 下载镜像）
```

首次安装若 Electron 二进制下载受阻，可用国内镜像：

```bash
cd node_modules/electron && ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" node install.js
```

---

## 首版已实现功能

**曲库**
- 选择多个音乐文件夹，递归扫描（跳过 `node_modules`、系统目录等）
- 增量更新：按 `mtimeMs` + 文件大小跳过未变更文件，支持新增/更新/移除统计
- 移除音乐目录时同步清理其曲目与封面缓存
- 索引持久化到用户数据目录 `library.json`，封面单独落盘

**元数据**
- 标题、艺术家、专辑、专辑艺术家、流派、年份、轨号/碟号、时长、码率、采样率、编码、无损标记
- 内嵌封面提取，缺失时显示占位封面

**浏览**
- 歌曲列表（虚拟滚动）、专辑网格、最近播放三个视图
- 标题/艺术家/专辑实时搜索，无结果状态
- 曲目右键（或菜单）在文件管理器中定位

**播放**
- 播放/暂停、上一曲/下一曲、进度条 seek、音量/静音
- 随机播放、循环模式（关闭 / 列表循环 / 单曲循环）
- 播放队列、播放历史、解码失败的错误提示与恢复
- **非原生格式兜底**：APE / WMA / AIFF / DSD / MKA 等由 FFmpeg 转码为 FLAC 缓存后播放，播放条显示解码进度

**混音器**
- 10 段图示均衡（31 Hz – 16 kHz，±12 dB，推子双击归零）
- 前级增益（±12 dB，可为提升的频段留出余量）、声道平衡（L/C/R）
- 6 个预设：平直、流行、摇滚、古典、人声、低频增强（预设自带前级补偿，避免削波）
- 旁路开关用于 A/B 对比，输出电平表跟随实际信号
- 设置持久化到本地，下次启动自动恢复

**体验与工程**
- 暗/亮主题切换，并同步 Windows 原生标题栏配色
- 系统托盘：显示当前曲目、播放/暂停/上一首/下一首、显示窗口、退出
- 关闭窗口即收进托盘（不退出），托盘单击唤回窗口
- 键盘快捷键，输入框聚焦时自动让行
- `contextIsolation` + `sandbox: true` + CSP + `contextBridge` 白名单，渲染层不接触 Node

### 键盘快捷键

| 按键 | 行为 |
|---|---|
| `Space` | 播放 / 暂停 |
| `Ctrl + →` / `Ctrl + ←` | 下一曲 / 上一曲 |
| `→` / `←` | 快进 / 快退 |
| `Esc` | 关闭混音器面板 |

---

## 架构

```
┌─ 渲染进程 (React / Chromium) ────────────────────┐
│  Zustand stores → HTMLAudioElement                │
│    → MediaElementSource → 前级 → 10 段 EQ → 平衡   │
│    → Analyser → 输出                              │
│  contextBridge (window.resonance)                 │
└────────────────── IPC ───────────────────────────┘
┌─ 主进程 (Node / Electron) ───────────────────────┐
│  main.ts        窗口、生命周期、单实例锁            │
│  protocol.ts    app:// 静态资源 + music:// 音频流   │
│  ipc/           曲库扫描、对话框、标题栏、解码、托盘状态 │
│  library/       扫描器 + JSON 索引 + 封面缓存       │
│  decoder/       FFmpeg 兜底：转码 FLAC + 缓存        │
│  tray.ts        系统托盘：菜单、状态镜像、关闭即隐藏   │
└───────────────────────────────────────────────────┘
```

两个自定义协议在 `app.whenReady()` 前注册为 `standard/secure/stream`：

- `app://bundle/...` → 从 `dist/` 提供渲染层静态资源（含路径穿越防护）
- `music://stream?src=<绝对路径>` → 以 **支持 HTTP Range** 的流式响应提供本地音频文件。Range 是 `<audio>` 拖动进度条（seek）能正常工作的前提
- `music://cover/<id>` → 封面图片

`music` 协议额外注册了 `corsEnabled: true`，并在音频响应上带 `Access-Control-Allow-Origin: *`。原因见下一节——少了任何一项，Web Audio 都会把媒体判定为跨源污染并输出静音。

---

## 音频处理链（混音器）

```
HTMLAudioElement
  → MediaElementAudioSourceNode
  → 前级增益 (±12 dB)
  → 10× peaking BiquadFilter (31 Hz … 16 kHz, Q≈1.1)
  → StereoPanner (声道平衡)
  → AnalyserNode (电平表)
  → destination
```

设计取舍：

- **音量/静音仍留在 `<audio>` 元素上**，混音器只做音色塑形。两者独立，键盘音量键和播放条行为不变
- **旁路不是断开图**，而是把所有增益写回平坦值，避免切换时爆音与重连开销
- 参数用 `setTargetAtTime`（20 ms）过渡，拖动推子无 zipper noise
- 电平表在 rAF 里直接写 DOM `transform`，不走 React state——否则 10 个推子会随每帧重渲染
- 设置持久化在 `localStorage`（`resonance.mixer`），并按当前频段数归一化，避免旧数据缺项

**踩过的坑（务必保留）**：给 `<audio>` 设 `crossOrigin="anonymous"` 后，如果自定义协议没有 `corsEnabled: true`，Chromium 会把这个 scheme 当作 opaque origin，`fetch` 直接 `Failed to fetch`、媒体元素报 `NotSupportedError`；即使能加载，`MediaElementAudioSource` 也会输出纯静音。冒烟测试用一段真实正弦波断言 analyser RMS > 0，正是为了钉死这条链路。

---

## 音频解码策略（两段式）

**默认走 Chromium 原生解码，只有它解不了的格式才启用 FFmpeg 兜底。**

目标格式 MP3 / FLAC / M4A / AAC / WAV / OGG / Opus 由 `<audio>` 直接播放，零转码开销、seek 精确。判定依据是扩展名白名单（`shared/constants.ts` 的 `NATIVE_PLAYABLE_EXTENSIONS`）。

调研 [wood3n/biu](https://github.com/wood3n/biu) 时发现，它的 FFmpeg 预编译二进制用于下载时的音视频合成/转封装（`-c copy`），播放本身走 HTML5 `<audio>`。本项目沿用这套思路，并把 FFmpeg 进一步用作**格式兜底**：

```
不支持的格式 → FFmpeg 解码为 FLAC → userData/transcode/<hash>.flac → music://stream 播放
```

选择「预转码缓存」而不是「实时 PCM 流」：

| 方案 | 代价 |
|---|---|
| 实时 PCM + AudioWorklet | 需自建 seek 协议、经 IPC 传 PCM，渲染层复杂度显著上升 |
| **预转码 FLAC 缓存（已采用）** | 首次播放需等待解码；但复用现有 `music://stream`，时长/Range/seek 全部天然可用，二次播放秒开 |

实现要点：

- 转码参数：`-map 0:a:0 -map_metadata 0 -c:a flac -compression_level 5`；DSD 额外 `-ar 88200`（否则 FLAC 保持 2.8MHz 采样率，体积巨大）
- 缓存键 `sha1(路径 | 大小 | mtime)`：源文件变化自动失效；30 天未访问的条目自动清理
- 并发：同一文件复用同一个 ffmpeg 进程，不同文件串行排队（解码很吃 CPU，并发会卡界面）
- 进度：解析 `ffmpeg -progress pipe:1` 的 `out_time_us`，经 IPC 广播到播放条
- 二进制来源：`postinstall` 从 `@ffmpeg-installer/ffmpeg` 拷到 `resources/ffmpeg/`；可用 `RESONANCE_FFMPEG_PATH` 覆盖，或回退到系统 PATH
- 安全：`music://stream` 只允许曲库目录与转码缓存目录下的文件，渲染层无法借协议读取任意磁盘文件

---

## 目录结构

```
music/
├── electron/                 # 主进程（esbuild 打包为 ESM）
│   ├── main.ts               # 窗口 / 生命周期 / 单实例锁
│   ├── preload.ts            # contextBridge 安全桥（CJS）
│   ├── protocol.ts           # app:// 与 music:// 协议、Range 支持
│   ├── ipc/index.ts          # IPC 处理器
│   ├── decoder/ffmpeg.ts     # FFmpeg 探测、转码、缓存、清理
│   └── library/              # scanner.ts 扫描、store.ts 索引持久化
├── shared/                   # 主/渲染共享的类型、常量、bridge 契约
├── src/                      # 渲染进程
│   ├── audio/engine.ts       # HTMLAudioElement 播放引擎
│   ├── audio/mixer.ts        # Web Audio 图：前级 / 10 段 EQ / 平衡 / 电平
│   ├── stores/               # player / library / ui / mixer (Zustand)
│   ├── components/           # 侧栏、列表、专辑网格、播放条、混音器面板、状态组件
│   ├── styles/               # tokens.css 设计令牌 + app.css
│   └── app.tsx / main.tsx
├── scripts/                  # dev / build / start / smoke / fetch-ffmpeg
├── public/fonts/             # 自托管 Geist 字体
├── resources/ffmpeg/         # FFmpeg 二进制（postinstall 生成，gitignore）
├── dist/ dist-electron/      # 构建产物（gitignore）
└── 计划.md                   # 技术选型与项目规划
```

---

## 环境注意事项：`ELECTRON_RUN_AS_NODE`

某些宿主（包括 WorkBuddy 自身，它是 Electron 应用）会在环境里导出 `ELECTRON_RUN_AS_NODE=1`。若被 `electron.exe` 继承，它会退化成**纯 Node.js 运行时**：`require('electron')` 返回可执行文件路径字符串而非 API，主进程随即崩溃（`Cannot read properties of undefined`）。

`scripts/esbuild-config.mjs` 中的 `electronEnv()` 会在所有启动脚本（`dev` / `start` / `smoke`）中剥离该变量。**如需用其他方式启动 Electron，请确保清除这个环境变量。**

---

## 已知限制与后续路线

- 兜底解码是**整文件转码**：首次播放长音频（尤其 DSD / APE）需要等待，播放条会显示进度
- 转码缓存不设容量上限，仅按 30 天未访问清理
- 无歌词（LRC）、gapless 无缝播放、CUE 分轨
- 混音器是固定 10 段、固定频点，不支持自定义频段或参数均衡（Q 可调）
- 无在线音源（版权与合规复杂度高）、无全局媒体键
- 首版仅针对 Windows 验证；`app://` / `music://` 协议层已做跨平台抽象
- `pnpm dist` 打包链依赖网络可访问 Electron 下载镜像；FFmpeg 通过 `extraResources` 随包分发

---

## 设计来源与许可说明

- 架构思路参考 [wood3n/biu](https://github.com/wood3n/biu)（**PolyForm Noncommercial 1.0.0**，禁止商用）。本项目**仅借鉴其技术选型与分层思路，未复制任何源码**，因此不受该许可证约束，可自由开源或商用
- 第三方资源：Geist（SIL OFL）、Phosphor Icons（MIT）、其余依赖见 `package.json`
