<div align="center">

<img src="assets/logo.svg" alt="agy-billion-panel logo" width="84" />

# agy-billion-panel

**面向 Google Antigravity 的 [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) 侧栏控制面板与免改源码 CDP 同步插件**

[![Version](https://img.shields.io/github/v/tag/k-ying/agy-billion-panel?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![CI](https://img.shields.io/github/actions/workflow/status/k-ying/agy-billion-panel/ci.yml?label=CI&style=flat-square&labelColor=0F172A)](https://github.com/k-ying/agy-billion-panel/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/k-ying/agy-billion-panel?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/k-ying/agy-billion-panel/stargazers)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-22C55E?style=flat-square&logo=node.js&logoColor=white&labelColor=0F172A)](#快速开始)
[![Runtime Dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#架构总览)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#快速开始)
[![MIT License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

[English](README.md) · 简体中文 · [AI 一键安装](#ai-一键安装) · [手动安装](#快速开始) · [架构总览](#架构总览) · [第三方插件同步](#第三方上下文插件注入设置) · [推荐配置](#推荐配置参数速查) · [常见问题](#常见问题) · [更新日志](CHANGELOG.md)

</div>

<br />

**`agy-billion-panel`** 是面向 **Google Antigravity** 的零外部依赖侧栏插件，为 [`billion-context` (`bili`)](https://github.com/ranxianglei/billion-context) 提供实时压缩与缓存监控、插件内 npm 一键安装更新、Antigravity 专属防踩坑配置可视化热编辑，以及面向 **Claude Studio** 与 **Usage Monitor** 的可逆免改源码 CDP 真实上下文同步——第三方插件更新不受任何影响。

| 免改源码同步 | 零外部依赖 | 完整环境隔离 | 防踩坑热配置 |
| :---: | :---: | :---: | :---: |
| **可逆 CDP 注入**<br><sub>不改第三方源码 · 升级不丢失</sub> | **0 运行时依赖**<br><sub>纯 Node.js ≥20 ESM · Sidecar + MCP 守护</sub> | **独立端口 `18789`**<br><sub>独立配置与会话库 · 与 `dsh` 零冲突</sub> | **实时自检热改**<br><sub>自动发现 512K 漏配模型 · 防思考截断</sub> |

> [!WARNING]
> **上游 `billion-context`（`≤ v0.1.219`）已知 Bug 提示 — Gemini `thought_signature` 400 报错**
>
> 在上游 [`billion-context`](https://github.com/ranxianglei/billion-context)（截至 `v0.1.219` 尚未彻底修复）中，Gemini 思考模型长对话触发压缩时，如果折叠范围刚好撞上近期消息保护区并从中间切开一轮并行工具调用，首个 `functionCall` 上携带的 `thought_signature` 可能被一起折叠，导致留存兄弟调用缺少签名、上游返回 `400 INVALID_ARGUMENT: Function call is missing a thought_signature`，在该代理下当前会话会报错无法继续。
>
> - **原生会话没有损坏：** Antigravity 自身的对话记录完全完好。如遇到此报错，只需**退出并改用原版 Antigravity（不通过 `Antigravity (CDP)` 代理启动器）直接打开**，即可无损继续原会话。
> - **上游修复追踪：** Issue [#6887](https://github.com/ranxianglei/billion-context/issues/6887) · [#7913](https://github.com/ranxianglei/billion-context/issues/7913) · [#7977](https://github.com/ranxianglei/billion-context/issues/7977) · PR [#7914](https://github.com/ranxianglei/billion-context/pull/7914) · [#7915](https://github.com/ranxianglei/billion-context/pull/7915) · [#6888](https://github.com/ranxianglei/billion-context/pull/6888) · [#7965](https://github.com/ranxianglei/billion-context/pull/7965)

---

## AI 一键安装

直接把下面这一句话复制发给 **Google Antigravity**（或 Claude Code / Codex）。AI 会先读取仓库里的 [`AInstall.md`](AInstall.md)，**先弹窗向你告知上述上游 `billion-context` 已知 Bug 及回退原版 Antigravity 的恢复方式，确认你同意后才会继续**（不同意则直接取消、不改动任何文件），随后弹窗让你点选安装选项并按防踩坑规范自动完成全部安装与配置：

```text
请帮我为当前电脑的 Google Antigravity 安装并配置 agy-billion-panel 插件（https://github.com/k-ying/agy-billion-panel.git）和依赖的 billion-context 代理，具体参照 agy-billion-panel 仓库下的 AInstall.md 文档。
```

> [!NOTE]
> 完整的交互选项说明与防踩坑规范均维护在 [`AInstall.md`](AInstall.md) 中，保持主页简洁易复制。

---

## 快速开始

**环境要求：** **Node.js >= 20** 与 **Google Antigravity**（Desktop 2.0 / IDE），插件本身无需 `npm install`。

### 手动一行命令安装

自动安装到 `~/.gemini/config/plugins/agy-billion-panel`，并在检测到 `agy` CLI 时自动运行 `agy plugin validate --strict`：

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.sh | bash
```

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.ps1 | iex
```

> [!TIP]
> **在 Antigravity 中启用：** 打开 **Customizations → Installed** 确认 **`agy-billion-panel`** 已启用，随后在右侧辅助栏打开 **`agy-billion-panel`**。进入 **⚙️ 设置** 即可一键安装/更新 `billion-context`（`bili`）、**一键生成当前平台启动器**、生成推荐配置，以及开关第三方上下文插件同步。
>
> **三平台独立按需 CDP 启动器（macOS / Windows / Linux）：** 在 **⚙️ 设置** 中点击 **🚀 一键生成当前平台启动器**（或运行 `./scripts/create-macos-launcher.sh`、`./scripts/create-linux-launcher.sh`、`.\scripts\create-windows-launcher.ps1`）。它将生成独立的 `Antigravity (CDP)` 快捷方式（不修改原安装快捷方式）：启动时自动拉起隔离的 `bili` 代理（`:18789`）并注入 `CLOUD_CODE_URL` 与 `--remote-debugging-port=0`，退出 Antigravity 后自动关闭 `bili`。

<details>
<summary>更多安装方式（本地克隆、开发软链/Junction <code>--link</code>、直接克隆、<code>agy</code> CLI）</summary>

#### 本地克隆（拷贝安装或开发软链）
```bash
# macOS / Linux
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

./install.sh         # 标准拷贝安装
./install.sh --link  # 开发模式软链安装
```

```powershell
# Windows (PowerShell)
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

powershell -ExecutionPolicy Bypass -File .\install.ps1        # 标准拷贝安装
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Link  # 开发模式软链（无管理员权限时自动降级为 Junction）
```

#### 直接克隆到 Antigravity 插件目录
```bash
# macOS / Linux
git clone https://github.com/k-ying/agy-billion-panel.git ~/.gemini/config/plugins/agy-billion-panel
```

```powershell
# Windows (PowerShell)
git clone https://github.com/k-ying/agy-billion-panel.git "$env:USERPROFILE\.gemini\config\plugins\agy-billion-panel"
```

#### 使用原生 Antigravity CLI (`agy`)
```bash
agy plugin validate --strict ~/.gemini/config/plugins/agy-billion-panel
agy plugin enable agy-billion-panel
```

</details>

---

## 为什么需要 `agy-billion-panel`？

在 Antigravity 中接入 `billion-context` 后，通常会遇到四个典型痛点，本插件将它们一次性内置解决：

| 常见痛点 | 真实根因 | `agy-billion-panel` 的解法 |
| :--- | :--- | :--- |
| **第三方上下文插件虚高到 80%–100%** | 宿主轨迹保留压缩前估算值；请求在途时 `bili` 裸 `contextTokens` 又会临时写成 `1 字符 = 1 Token` 上界 | 读取 `bili` 的 `contextBest` 并保留断连缓存，通过**可逆本地 CDP 注入**同步真实水位，免改第三方源码 |
| **切换新模型后静默跌回 `200K`** | 未在 `antigravity.json` 中声明的新模型（如 `gemini-4-neon-xhigh`）会回退到 `bili` 匿名默认 `200K` | 自动比对活跃会话与配置文件，在设置页提供 **一键 `+ <模型> (512K)`** 补齐按钮 |
| **外部思考模型摘要频繁失败** | `bili` 默认 `outputTokens=8192`、`maxSummaryBytes=64 KiB`，思考模型容易因 `finish_reason: "length"` 被判未完成 | 内置防踩坑自检自动告警，支持 **✨ 一键应用推荐参数**（`32768` / `256 KiB` / `120s`–`200s`） |
| **与 `dsh` 争抢端口或 `index.db`** | 共享 `8787` 端口或默认 SQLite 会话库会引发锁争用与状态污染 | 全套隔离在 `:18789` 与专属 `antigravity.json` / 会话库 / 日志目录，互不干扰 |

---

## 架构总览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img alt="agy-billion-panel 架构图" src="assets/architecture-light.svg" width="100%" />
  </picture>
</p>

### 插件核心组件

| 组件 | 路径 | 职责 |
| :--- | :--- | :--- |
| **插件清单** | [`plugin.json`](plugin.json) | Antigravity 官方插件清单（`agy-billion-panel`），通过 `agy plugin validate --strict` |
| **辅助栏 Sidecar 服务** | [`sidecars/panel/main.mjs`](sidecars/panel/main.mjs) | 驱动「概览 / 内嵌控制台 / 设置」三栏视图与本地受保护 JSON API |
| **零工具 MCP 守护** | [`mcp_config.json`](mcp_config.json) → [`sidecars/panel/mcp-keeper.mjs`](sidecars/panel/mcp-keeper.mjs) | 轻量 stdio MCP 进程，即使未打开侧栏也能在后台持续保持 CDP 同步 |
| **跨平台运行时工具** | [`sidecars/panel/src/platform-utils.mjs`](sidecars/panel/src/platform-utils.mjs) | Windows `.cmd` 安全调用（`ComSpec` / `npm-cli.js`）、Windows 平铺 npm 布局解析、大小写无关 `PATH` 与三平台文件/链接打开器 |
| **CDP 真实上下文桥接** | [`sidecars/panel/src/cdp-sync.mjs`](sidecars/panel/src/cdp-sync.mjs) | 单主锁协调，多路径端口探测 + `/json/version` 验活与负缓存，读取 `contextBest` 实现防闪跳、可逆还原（`__biliOrig`）同步 |
| **热配置与防踩坑自检** | [`sidecars/panel/src/bili-config-service.mjs`](sidecars/panel/src/bili-config-service.mjs) | 原子读写 `antigravity.json`（含 Windows 锁冲突回退）、保存后自动调用 `POST /__bili/config/reload` 热重载、检测漏配模型与外部思考模型配置 |
| **内置 `bili` 管理器** | [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) | 跨平台检查 npm 最新版、非阻塞安装更新（`~/.local`）、统一 `node <入口>` 启停与 `inFlight` 安全重启 |
| **插件本体自更新器** | [`sidecars/panel/src/plugin-updater.mjs`](sidecars/panel/src/plugin-updater.mjs) | 按安装模式分流更新（Git 快进保护 / POSIX `.tar.gz` 或 Windows PowerShell `.zip` 原地安全合并替换）+ 一键 CLI 重载 |
| **每日静默更新检查** | [`sidecars/panel/src/update-scheduler.mjs`](sidecars/panel/src/update-scheduler.mjs) | 启动延迟 + 24 小时持久化节流（`update-cache.json`）后台静默检查插件与 `bili` 新版，并在「⚙️ 设置」旁亮起橙色小圆点 |
| **伴生插件检测器** | [`sidecars/panel/src/plugin-detector.mjs`](sidecars/panel/src/plugin-detector.mjs) | 实时检测 `agy-claude-studio` 与 `usage-monitor` 的安装及启用状态 |
| **三平台独立启动器** | [`sidecars/panel/src/launcher-service.mjs`](sidecars/panel/src/launcher-service.mjs) → `scripts/create-*-launcher.*` | 设置页一键生成 macOS（`.app`）、Windows（无黑框独立 `.lnk`）、Linux（`.desktop` + `~/.local/bin/antigravity-cdp`）启动器 |

---

## 第三方上下文插件注入设置

在 **⚙️ 设置 → 第三方上下文插件注入设置** 中按插件独立控制：

| 第三方插件 | 检测状态 | 开关状态 | 运行时行为 |
| :--- | :--- | :--- | :--- |
| **Claude Studio** (`agy-claude-studio`) | 已安装且启用 | 可交互（默认开启） | 包装 `__agCsUsageCore.analyzeActiveConversation`，关闭开关立即还原原函数 |
| **Claude Studio** (`agy-claude-studio`) | 未安装或已禁用 | 关闭且**置灰不可点击** | 默认完全不注入 |
| **Usage Monitor** (`usage-monitor`) | 已安装且启用 | 可交互（默认开启） | 拦截 Sidecar 与 Overlay 的 `/api/telemetry`，关闭开关立即还原原函数 |
| **Usage Monitor** (`usage-monitor`) | 未安装或已禁用 | 关闭且**置灰不可点击** | 默认完全不注入 |

---

## 插件本体一键更新

插件默认开启**每日静默检查更新**（启动约 10 秒后检查，按 24 小时写入 `update-cache.json` 节流，失败静默不打扰；发现插件或 `billion-context` 新版时在 **⚙️ 设置** 与对应折叠卡旁亮起橙色小圆点，可在卡片内随时开关）。在 **⚙️ 设置 → agy-billion-panel 插件本体更新** 卡片中可直接检查版本并一键更新（通过 `raw.githubusercontent.com` 检查，不吃 GitHub API 限流，失败自动回退 Releases API），并根据当前安装模式自动选择安全策略：

| 安装模式 | 识别特征 | 更新策略 | 安全防线 |
| :--- | :--- | :--- | :--- |
| **Git 仓库安装**（`install.sh` / `install.ps1` / `git clone`） | 插件目录自带 `.git` | `git fetch` + `git pull --ff-only` + `node --check` | 兼容 `--depth 1` 浅克隆；拦截脏工作区与本地分叉提交 |
| **Git 开发软链 / Junction**（`--link` / `-Link`） | 软链或 Windows 目录联接指向 `.git` 仓库 | `git fetch` + `git pull --ff-only` + `node --check` | 检测到未提交改动或非主分支时自动锁定更新，防止覆盖开发代码 |
| **目录拷贝安装**（本地拷贝 / 手动解压） | 目录中无 `.git` | 下载 GitHub 源码包（POSIX `.tar.gz` / Windows PowerShell `.zip`）→ 临时目录解压 → `node --check` 预检 → 原地逐文件安全合并替换 | 规避 Windows 侧栏 CWD 占用导致的 `EBUSY`；语法异常提前拦截；不动个人配置 |

更新完成后若磁盘版本与当前运行进程不一致，卡片会自动弹出横幅提示，点击 **🔄 重载插件**（调用 `agy plugin disable && enable`）或重启 Antigravity 即可生效。

---

## 推荐配置参数速查

以下参数均可在侧栏 **⚙️ 设置** 中直接可视化修改，保存即原子写入 `antigravity.json` 并自动调用运行中 `bili` 的 `POST /__bili/config/reload` 立即热生效（无需重启代理或 Antigravity；手动编辑文件后也可点击「🔄 热重载配置」立即刷新）：

| 配置项 | 推荐值 | 说明 |
| :--- | :--- | :--- |
| `providers["https://daily-cloudcode-pa.googleapis.com"].models.<模型>.context` | `512000` | 对齐 Antigravity 宿主 512K 压缩线；漏配模型会跌回 200K 默认窗口 |
| `compress.maxContextLimit` | `"60%"`（约 307K） | 在撞上 Antigravity 原生截断前平滑压缩 |
| `compress.emergencyThresholdPercent` | `"85%"`（约 435K） | 紧急压线保护 |
| `compress.nudgeGrowthTokens` / `minPressureBenefitTokens` | `50000` / `30000` | 兼顾压缩频率与前缀缓存命中率 |
| 外部摘要模型 `outputTokens` | `32768` | 防止思考模型被默认 `8192` 截断（`finish_reason: "length"`） |
| `externalSummary.budget.targetTimeoutMs` / `totalTimeoutMs` | `120000` / `200000` | 单次 120s / 整批 200s 超时预算 |
| `externalSummary.budget.maxSummaryBytes` | `262144`（256 KiB） | 避免含 `reasoning_content` 的响应体超出默认 64 KiB 上限 |

<details>
<summary>默认隔离端口与目录对照表（与 <code>dsh</code> 互不干扰）</summary>

| 项目 | `agy-billion-panel` (Antigravity 专用) | 常见 `dsh` 默认值 |
| :--- | :--- | :--- |
| 监听端口 | `127.0.0.1:18789` | `127.0.0.1:8787` |
| `bili` 配置文件 (`BILI_CONFIG_FILE`) | `~/.config/billion-context/antigravity.json` | `~/.config/billion-context/billion-context.json` |
| 会话数据库 (`BILI_SESSIONS_DIR`) | `~/.local/share/billion-context-antigravity` | `~/.local/share/billion-context` |
| 状态与日志 (`ACP_LOG_FILE`) | `~/.local/state/billion-context-antigravity/` | `~/.local/state/billion-context/` |
| 插件设置与更新缓存 | `~/.gemini/antigravity/plugin_data/agy-billion-panel/{settings,update-cache}.json` | — |

</details>

---

## 常见问题

<details>
<summary>为什么 <code>bili</code> 原始会话列表里有很多 <code>pfa-*</code> 会话？</summary>

Antigravity 每次执行终端命令前，语言服务器都会发出后台命令安全判定请求（`Classify the following command...`）。它们同样经过 `CLOUD_CODE_URL` 但没有正式对话 ID，因此被 `bili` 归档为 `pfa-*`。每条仅占 ~1% 上下文且不影响主对话；`agy-billion-panel` 默认将其折叠并支持一键展开查看。

</details>

<details>
<summary>为什么以前另外两个监控插件在生成中途偶尔会闪跳到 100%？</summary>

在请求发往上游、Google 尚未返回本轮 `usage` 的十几秒窗口内，`bili` 会把 `stats.contextTokens` 临时写成 `1 字符 = 1 Token` 的最坏上界，而把校准后的平滑值放在 `contextBest` 中。自 `v1.3.1` 起，`agy-billion-panel` 改为优先读取 `contextBest`、屏蔽未校准的 `upper` 尖峰，并在轮询偶发超时时保留上一次缓存，彻底消除中途 100% 闪跳。

</details>

<details>
<summary>为什么外部思考模型摘要会报 <code>External summary response did not complete</code>？</summary>

`bili` 默认 `outputTokens` 仅 `8192`、`maxSummaryBytes` 仅 `64 KiB`，且只认 `finish_reason === "stop"`。思考模型在输出思考过程与摘要正文时很容易触顶返回 `finish_reason: "length"`。在设置页点击 **✨ 一键应用推荐参数** 提升到 `32768` / `256 KiB` 即可解决。

</details>

<details>
<summary>如何干净卸载？</summary>

运行 `agy plugin uninstall agy-billion-panel`（或删除 `~/.gemini/config/plugins/agy-billion-panel`）即可。由于所有 CDP 同步均为纯内存可逆注入，Claude Studio 与 Usage Monitor 的源码始终保持干净无改动。

</details>

---

## 开发与校验

```bash
npm run check      # 语法检查全部后端 ESM 与前端脚本
npm test           # 运行 Node 原生单元测试（52 项）
npm run validate   # 使用 agy plugin validate --strict 校验插件结构
```

## Star History

<a href="https://www.star-history.com/#k-ying/agy-billion-panel&type=date&legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=date&legend=top-left&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=date&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=date&legend=top-left" />
  </picture>
</a>

## License

[MIT](LICENSE)
