# Resonance — 本地优先的桌面音乐播放器

一个面向「自己管理本地曲库」的桌面播放器。首版聚焦 **本地播放 + 曲库**：扫描文件夹、解析元数据与封面、舒适地浏览与播放。

当前状态：工程骨架、主进程、曲库、播放引擎、完整界面均已实现并通过类型检查、生产构建与启动冒烟测试（渲染层挂载已验证）。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Electron 45 + 自定义无边框标题栏（Windows 原生 overlay） |
| 渲染层 | React 19 + TypeScript + Rsbuild 2 |
| 状态管理 | Zustand 5 |
| 元数据 | `music-metadata` 12（ID3 / FLAC / Vorbis 标签 + 内嵌封面） |
| 列表性能 | `@tanstack/react-virtual`（万首曲目虚拟滚动） |
| 图标 / 字体 | Phosphor Icons、Geist / Geist Mono（自托管，SIL OFL） |
| 主进程打包 | esbuild（bundle，不依赖运行时 node_modules） |
| 打包分发 | electron-builder 26（NSIS） |
| 包管理 | pnpm 12 + Node >= 22 |

设计语言：克制、偏暗的工具感，原生 CSS 设计令牌，暗/亮双主题，完整空/加载/错误状态，尊重 `prefers-reduced-motion`。

---

## 快速开始

```bash
pnpm install          # 安装依赖
pnpm dev              # Rsbuild 开发服务器 + Electron 热启动（http://localhost:5273）
pnpm build            # 生产构建：dist/（渲染层）+ dist-electron/（主进程）
pnpm start            # 启动已构建的应用
pnpm typecheck        # TypeScript 类型检查
pnpm smoke            # 冒烟测试：启动 → 校验渲染层挂载 → 自动退出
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

**体验与工程**
- 暗/亮主题切换，并同步 Windows 原生标题栏配色
- 键盘快捷键，输入框聚焦时自动让行
- `contextIsolation` + `sandbox: true` + CSP + `contextBridge` 白名单，渲染层不接触 Node

### 键盘快捷键

| 按键 | 行为 |
|---|---|
| `Space` | 播放 / 暂停 |
| `Ctrl + →` / `Ctrl + ←` | 下一曲 / 上一曲 |
| `→` / `←` | 快进 / 快退 |

---

## 架构

```
┌─ 渲染进程 (React / Chromium) ────────────────────┐
│  Zustand stores → HTMLAudioElement → <audio>      │
│  contextBridge (window.resonance)                 │
└────────────────── IPC ───────────────────────────┘
┌─ 主进程 (Node / Electron) ───────────────────────┐
│  main.ts        窗口、生命周期、单实例锁            │
│  protocol.ts    app:// 静态资源 + music:// 音频流   │
│  ipc/           曲库扫描、对话框、标题栏             │
│  library/       扫描器 + JSON 索引 + 封面缓存       │
└───────────────────────────────────────────────────┘
```

两个自定义协议在 `app.whenReady()` 前注册为 `standard/secure/stream`：

- `app://bundle/...` → 从 `dist/` 提供渲染层静态资源（含路径穿越防护）
- `music://stream?src=<绝对路径>` → 以 **支持 HTTP Range** 的流式响应提供本地音频文件。Range 是 `<audio>` 拖动进度条（seek）能正常工作的前提
- `music://cover/<id>` → 封面图片

---

## 音频解码策略（关于 FFmpeg）

**结论：首版不打包 FFmpeg，改用 Chromium 原生解码。**

调研 [wood3n/biu](https://github.com/wood3n/biu) 后发现，它的 FFmpeg 预编译二进制实际用于下载时的音视频合成/转封装（`-c copy`），播放本身走 HTML5 `<audio>` 直接播放音频流，并非实时解码 PCM。

本项目目标格式（MP3 / FLAC / M4A / AAC / WAV / OGG / Opus）**Chromium 已原生全覆盖**，因此让 `<audio>` 直接播放本地文件流是最省资源、seek 最准、体积最小的方案。这样也避开了 FFmpeg 二进制体积（30–80MB）与编解码器授权问题。

**FFmpeg 作为后续兜底扩展点保留**：若将来需要 APE / DSD / WMA / AIFF / CUE 分轨等 Chromium 不支持的格式，可在 `electron/decoder/` 增加「FFmpeg 解码 → PCM → AudioWorklet」管线，播放引擎已按 `streamUrl` 抽象，替换成本可控。详见 `计划.md`。

> 注意：扫描器会收录 `ape` / `wma` / `aiff` / `mka` 等扩展名以便浏览元数据，但这些格式首版可能无法播放，播放器会给出错误提示。

---

## 目录结构

```
music/
├── electron/                 # 主进程（esbuild 打包为 ESM）
│   ├── main.ts               # 窗口 / 生命周期 / 单实例锁
│   ├── preload.ts            # contextBridge 安全桥（CJS）
│   ├── protocol.ts           # app:// 与 music:// 协议、Range 支持
│   ├── ipc/index.ts          # IPC 处理器
│   └── library/              # scanner.ts 扫描、store.ts 索引持久化
├── shared/                   # 主/渲染共享的类型、常量、bridge 契约
├── src/                      # 渲染进程
│   ├── audio/engine.ts       # HTMLAudioElement 播放引擎
│   ├── stores/               # player / library / ui (Zustand)
│   ├── components/           # 侧栏、列表、专辑网格、播放条、状态组件
│   ├── styles/               # tokens.css 设计令牌 + app.css
│   └── app.tsx / main.tsx
├── scripts/                  # dev / build / start / smoke（esbuild + Rsbuild 编排）
├── public/fonts/             # 自托管 Geist 字体
├── dist/ dist-electron/      # 构建产物（gitignore）
└── 计划.md                   # 技术选型与项目规划
```

---

## 环境注意事项：`ELECTRON_RUN_AS_NODE`

某些宿主（包括 WorkBuddy 自身，它是 Electron 应用）会在环境里导出 `ELECTRON_RUN_AS_NODE=1`。若被 `electron.exe` 继承，它会退化成**纯 Node.js 运行时**：`require('electron')` 返回可执行文件路径字符串而非 API，主进程随即崩溃（`Cannot read properties of undefined`）。

`scripts/esbuild-config.mjs` 中的 `electronEnv()` 会在所有启动脚本（`dev` / `start` / `smoke`）中剥离该变量。**如需用其他方式启动 Electron，请确保清除这个环境变量。**

---

## 已知限制与后续路线

- 未接入 FFmpeg 兜底解码（APE / DSD / WMA / CUE 等）
- 无歌词（LRC）、均衡器 / DSP、gapless 无缝播放
- 无在线音源（版权与合规复杂度高）、无系统托盘与全局媒体键
- 首版仅针对 Windows 验证；`app://` / `music://` 协议层已做跨平台抽象
- `pnpm dist` 打包链依赖网络可访问 Electron 下载镜像

---

## 设计来源与许可说明

- 架构思路参考 [wood3n/biu](https://github.com/wood3n/biu)（**PolyForm Noncommercial 1.0.0**，禁止商用）。本项目**仅借鉴其技术选型与分层思路，未复制任何源码**，因此不受该许可证约束，可自由开源或商用
- 第三方资源：Geist（SIL OFL）、Phosphor Icons（MIT）、其余依赖见 `package.json`
