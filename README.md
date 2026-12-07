<div align="center">

<img src="assets/logo.svg" alt="agy-billion-panel logo" width="84" />

# agy-billion-panel

**Sidecar Control Panel & Zero-Patch CDP Context Sync for [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) in Google Antigravity**

[![Version](https://img.shields.io/github/v/tag/k-ying/agy-billion-panel?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![CI](https://img.shields.io/github/actions/workflow/status/k-ying/agy-billion-panel/ci.yml?label=CI&style=flat-square&labelColor=0F172A)](https://github.com/k-ying/agy-billion-panel/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/k-ying/agy-billion-panel?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/k-ying/agy-billion-panel/stargazers)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-22C55E?style=flat-square&logo=node.js&logoColor=white&labelColor=0F172A)](#quick-start)
[![Runtime Dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#architecture)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#quick-start)
[![MIT License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

English · [简体中文](README.zh-CN.md) · [AI Install](#ai-assisted-one-click-setup) · [Manual Install](#quick-start) · [Architecture](#architecture) · [Companion Sync](#companion-plugin-sync) · [Recommended Config](#recommended-configuration) · [FAQ](#faq) · [Changelog](CHANGELOG.md)

</div>

<br />

**`agy-billion-panel`** is a zero-dependency **Google Antigravity** sidecar plugin for [`billion-context` (`bili`)](https://github.com/ranxianglei/billion-context). It brings live compression & prompt-cache visibility into the Antigravity sidebar, installs/updates `bili` via npm, hot-edits your isolated `antigravity.json` with built-in anti-pitfall checks, and optionally synchronizes **true post-compression context usage** into **Claude Studio** and **Usage Monitor** over local CDP—without modifying a single line of third-party plugin source code.

| Zero-Patch Sync | Runtime Footprint | Environment Isolation | Anti-Pitfall Diagnostics |
| :---: | :---: | :---: | :---: |
| **Reversible CDP**<br><sub>Survives Claude Studio &amp; Usage Monitor updates</sub> | **0 External Deps**<br><sub>Pure Node.js ≥20 ESM · Sidecar + MCP Keeper</sub> | **Port `18789`**<br><sub>Isolated config &amp; DB · Safe alongside `dsh`</sub> | **Live Hot-Config**<br><sub>Auto 512K model check · Anti-truncation guard</sub> |

> [!WARNING]
> **Known Upstream `billion-context` (`≤ v0.1.219`) Bug — Gemini `thought_signature` HTTP 400**
>
> In upstream [`billion-context`](https://github.com/ranxianglei/billion-context) (still unfixed as of `v0.1.219`), when compressing a long Gemini thinking conversation, if a fold hits the recent-message protection zone and splits a parallel tool-call batch, the `thought_signature` attached to the first `functionCall` may be folded away while sibling tool calls stay visible. Google's API then rejects subsequent turns with `400 INVALID_ARGUMENT: Function call is missing a thought_signature`, leaving that session unable to continue while routed through the proxy.
>
> - **Your conversation is NOT corrupted:** Antigravity's native history remains completely intact. If you hit this error, simply **quit and relaunch the original (stock) Antigravity app** (without the `Antigravity (CDP)` proxy launcher) to resume the session seamlessly.
> - **Upstream fix tracking:** Issues [#6887](https://github.com/ranxianglei/billion-context/issues/6887) · [#7913](https://github.com/ranxianglei/billion-context/issues/7913) · [#7977](https://github.com/ranxianglei/billion-context/issues/7977) · PRs [#7914](https://github.com/ranxianglei/billion-context/pull/7914) · [#7915](https://github.com/ranxianglei/billion-context/pull/7915) · [#6888](https://github.com/ranxianglei/billion-context/pull/6888) · [#7965](https://github.com/ranxianglei/billion-context/pull/7965)

---

## AI-Assisted One-Click Setup

Paste this single sentence into **Google Antigravity** (or Claude Code / Codex). Following [`AInstall.md`](AInstall.md), the agent will **first pop up a confirmation dialog disclosing the upstream `billion-context` bug above (and the stock-Antigravity fallback recovery method)**—aborting immediately if you decline—then ask for your preferences (install mode, summary model, thresholds, 512K models, on-demand CDP launcher for macOS / Windows / Linux) and complete the setup automatically:

```text
Please install and configure the agy-billion-panel plugin (https://github.com/k-ying/agy-billion-panel.git) and its billion-context proxy dependency for Google Antigravity on this machine. Follow AInstall.md in the repository: first ask me to choose the installation options interactively, then complete the setup automatically.
```

> [!NOTE]
> Full interactive options and anti-pitfall rules live in [`AInstall.md`](AInstall.md) so the prompt stays short and easy to paste.

---

## Quick Start

**Requirements:** **Node.js >= 20** and **Google Antigravity** (Desktop 2.0 / IDE). No `npm install` is needed for the plugin itself.

### Manual One-Command Install

Installs the plugin to `~/.gemini/config/plugins/agy-billion-panel` and automatically runs `agy plugin validate --strict` when `agy` is available:

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.sh | bash
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.ps1 | iex
```

> [!TIP]
> **Activating in Antigravity:** Open **Customizations → Installed**, confirm **`agy-billion-panel`** is enabled, then open **`agy-billion-panel`** in the auxiliary sidebar. From **⚙️ Settings**, you can install/update `billion-context` (`bili`), **generate the on-demand CDP launcher in 1 click**, initialize `antigravity.json`, and toggle companion plugin sync.
>
> **On-Demand CDP Launcher (macOS / Windows / Linux):** Click **🚀 Generate Platform Launcher** in **⚙️ Settings** (or run `./scripts/create-macos-launcher.sh`, `./scripts/create-linux-launcher.sh`, or `.\scripts\create-windows-launcher.ps1`). It creates an independent `Antigravity (CDP)` shortcut without modifying your original installation—starting the isolated `bili` proxy (`:18789`) on demand with `CLOUD_CODE_URL` + `--remote-debugging-port=0`, and automatically shutting `bili` down when Antigravity exits.

<details>
<summary>More installation options (local clone, symlink/junction dev mode, direct git clone, <code>agy</code> CLI)</summary>

#### Local Clone (Copy or Symlink/Junction for Development)
```bash
# macOS / Linux
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

./install.sh         # Copy install
./install.sh --link  # Symlink dev mode
```

```powershell
# Windows (PowerShell)
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

powershell -ExecutionPolicy Bypass -File .\install.ps1        # Copy install
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Link  # Symlink (auto-falls back to Junction without admin)
```

#### Direct Clone into Antigravity Plugins Directory
```bash
# macOS / Linux
git clone https://github.com/k-ying/agy-billion-panel.git ~/.gemini/config/plugins/agy-billion-panel
```

```powershell
# Windows (PowerShell)
git clone https://github.com/k-ying/agy-billion-panel.git "$env:USERPROFILE\.gemini\config\plugins\agy-billion-panel"
```

#### Native Antigravity CLI (`agy`)
```bash
agy plugin validate --strict ~/.gemini/config/plugins/agy-billion-panel
agy plugin enable agy-billion-panel
```

</details>

---

## Why `agy-billion-panel`?

Running `billion-context` behind Antigravity unlocks dramatic token savings, but introduces four recurring friction points that this plugin solves out of the box:

| Real-World Pain Point | Root Cause | How `agy-billion-panel` Solves It |
| :--- | :--- | :--- |
| **Third-party plugins stuck at 80%–100%** | Antigravity's trajectory stores *uncompressed* estimates, and `bili`'s raw `contextTokens` spikes to a `1 char = 1 token` upper bound while a request is in flight | Uses `bili`'s `contextBest` + retained session cache to sync true compressed usage via **reversible local CDP hooks**—zero third-party patches |
| **Silent `200K` fallback on new models** | Switching to an undeclared Antigravity model (e.g. `gemini-4-neon-xhigh`) drops `bili` back to its `200K` anonymous default, causing false pressure warnings | Automatically inspects live sessions against `antigravity.json` and surfaces a **1-click `+ <model> (512K)`** button in Settings |
| **Reasoning summary model failures** | `bili` defaults `outputTokens` to `8192` and `maxSummaryBytes` to `64 KiB`, truncating reasoning models (`finish_reason: "length"`) | Built-in diagnostic flags low budgets automatically and offers **✨ Apply Recommended Settings** (`32768` tokens / `256 KiB` / `120s`–`200s`) |
| **Port / SQLite conflicts with `dsh`** | Sharing `:8787` or the default `index.db` between `dsh` and Antigravity causes SQLite lock contention | Runs a completely isolated instance on `:18789` with dedicated `antigravity.json`, session DB, and log directory |

---

## Architecture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img alt="agy-billion-panel Architecture Diagram" src="assets/architecture-light.svg" width="100%" />
  </picture>
</p>

### Plugin Components

| Component | Path | Role |
| :--- | :--- | :--- |
| **Plugin Manifest** | [`plugin.json`](plugin.json) | Official Antigravity manifest (`agy-billion-panel`); passes `agy plugin validate --strict` |
| **Aux-Pane Sidecar Server** | [`sidecars/panel/main.mjs`](sidecars/panel/main.mjs) | Local HTTP/API server powering the Overview, Embedded Console, and Settings views |
| **Zero-Tool MCP Keeper** | [`mcp_config.json`](mcp_config.json) → [`sidecars/panel/mcp-keeper.mjs`](sidecars/panel/mcp-keeper.mjs) | Lightweight stdio MCP process that keeps CDP sync active even when the sidebar panel is closed |
| **Cross-Platform Runtime Helpers** | [`sidecars/panel/src/platform-utils.mjs`](sidecars/panel/src/platform-utils.mjs) | Windows `.cmd` safe invocation (`ComSpec` / `npm-cli.js`), flat npm prefix resolution, case-insensitive `PATH`, and cross-OS opener |
| **CDP Context Bridge** | [`sidecars/panel/src/cdp-sync.mjs`](sidecars/panel/src/cdp-sync.mjs) | Single-owner lock-coordinated CDP injector using `contextBest`, multi-path port probe + `/json/version` verification & negative cache, and reversible `__biliOrig` hooks |
| **Hot Config & Diagnostics** | [`sidecars/panel/src/bili-config-service.mjs`](sidecars/panel/src/bili-config-service.mjs) | Atomic `antigravity.json` editor, automatic `POST /__bili/config/reload` hot-reload, missing-model detector, and external summary guardrails |
| **Built-in `bili` Manager** | [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) | Cross-platform npm update checker, non-blocking installer/updater (`~/.local`), direct `node <entry>` proxy launcher, and `inFlight`-safe controls |
| **Plugin Self-Updater** | [`sidecars/panel/src/plugin-updater.mjs`](sidecars/panel/src/plugin-updater.mjs) | Mode-aware one-click plugin updater (`git pull --ff-only` with dirty/diverge guards, or pre-flight-checked `.tar.gz`/`.zip` in-place merge swap) + CLI reload |
| **Daily Update Scheduler** | [`sidecars/panel/src/update-scheduler.mjs`](sidecars/panel/src/update-scheduler.mjs) | Silent 24-hour background update checker with persistent `update-cache.json` hydration and subtle orange indicator dot on **⚙️ Settings** |
| **Companion Detector** | [`sidecars/panel/src/plugin-detector.mjs`](sidecars/panel/src/plugin-detector.mjs) | Detects install & enabled state for `agy-claude-studio` and `usage-monitor` |
| **Cross-Platform Launchers** | [`sidecars/panel/src/launcher-service.mjs`](sidecars/panel/src/launcher-service.mjs) → `scripts/create-*-launcher.*` | One-click independent `Antigravity (CDP)` launcher generator for macOS (`.app`), Windows (`.lnk` via hidden `wscript`), and Linux (`.desktop` + `~/.local/bin/antigravity-cdp`) |

---

## Companion Plugin Sync

In **⚙️ Settings → Third-Party Context Plugin Injection**:

| Companion Plugin | Detection State | Toggle State | Runtime Behavior |
| :--- | :--- | :--- | :--- |
| **Claude Studio** (`agy-claude-studio`) | Installed & enabled | Interactive (default ON) | Wraps `__agCsUsageCore.analyzeActiveConversation`; unwraps immediately when toggled OFF |
| **Claude Studio** (`agy-claude-studio`) | Not installed or disabled | Unchecked & **greyed out** | Never injected |
| **Usage Monitor** (`usage-monitor`) | Installed & enabled | Interactive (default ON) | Intercepts `/api/telemetry` in sidecar & overlay; unwraps immediately when toggled OFF |
| **Usage Monitor** (`usage-monitor`) | Not installed or disabled | Unchecked & **greyed out** | Never injected |

---

## Updating `agy-billion-panel`

Open **⚙️ Settings → agy-billion-panel Self-Update** (`agy-billion-panel 插件本体更新`) to check for new versions and update in one click. By default, a silent background scheduler checks both `agy-billion-panel` and `billion-context` once every 24 hours (cached in `update-cache.json`) and lights up a subtle orange dot on **⚙️ Settings** when an update is available—configurable via the **每日静默检查更新** toggle. The updater automatically detects how the plugin was installed:

| Install Mode | Detection | Update Strategy | Safety Guards |
| :--- | :--- | :--- | :--- |
| **Git Clone** (`install.sh` / `install.ps1` / `git clone`) | Regular dir with `.git` | `git fetch` + `git pull --ff-only` + `node --check` | Handles `--depth 1` shallow clones; blocks dirty worktrees & diverged commits |
| **Dev Symlink / Junction** (`./install.sh --link` / `.\install.ps1 -Link`) | Symlink or Windows Junction pointing to `.git` repo | `git fetch` + `git pull --ff-only` + `node --check` | Automatically locks auto-update when local repo has uncommitted changes or non-main branch |
| **Directory Copy** (local copy install or ZIP extract) | No `.git` directory | GitHub archive (`.tar.gz` on POSIX / `.zip` via PowerShell on Windows) → temp extract → pre-flight `node --check` → in-place merge swap | Avoids Windows `EBUSY` on active sidecar CWD; rejects broken archives before touching live files; preserves all user settings |

After an update completes, click **🔄 Reload Plugin** (uses `agy plugin disable && enable`) or restart Antigravity to load the new backend process.

---

## Recommended Configuration

All parameters below can be inspected and hot-edited directly in **⚙️ Settings** (saving atomically writes `antigravity.json` and calls `POST /__bili/config/reload` on the running `bili` proxy so changes take effect immediately without restarting `bili` or Antigravity; after manual file edits, click **🔄 Hot-Reload Config**):

| Parameter | Recommended Value | Purpose |
| :--- | :--- | :--- |
| `providers["https://daily-cloudcode-pa.googleapis.com"].models.<id>.context` | `512000` | Matches Antigravity's 512K compaction ceiling (prevents `200K` fallback) |
| `compress.maxContextLimit` | `"60%"` (~307K) | Compresses smoothly well before Antigravity's 512K cutoff |
| `compress.emergencyThresholdPercent` | `"85%"` (~435K) | Emergency safety trigger |
| `compress.nudgeGrowthTokens` / `minPressureBenefitTokens` | `50000` / `30000` | Preserves high prompt-cache hit rates between folds |
| External summary model `outputTokens` | `32768` | Prevents reasoning summary truncation (`finish_reason: "length"`) |
| `externalSummary.budget.targetTimeoutMs` / `totalTimeoutMs` | `120000` / `200000` | Generous timeout headroom for reasoning summary models |
| `externalSummary.budget.maxSummaryBytes` | `262144` (256 KiB) | Prevents overflow when responses include `reasoning_content` |

<details>
<summary>Default isolated file &amp; port layout (safe alongside <code>dsh</code>)</summary>

| Resource | `agy-billion-panel` (Antigravity) | Typical `dsh` Default |
| :--- | :--- | :--- |
| Proxy Port | `127.0.0.1:18789` | `127.0.0.1:8787` |
| `bili` Config (`BILI_CONFIG_FILE`) | `~/.config/billion-context/antigravity.json` | `~/.config/billion-context/billion-context.json` |
| Sessions DB (`BILI_SESSIONS_DIR`) | `~/.local/share/billion-context-antigravity` | `~/.local/share/billion-context` |
| State & Logs (`ACP_LOG_FILE`) | `~/.local/state/billion-context-antigravity/` | `~/.local/state/billion-context/` |
| Plugin Settings & Update Cache | `~/.gemini/antigravity/plugin_data/agy-billion-panel/{settings,update-cache}.json` | — |

</details>

---

## FAQ

<details>
<summary>Why are there dozens of <code>pfa-*</code> entries in <code>bili</code>'s raw session list?</summary>

Before executing terminal commands, Antigravity's language server sends short background command-classification requests (`Classify the following command...`). Because they traverse `CLOUD_CODE_URL` without a main conversation ID, `bili` records them under `pfa-*`. They use ~1% context and do not affect your real sessions; `agy-billion-panel` collapses them by default and provides a one-click toggle to inspect them anytime.

</details>

<details>
<summary>Why did Claude Studio / Usage Monitor previously flicker to 100% mid-turn?</summary>

While a model request is in flight, `bili` temporarily stores a worst-case `1 char = 1 token` estimate in `stats.contextTokens`, while keeping its calibrated value in `contextBest`. Since `v1.3.1`, `agy-billion-panel` reads `contextBest`, guards against uncalibrated `upper` spikes, and retains the last-known session snapshot if a poll times out—eliminating mid-turn `100%` flickers.

</details>

<details>
<summary>Why did my external reasoning summary model fail with <code>External summary response did not complete</code>?</summary>

`bili` defaults `outputTokens` to `8192` and `maxSummaryBytes` to `64 KiB`, and only treats OpenAI responses with `finish_reason === "stop"` as completed. Reasoning models easily exhaust `8192` tokens across thinking + summary text and return `finish_reason: "length"`. Raising `outputTokens` to `32768` and `maxSummaryBytes` to `262144` (available via **✨ Apply Recommended Settings**) resolves this immediately.

</details>

<details>
<summary>How do I uninstall cleanly?</summary>

Run `agy plugin uninstall agy-billion-panel` (or remove `~/.gemini/config/plugins/agy-billion-panel`). Because all CDP hooks are strictly in-memory and reversible, Claude Studio and Usage Monitor remain completely untouched.

</details>

---

## Development & Verification

```bash
npm run check      # Syntax check all backend ESM & frontend scripts
npm test           # Run built-in node:test unit suite (52 tests)
npm run validate   # Run `agy plugin validate --strict .`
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
