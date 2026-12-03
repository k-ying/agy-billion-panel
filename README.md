# agy-billion-panel

[中文文档](./README.zh-CN.md) · [Changelog](./CHANGELOG.md)

An official-format **Google Antigravity** sidecar plugin for [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) with:

- **Live Compression & Cache Dashboard** — Inspect active conversations, compressed block counts, token savings, cache hit rate, and automatically collapse background `pfa-*` command-classification calls.
- **Built-in `billion-context` Installer & Updater** — Check the latest version on npm, install or upgrade `billion-context` into `~/.local` directly from **⚙️ Settings** with live output logs, and start/stop/restart the isolated proxy (`127.0.0.1:18789`).
- **Visual Compression Config Editor & Anti-Pitfall Diagnostics** — Live-edit `~/.config/billion-context/antigravity.json` (hot-reloaded by `bili`, no restart needed) right inside **⚙️ Settings**:
  - Automatically detects newly switched Antigravity models (e.g., `gemini-4-neon-xhigh`) missing from the `512000` context map (which would otherwise fall back to `200K`) and offers 1-click `+ 512K` registration.
  - Detects low `outputTokens` (`< 16384`, default `8192`) or low `maxSummaryBytes` (`< 128 KiB`, default `64 KiB`) when using reasoning models for external summary (which otherwise causes `finish_reason: "length"` -> `External summary response did not complete`).
  - One-click **✨ Apply Recommended Settings** button.
- **Optional, Reversible Zero-Patch CDP Context Sync** — Synchronizes compressed real context usage into **Claude Studio** (`agy-claude-studio`) and **Usage Monitor** (`usage-monitor`) at runtime via Antigravity CDP without modifying third-party plugin source code.
  - Dedicated per-plugin toggles in **⚙️ Settings**.
  - Companion plugins that are not installed (or disabled in Antigravity) default to **not injected** with their toggle switches **disabled & greyed out**.
  - Disabling a toggle cleanly restores the original runtime functions immediately.
  - Uses `bili`'s calibrated `contextBest` reading and retains cached session readings across transient poll timeouts to prevent 100% mid-turn flicker while requests are in flight.
- **Zero External Runtime Dependencies** — Pure Node.js ESM (`>=20`) + Antigravity `sidecar_sdk`.

---

## 🤖 AI-Assisted Installation & Setup Prompt Template

Want an AI coding agent (Antigravity, Claude Code, Codex, etc.) to install, isolate, and configure everything automatically **without hitting common pitfalls**? Edit the bracketed fields below and paste the prompt directly to your AI:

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
   - Under `providers["https://daily-cloudcode-pa.googleapis.com"].models`, declare every model I use with `{"context": 512000}` (note: the field name is `context`, NOT `contextWindow`; undeclared models silently fall back to 200K!).
5. **External summary guardrails (if Option B is selected)**:
   - Because `bili` uses `${configFile}.summary-credentials.json`, if using `credentialRef`, copy credentials to `~/.config/billion-context/antigravity.json.summary-credentials.json` (`chmod 600`).
   - `bili` does NOT pass `reasoning_effort` in OpenAI external summary payloads, and defaults `outputTokens` to `8192` and `maxSummaryBytes` to `64 KiB`. For reasoning models, ALWAYS set `outputTokens: 32768` on each target model and `budget: { targetTimeoutMs: 120000, totalTimeoutMs: 200000, maxSummaryBytes: 262144 }` to prevent `finish_reason: "length"` -> `External summary response did not complete`.
6. **macOS Launcher (if requested)**:
   - Run `./scripts/create-macos-launcher.sh` to create `~/Applications/Antigravity (CDP).app`, which starts `bili` on demand with `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` + `--remote-debugging-port=0`, and automatically stops `bili` when Antigravity exits (no always-on LaunchAgent).
7. **Verify**:
   - Confirm `curl http://127.0.0.1:18789/__bili/health` returns `ok: true`, validate the plugin, and report what remains (e.g. restarting Antigravity via `Antigravity (CDP).app`).
````

---

## Architecture

```text
agy-billion-panel/
├── plugin.json                        # Antigravity plugin manifest
├── mcp_config.json                    # Zero-tool MCP keeper (runs CDP sync even when sidebar is closed)
├── assets/logo.svg                    # Plugin icon
├── install.sh                         # Copy or symlink installer
├── scripts/
│   └── create-macos-launcher.sh       # Builds ~/Applications/Antigravity (CDP).app (on-demand bili)
├── sidecars/panel/
│   ├── sidecar.json                   # Sidecar aux-pane manifest
│   ├── main.mjs                       # Sidecar HTTP & protected JSON API server
│   ├── mcp-keeper.mjs                 # Zero-tool stdio MCP server keeping CDP sync alive
│   ├── src/
│   │   ├── config.mjs                 # Persistent settings, path resolution, default bili config
│   │   ├── bili-config-service.mjs    # Antigravity bili config editor & anti-pitfall diagnostics
│   │   ├── plugin-detector.mjs        # Detects agy-claude-studio & usage-monitor install/enabled state
│   │   ├── session-service.mjs        # Fetches /__bili/status & /__bili/sessions, filters pfa-*
│   │   ├── bili-manager.mjs           # npm install/update manager & isolated proxy lifecycle
│   │   └── cdp-sync.mjs               # Lock-coordinated, reversible CDP bridge
│   └── web/
│       ├── index.html                 # Overview / Embedded Console / Settings UI
│       ├── styles.css                 # Host-theme aware styling
│       └── app.js                     # Frontend controller (classic script for plugin:// auth)
└── tests/                             # Native node:test suite
```

### Recommended Antigravity `bili` Configuration

You can view and hot-edit all of these directly in **⚙️ Settings → Antigravity Compression Config**:

| Parameter | Recommended Value | Why |
| --- | --- | --- |
| `providers["https://daily-cloudcode-pa.googleapis.com"].models.<id>.context` | `512000` | Aligns `bili` with Antigravity's 512K compaction ceiling (undeclared models fall back to `200K` or `1M`) |
| `compress.maxContextLimit` | `"60%"` (~307K) | Compresses smoothly well before Antigravity's own 512K ceiling |
| `compress.emergencyThresholdPercent` | `"85%"` (~435K) | Emergency safety trigger |
| `compress.nudgeGrowthTokens` / `minPressureBenefitTokens` | `50000` / `30000` | Balanced cadence that preserves prompt cache hits |
| External summary model `outputTokens` | `32768` | Default `8192` truncates reasoning models (`finish_reason: "length"` -> failure) |
| `externalSummary.budget.targetTimeoutMs` / `totalTimeoutMs` | `120000` / `200000` | Gives reasoning summary models ample headroom |
| `externalSummary.budget.maxSummaryBytes` | `262144` (256 KiB) | Default `64 KiB` can overflow when responses include `reasoning_content` |

---

## Manual Installation

```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

# Copy install into ~/.gemini/config/plugins/agy-billion-panel
./install.sh

# Or symlink for local development
./install.sh --link
```

Or clone directly into Antigravity's plugins directory:

```bash
git clone https://github.com/k-ying/agy-billion-panel.git \
  ~/.gemini/config/plugins/agy-billion-panel
```

### macOS On-Demand Launcher (Optional)

To start the isolated `bili` proxy only when launching Antigravity and stop it automatically on exit (without a background LaunchAgent):

```bash
./scripts/create-macos-launcher.sh
```

This creates `~/Applications/Antigravity (CDP).app`, which starts `bili` on `127.0.0.1:18789`, injects `CLOUD_CODE_URL`, enables `--remote-debugging-port=0`, and tears down `bili` when Antigravity quits.

### Isolation Paths (Safe Alongside `dsh`)

| Resource | Antigravity Isolated Instance | Default `dsh` / Global `bili` |
| --- | --- | --- |
| Proxy Port | `127.0.0.1:18789` | `127.0.0.1:8787` |
| `bili` Config | `~/.config/billion-context/antigravity.json` | `~/.config/billion-context/billion-context.json` |
| Sessions DB | `~/.local/share/billion-context-antigravity` | `~/.local/share/billion-context` |
| Logs & State | `~/.local/state/billion-context-antigravity/` | Default state dir |
| Plugin Settings | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` | — |

---

## Companion Plugin Injection Matrix

In **⚙️ Settings → Plugin Context Sync (CDP)**:

| Companion Plugin | Detection Status | Toggle State | Runtime Behavior |
| --- | --- | --- | --- |
| `agy-claude-studio` | Installed & enabled | Interactive (default ON) | Wraps `__agCsUsageCore.analyzeActiveConversation`; unwraps immediately when toggled OFF |
| `agy-claude-studio` | Not installed or disabled | Unchecked & disabled (greyed out) | Never injected |
| `usage-monitor` | Installed & enabled | Interactive (default ON) | Intercepts `/api/telemetry` in sidecar & overlay; unwraps immediately when toggled OFF |
| `usage-monitor` | Not installed or disabled | Unchecked & disabled (greyed out) | Never injected |

---

## Development & Verification

```bash
npm run check      # Syntax check all ESM & browser scripts
npm test           # Run built-in node:test unit suite
npm run validate   # Run `agy plugin validate --strict .`
```

## License

MIT
