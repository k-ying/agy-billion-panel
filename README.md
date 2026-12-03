# agy-billion-panel

[中文文档](./README.zh-CN.md)

An official-format **Google Antigravity** sidecar plugin for [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) with:

- **Live Compression & Cache Dashboard** — Inspect active conversations, compressed block counts, token savings, cache hit rate, and automatically collapse background `pfa-*` command-classification calls.
- **Built-in `billion-context` Installer & Updater** — Check the latest version on npm, install or upgrade `billion-context` into `~/.local` directly from the Settings tab with live output logs, initialize an isolated Antigravity config (`~/.config/billion-context/antigravity.json`), and start/stop/restart the isolated proxy (`127.0.0.1:18789`).
- **Optional, Reversible Zero-Patch CDP Context Sync** — Synchronizes compressed real context usage into **Claude Studio** (`agy-claude-studio`) and **Usage Monitor** (`usage-monitor`) at runtime via Antigravity CDP without modifying a single byte of third-party plugin source code (so upstream updates never conflict).
  - Dedicated per-plugin toggles in **Settings**.
  - Companion plugins that are not installed (or disabled in Antigravity) default to **not injected** with their toggle switches **disabled & greyed out**.
  - Disabling a toggle cleanly restores the original runtime functions immediately.
- **Zero External Runtime Dependencies** — Pure Node.js ESM (`>=20`) + Antigravity `sidecar_sdk`.
- **Native Theme Integration** — Follows Antigravity host CSS variables (`--background`, `--card`, `--foreground`, `--muted-foreground`, `--primary`) with clean light/dark fallbacks.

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
│   │   ├── plugin-detector.mjs        # Detects agy-claude-studio & usage-monitor install/enabled state
│   │   ├── session-service.mjs        # Fetches /__bili/status & /__bili/sessions, filters pfa-*
│   │   ├── bili-manager.mjs           # npm install/update manager & isolated proxy lifecycle
│   │   └── cdp-sync.mjs               # Lock-coordinated, reversible CDP bridge
│   └── web/
│       ├── index.html                 # Overview / Embedded Console / Settings UI
│       ├── styles.css                 # Host-theme aware styling
│       └── app.js                     # Frontend controller
└── tests/                             # Native node:test suite
```

### How Isolation Works

To avoid SQLite lock contention or port collisions with other `bili` instances (such as `dsh` on port `8787`), `agy-billion-panel` uses an isolated Antigravity profile:

| Resource | Path / Endpoint |
| --- | --- |
| Proxy endpoint | `http://127.0.0.1:18789` |
| Config file | `~/.config/billion-context/antigravity.json` |
| Sessions DB dir | `~/.local/share/billion-context-antigravity` |
| Logs & PID state | `~/.local/state/billion-context-antigravity/` |
| Plugin settings | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` |

---

## Installation

### Option 1: Install from a local clone

```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel
./install.sh
```

For local development (symlink `~/.gemini/config/plugins/agy-billion-panel` to your repo):

```bash
./install.sh --link
```

### Option 2: Direct clone into Antigravity plugins directory

```bash
git clone https://github.com/k-ying/agy-billion-panel.git \
  ~/.gemini/config/plugins/agy-billion-panel
```

Then open **Billion Context** from the Antigravity auxiliary sidebar.

---

## Setting Up `billion-context`

1. Open the **Billion Context** sidebar panel and switch to the **⚙️ Settings** tab.
2. Click **⬇️ Install billion-context** (installs `billion-context` into `~/.local` via npm, no `sudo` required).
3. Click **✨ Initialize Default Config** to generate `~/.config/billion-context/antigravity.json` (sets 512K context limits for Antigravity Gemini routes and `60%` / `85%` compression thresholds).
4. On macOS, run `./scripts/create-macos-launcher.sh` to create `~/Applications/Antigravity (CDP).app`. Launching Antigravity through it automatically:
   - Starts the isolated `bili` proxy on `127.0.0.1:18789`
   - Passes `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` and `--remote-debugging-port=0`
   - Stops the `bili` proxy cleanly once Antigravity exits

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
