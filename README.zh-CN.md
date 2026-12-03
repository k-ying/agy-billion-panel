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

[English](README.md) · 简体中文 · [快速开始](#快速开始) · [AI 一键引导词](#ai-一键安装与配置引导词模板) · [架构总览](#架构总览) · [第三方插件同步](#第三方上下文插件注入设置) · [推荐配置](#推荐配置参数速查) · [常见问题](#常见问题) · [更新日志](CHANGELOG.md)

</div>

<br />

**`agy-billion-panel`** 是面向 **Google Antigravity** 的零外部依赖侧栏插件，为 [`billion-context` (`bili`)](https://github.com/ranxianglei/billion-context) 提供实时压缩与缓存监控、插件内 npm 一键安装更新、Antigravity 专属防踩坑配置可视化热编辑，以及面向 **Claude Studio** 与 **Usage Monitor** 的可逆免改源码 CDP 真实上下文同步——第三方插件更新不受任何影响。

| 免改源码同步 | 零外部依赖 | 完整环境隔离 | 防踩坑热配置 |
| :---: | :---: | :---: | :---: |
| **可逆 CDP 注入**<br><sub>不改第三方源码 · 升级不丢失</sub> | **0 运行时依赖**<br><sub>纯 Node.js ≥20 ESM · Sidecar + MCP 守护</sub> | **独立端口 `18789`**<br><sub>独立配置与会话库 · 与 `dsh` 零冲突</sub> | **实时自检热改**<br><sub>自动发现 512K 漏配模型 · 防思考截断</sub> |

---

## 快速开始

**环境要求：** **Node.js >= 20** 与 **Google Antigravity**（Desktop 2.0 / IDE），插件本身无需 `npm install`。

### 一行命令安装（推荐）

自动安装到 `~/.gemini/config/plugins/agy-billion-panel`，并在检测到 `agy` CLI 时自动运行 `agy plugin validate --strict`：

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.sh | bash
```

> [!TIP]
> **在 Antigravity 中启用：** 打开 **Customizations → Installed** 确认 **`agy-billion-panel`** 已启用，随后在右侧辅助栏打开 **`agy-billion-panel`**。进入 **⚙️ 设置** 即可一键安装/更新 `billion-context`（`bili`）、生成推荐配置，以及开关第三方上下文插件同步。
>
> **macOS 按需启动器（可选）：** 运行 `./scripts/create-macos-launcher.sh` 生成 `~/Applications/Antigravity (CDP).app`。启动时自动拉起隔离的 `bili` 代理（`:18789`）并注入 `CLOUD_CODE_URL` 与 `--remote-debugging-port=0`，退出 Antigravity 后自动关闭 `bili`（不装常驻 LaunchAgent）。

<details>
<summary>更多安装方式（本地克隆、开发软链 <code>--link</code>、Windows / macOS / Linux 直接克隆、<code>agy</code> CLI）</summary>

#### 本地克隆（拷贝安装或开发软链）
```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

# 标准拷贝安装到 ~/.gemini/config/plugins/agy-billion-panel
./install.sh

# 或开发模式软链安装（改仓库源码即时生效）
./install.sh --link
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

## AI 一键安装与配置引导词模板

想让 AI 助手（Antigravity / Claude Code / Codex 等）帮你一次性装好并避开**端口冲突、新模型跌回 200K、外部思考模型被 8192 截断**等所有常见坑？展开下方模板，按需修改 `[方括号]` 内容后整段发给 AI 即可：

<details>
<summary>点击展开可复制的 AI 一键安装与防踩坑引导词模板</summary>

````markdown
请帮我为当前电脑的 Google Antigravity 安装并配置 `agy-billion-panel` 插件和 `billion-context`（`bili`）代理。

### 我的偏好（发送前按需修改方括号内容）
- 插件仓库地址：https://github.com/k-ying/agy-billion-panel.git
- 插件安装方式：[拷贝安装 ./install.sh / 开发软链 ./install.sh --link]（默认拷贝安装）
- 代理隔离端口：[18789]（不要用 8787，避免与 dsh 的 bili 冲突）
- 我在 Antigravity 里常用的模型：[gemini-4-hydrogen-high, gemini-4-neon-xhigh]（可增删）
- 压缩阈值：高压力线=[60%]，紧急线=[85%]，增长触发=[50000]，最小收益=[30000]
- 压缩摘要方式：[方案 A：主模型自摘要（最省事，externalSummary.enabled=false） | 方案 B：外部摘要模型 <provider>/<model>]
- 若选方案 B（外部摘要），补充以下信息：
  - 服务商 Base URL：[如 https://api.commandcode.ai/provider/v1]
  - 协议类型：[openai | anthropic | google | responses]
  - 凭据来源：[复用已有 ~/.config/billion-context/billion-context.json.summary-credentials.json | 使用环境变量 <ENV_NAME>]
  - 降级备选模型（可选）：[如 commandcode/deepseek/deepseek-v4.1-flash]
- 是否创建 macOS 按需启动器（~/Applications/Antigravity (CDP).app）：[是 / 否]

### 必须遵守的防踩坑规范（请严格执行）
1. **安装插件并校验**：安装 `agy-billion-panel` 到 `~/.gemini/config/plugins/agy-billion-panel`，运行 `agy plugin validate --strict` 确认通过。
2. **安装 `billion-context` 本体**：使用 `npm install -g billion-context --prefix "$HOME/.local"`（无需 `sudo`）。
3. **完全隔离运行环境**（严禁与 `dsh` 共享端口或 `index.db` 导致 SQLite 锁争用）：
   - 监听端口：`18789`
   - 配置文件（`BILI_CONFIG_FILE`）：`~/.config/billion-context/antigravity.json`
   - 会话库目录（`BILI_SESSIONS_DIR`）：`~/.local/share/billion-context-antigravity`
   - 日志文件（`ACP_LOG_FILE`）：`~/.local/state/billion-context-antigravity/bili.log`
4. **声明 Antigravity 512K 窗口**：
   - 在 `providers["https://daily-cloudcode-pa.googleapis.com"].models` 下，为我常用的所有模型（含 high/medium/low/xhigh 变体）显式声明 `{"context": 512000}`（注意字段名是 `context` 而非 `contextWindow`；漏配的模型会跌回默认 `200000` 窗口导致疯狂误压缩）。
5. **外部摘要防截断与凭据匹配（若选方案 B）**：
   - `bili` 按 `${配置文件路径}.summary-credentials.json` 查找凭据；若使用 `credentialRef`，务必复制到 `~/.config/billion-context/antigravity.json.summary-credentials.json` 并设 `chmod 600`。
   - `bili` 的 OpenAI 外部摘要请求不支持传 `reasoning_effort`，且默认 `outputTokens=8192`、`maxSummaryBytes=64 KiB`。若外部摘要是思考模型，**务必**给目标模型配置 `outputTokens: 32768`，并在 `compress.externalSummary.budget` 中配置 `targetTimeoutMs: 120000`、`totalTimeoutMs: 200000`、`maxSummaryBytes: 262144`，避免因 `finish_reason: "length"` 报错 `External summary response did not complete`。
6. **macOS 按需启动器（如需要）**：
   - 运行仓库自带的 `./scripts/create-macos-launcher.sh` 生成 `~/Applications/Antigravity (CDP).app`，启动时按需拉起隔离 `bili` 并注入 `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` 与 `--remote-debugging-port=0`，退出 Antigravity 后自动关闭 `bili`（不要装常驻 LaunchAgent）。
7. **最终验收**：
   - 校验 `http://127.0.0.1:18789/__bili/health` 返回 `ok: true`，确认 `agy plugin list` 已识别 `agy-billion-panel`，并告知我后续只需重启 Antigravity 即可生效。
````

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
| **CDP 真实上下文桥接** | [`sidecars/panel/src/cdp-sync.mjs`](sidecars/panel/src/cdp-sync.mjs) | 单主锁协调，读取 `contextBest` 实现防闪跳、可逆还原（`__biliOrig`）的运行时同步 |
| **热配置与防踩坑自检** | [`sidecars/panel/src/bili-config-service.mjs`](sidecars/panel/src/bili-config-service.mjs) | 原子读写 `antigravity.json`、检测漏配模型与外部思考模型输出预算 |
| **内置 `bili` 管理器** | [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) | 检查 npm 最新版、非阻塞安装更新（`~/.local`）以及 `inFlight` 安全的代理启停 |
| **伴生插件检测器** | [`sidecars/panel/src/plugin-detector.mjs`](sidecars/panel/src/plugin-detector.mjs) | 实时检测 `agy-claude-studio` 与 `usage-monitor` 的安装及启用状态 |
| **macOS 按需启动器** | [`scripts/create-macos-launcher.sh`](scripts/create-macos-launcher.sh) | 生成 `~/Applications/Antigravity (CDP).app`，随宿主按需启停 `bili` |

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

## 推荐配置参数速查

以下参数均可在侧栏 **⚙️ 设置** 中直接可视化修改，保存即原子写入 `antigravity.json` 并由 `bili` 自动热重载（无需重启代理）：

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
| 插件设置文件 | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` | — |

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
npm test           # 运行 Node 原生单元测试（19 项）
npm run validate   # 使用 agy plugin validate --strict 校验插件结构
```

## Star History

<a href="https://www.star-history.com/#k-ying/agy-billion-panel&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=k-ying/agy-billion-panel&type=Date" />
  </picture>
</a>

## License

[MIT](LICENSE)
