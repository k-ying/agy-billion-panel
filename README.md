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

English · [简体中文](README.zh-CN.md) · [Quick Start](#quick-start) · [AI Setup Prompt](#ai-assisted-setup-prompt) · [Architecture](#architecture) · [Companion Sync](#companion-plugin-sync) · [Recommended Config](#recommended-configuration) · [FAQ](#faq) · [Changelog](CHANGELOG.md)

</div>

<br />

**`agy-billion-panel`** is a zero-dependency **Google Antigravity** sidecar plugin for [`billion-context` (`bili`)](https://github.com/ranxianglei/billion-context). It brings live compression & prompt-cache visibility into the Antigravity sidebar, installs/updates `bili` via npm, hot-edits your isolated `antigravity.json` with built-in anti-pitfall checks, and optionally synchronizes **true post-compression context usage** into **Claude Studio** and **Usage Monitor** over local CDP—without modifying a single line of third-party plugin source code.

| Zero-Patch Sync | Runtime Footprint | Environment Isolation | Anti-Pitfall Diagnostics |
| :---: | :---: | :---: | :---: |
| **Reversible CDP**<br><sub>Survives Claude Studio &amp; Usage Monitor updates</sub> | **0 External Deps**<br><sub>Pure Node.js ≥20 ESM · Sidecar + MCP Keeper</sub> | **Port `18789`**<br><sub>Isolated config &amp; DB · Safe alongside `dsh`</sub> | **Live Hot-Config**<br><sub>Auto 512K model check · Anti-truncation guard</sub> |

---

## Quick Start

**Requirements:** **Node.js >= 20** and **Google Antigravity** (Desktop 2.0 / IDE). No `npm install` is needed for the plugin itself.

### One-Command Install (Recommended)

Installs the plugin to `~/.gemini/config/plugins/agy-billion-panel` and automatically runs `agy plugin validate --strict` when `agy` is available:

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/k-ying/agy-billion-panel/main/install.sh | bash
```

> [!TIP]
> **Activating in Antigravity:** Open **Customizations → Installed**, confirm **`agy-billion-panel`** is enabled, then open **`agy-billion-panel`** in the auxiliary sidebar. From **⚙️ Settings**, you can install/update `billion-context` (`bili`), initialize `antigravity.json`, and toggle companion plugin sync.
>
> **macOS On-Demand CDP Launcher (Optional):** Run `./scripts/create-macos-launcher.sh` to create `~/Applications/Antigravity (CDP).app`. It starts the isolated `bili` proxy (`:18789`) on demand with `CLOUD_CODE_URL` + `--remote-debugging-port=0`, and automatically shuts `bili` down when Antigravity exits (no always-on LaunchAgent).

<details>
<summary>More installation options (local clone, symlink dev mode, direct git clone for Windows/macOS/Linux, <code>agy</code> CLI)</summary>

#### Local Clone (Copy or Symlink for Development)
```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

# Copy install into ~/.gemini/config/plugins/agy-billion-panel
./install.sh

# Or symlink so local edits take effect immediately
./install.sh --link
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

## AI-Assisted Setup Prompt

Want an AI coding agent (Antigravity, Claude Code, Codex, etc.) to install, isolate, and configure `agy-billion-panel` + `billion-context` in one pass **without hitting common pitfalls** (port collisions with `dsh`, `200K` fallback on new models, or reasoning summary truncation)? Customize the `[bracketed]` fields and paste the prompt below:

<details>
<summary>Copyable AI one-shot installation &amp; configuration prompt template</summary>

````markdown
Please install and configure `agy-billion-panel` and `billion-context` (`bili`) for my Google Antigravity setup.

### My Preferences (customize before sending)
- Repository: https://github.com/k-ying/agy-billion-panel.git
- Plugin install mode: [copy / --link] (default: copy)
- Isolated bili proxy port: [18789] (must NOT conflict with dsh's 8787)
- Antigravity models I use: [gemini-4-hydrogen-high, gemini-4-neon-xhigh] (add any other models you use)
- Compression thresholds: maxContextLimit=[60%], emergencyThresholdPercent=[85%], nudgeGrowthTokens=[50000], minPressureBenefitTokens=[30000]
- Summary mode: [Option A: main-model self-summary (enabled: false) | Option B: external summary using <provider>/<model>]
- If Option B (external summary):
  - Provider base URL: [e.g. https://api.commandcode.ai/provider/v1]
  - API protocol: [openai | anthropic | google | responses]
  - Credential source: [copy existing ~/.config/billion-context/billion-context.json.summary-credentials.json OR use env var <ENV_NAME>]
  - Fallback target model (optional): [e.g. commandcode/deepseek/deepseek-v4.1-flash]
- macOS on-demand launcher (`~/Applications/Antigravity (CDP).app`): [yes / no]

### Required Anti-Pitfall Guardrails (please follow strictly)
1. **Install `agy-billion-panel`** into `~/.gemini/config/plugins/agy-billion-panel` and run `agy plugin validate --strict ~/.gemini/config/plugins/agy-billion-panel`.
2. **Install `billion-context`** via `npm install -g billion-context --prefix "$HOME/.local"` (no `sudo`).
3. **Full isolation from `dsh` / other `bili` instances**:
   - Port: `18789` (NOT `8787`)
   - Config file (`BILI_CONFIG_FILE`): `~/.config/billion-context/antigravity.json`
   - Sessions DB (`BILI_SESSIONS_DIR`): `~/.local/share/billion-context-antigravity`
   - Log file (`ACP_LOG_FILE`): `~/.local/state/billion-context-antigravity/bili.log`
4. **Configure 512K context windows for Antigravity**:
   - Under `providers["https://daily-cloudcode-pa.googleapis.com"].models`, declare every model I use with `{"context": 512000}` (the field name is `context`, NOT `contextWindow`; undeclared models silently fall back to `200K`).
5. **External summary guardrails (if Option B is selected)**:
   - Because `bili` resolves `${configFile}.summary-credentials.json`, copy credentials to `~/.config/billion-context/antigravity.json.summary-credentials.json` (`chmod 600`) when using `credentialRef`.
   - `bili` does not send `reasoning_effort` in OpenAI external summary payloads and defaults `outputTokens` to `8192` and `maxSummaryBytes` to `64 KiB`. For reasoning models, ALWAYS set `outputTokens: 32768` on each target model and `budget: { targetTimeoutMs: 120000, totalTimeoutMs: 200000, maxSummaryBytes: 262144 }` to prevent `finish_reason: "length"` -> `External summary response did not complete`.
6. **macOS Launcher (if requested)**:
   - Run `./scripts/create-macos-launcher.sh` to create `~/Applications/Antigravity (CDP).app`, launching Antigravity with `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` and `--remote-debugging-port=0`, and stopping `bili` automatically on exit.
7. **Verify**:
   - Confirm `curl http://127.0.0.1:18789/__bili/health` returns `ok: true`, validate the plugin, and report any remaining restart step.
````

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
| **CDP Context Bridge** | [`sidecars/panel/src/cdp-sync.mjs`](sidecars/panel/src/cdp-sync.mjs) | Single-owner lock-coordinated CDP injector using `contextBest` with reversible `__biliOrig` hooks |
| **Hot Config & Diagnostics** | [`sidecars/panel/src/bili-config-service.mjs`](sidecars/panel/src/bili-config-service.mjs) | Atomic `antigravity.json` editor, missing-model detector, and external summary budget guardrails |
| **Built-in `bili` Manager** | [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) | npm update checker, non-blocking installer/updater (`~/.local`), and `inFlight`-safe proxy controls |
| **Companion Detector** | [`sidecars/panel/src/plugin-detector.mjs`](sidecars/panel/src/plugin-detector.mjs) | Detects install & enabled state for `agy-claude-studio` and `usage-monitor` |
| **macOS On-Demand Launcher** | [`scripts/create-macos-launcher.sh`](scripts/create-macos-launcher.sh) | Builds `~/Applications/Antigravity (CDP).app` with auto-start & exit-watcher cleanup |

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

## Recommended Configuration

All parameters below can be inspected and hot-edited directly in **⚙️ Settings** (`bili` automatically reloads `antigravity.json` without a proxy restart):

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
| Plugin Settings | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` | — |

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
npm test           # Run built-in node:test unit suite (19 tests)
npm run validate   # Run `agy plugin validate --strict .`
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
