# Changelog

All notable changes to `agy-billion-panel` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.5.6] - 2027-01-02

### Fixed
- **Fixed Launcher Watcher Prematurely Killing `bili` After Antigravity Symlink / Binary Rename (`antigravity` → `antigravity-app`)**:
  - Newer Linux Antigravity packages symlink `/usr/bin/antigravity` → `/opt/Antigravity/antigravity-app`, causing the running process name to be `antigravity-app`. Because `v1.5.5`'s `agy-bili-watcher-v2` only matched the symlink basename (`antigravity`), it mistook the launched Antigravity instance as already exited right after startup and immediately terminated `bili` with `SIGTERM`, leaving Antigravity pointing at a dead `CLOUD_CODE_URL` proxy.
  - Updated [`scripts/create-linux-launcher.sh`](scripts/create-linux-launcher.sh) to resolve `readlink -f "${TARGET_BIN}"` at runtime (matching both the symlink path/basename and real target path/basename, plus `antigravity-app` and `/opt/Antigravity/antigravity-app` candidate detection), require 2 consecutive offline checks (`1.5s` apart) before stopping `bili` to prevent transient exec/handoff false kills, and bump the watcher tag to `agy-bili-watcher-v3` (automatically replacing lingering v1/v2 watchers).
  - Hardened [`scripts/create-macos-launcher.sh`](scripts/create-macos-launcher.sh) to read `CFBundleExecutable` from `Info.plist`, match executables under `${TARGET_APP}/Contents/MacOS/` (still excluding `bili`/`billion-context`), debounce exit detection (`2` misses), and upgrade to `agy-bili-watcher-v3`.
  - Hardened [`scripts/create-windows-launcher.ps1`](scripts/create-windows-launcher.ps1) to include `Antigravity-app.exe` candidates, resolve symlink/realpath target names in `isTargetProcessAlive()`, and require 2 consecutive misses before stopping `bili`.
- **Added Runtime `NODE_BIN` Fallback Across All Platform Launchers**:
  - Previously, generated launchers baked the `node` path discovered at creation time; if that path later disappeared (for example after changing Node version managers or removing `~/.local/bin/node`), `bili` silently failed to start on launch.
  - Linux, macOS, and Windows launchers now validate the baked `NODE_BIN` at runtime and automatically fall back to `node` in `PATH` / standard system locations (or `process.execPath` on Windows).
- **Tests & Documentation**:
  - Added end-to-end regression test coverage in [`tests/launcher-service.test.mjs`](tests/launcher-service.test.mjs) verifying symlink-renamed Linux binaries, v2 → v3 watcher upgrade replacement, and runtime `NODE_BIN` fallback.

## [1.5.5] - 2026-12-25

### Fixed
- **Fixed Linux (and macOS/Windows) Launcher Exit-Watcher Self-Preservation Deadlock**:
  - Previously, because the sidecar runs inside Antigravity's Electron host (`process.execPath` points to `/opt/Antigravity/antigravity`, `Antigravity`, or `Antigravity.exe`), [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) spawned/restarted `bili` under the Antigravity Electron binary instead of standalone `node`, and [`sidecars/panel/src/launcher-service.mjs`](sidecars/panel/src/launcher-service.mjs) forwarded that Electron `execPath` as `AGY_NODE_BIN` / `-NodeExe`. Meanwhile, the Linux watcher's `agy_alive()` matched any process line containing the substring `antigravity` without excluding `bili.pid` or `billion-context`, causing the watcher to mistake the Electron-spawned `bili` process (or unrelated commands mentioning `antigravity` in their arguments) for a live Antigravity window and never shut down `bili` on exit.
  - Added `isNodeBinaryPath()` and `resolveNodeExecutable()` in [`sidecars/panel/src/platform-utils.mjs`](sidecars/panel/src/platform-utils.mjs) and wired them into [`sidecars/panel/src/bili-manager.mjs`](sidecars/panel/src/bili-manager.mjs) and [`sidecars/panel/src/launcher-service.mjs`](sidecars/panel/src/launcher-service.mjs) so `bili` and generated launchers always prefer a standalone `node` binary (stripping inherited `ELECTRON_RUN_AS_NODE`, and falling back to Electron `execPath` with `ELECTRON_RUN_AS_NODE=1` only when no standalone `node` exists).
  - Hardened [`scripts/create-linux-launcher.sh`](scripts/create-linux-launcher.sh) and [`scripts/create-macos-launcher.sh`](scripts/create-macos-launcher.sh):
    - `agy_alive()` now matches the actual Antigravity executable path/basename (including `.AppImage` mounts) instead of arbitrary argument substrings, dynamically excludes the current `$BILI_PID_FILE` PID, watcher PID, `billion-context`, `antigravity-cdp`, and `bili` invocations, and verifies the target process command before sending `SIGTERM` to avoid killing recycled PIDs.
    - Tagged the upgraded watcher as `agy-bili-watcher-v2` so relaunching with a regenerated launcher automatically stops any lingering pre-v2 stuck watcher; rejected non-`node` `AGY_NODE_BIN` values and unset inherited `ELECTRON_RUN_AS_NODE`.
  - Hardened [`scripts/create-windows-launcher.ps1`](scripts/create-windows-launcher.ps1) to reject non-`node` `-NodeExe` / `AGY_NODE_BIN` inputs and parse `tasklist` CSV PIDs so `isTargetProcessAlive()` ignores `bili.pid` and the watcher PID.
  - **Upgrade note (Linux/macOS/Windows):** Existing launcher users should re-click **🚀 一键生成当前平台启动器** in **⚙️ Settings** (or re-run the platform `scripts/create-*-launcher.*` script) once to refresh the wrapper with `agy-bili-watcher-v2`.
- **Tests & Documentation**:
  - Added unit and end-to-end Linux watcher lifecycle simulation tests in [`tests/platform-utils.test.mjs`](tests/platform-utils.test.mjs), [`tests/bili-manager.test.mjs`](tests/bili-manager.test.mjs), and [`tests/launcher-service.test.mjs`](tests/launcher-service.test.mjs).

## [1.5.4] - 2026-12-07

### Added
- **Prominent Upstream `billion-context` (`≤ v0.1.219`) `thought_signature` 400 Warning & Pre-Install Consent Gate**:
  - Added a prominent amber alert banner (`#upstream-bug-notice`) at the top of the **📊 概览** tab (collapsible to a persistent compact recovery reminder, never hidden completely) plus a matching warning inside **⚙️ 设置 → Billion Context 本体安装与更新** (`#bili-upstream-bug-notice`), explaining the upstream Gemini parallel tool-call `thought_signature` HTTP 400 bug, clarifying that native Antigravity conversations remain intact and can be resumed with the original Antigravity app, and providing a one-click **查看追踪** button (`/api/open-upstream-issue` → upstream issue `#7977`).
  - Added prominent `> [!WARNING]` disclosure blocks near the top of [`README.md`](README.md) and [`README.zh-CN.md`](README.zh-CN.md) with upstream issue/PR tracking links (`#6887`, `#7913`, `#7977`, `#7914`, `#7915`, `#6888`, `#7965`).
  - Added a mandatory blocking **Phase 0 Upstream Bug Consent Dialog** (`ask_question`) to [`AInstall.md`](AInstall.md) before any installation or probing begins—requiring the user to explicitly acknowledge the upstream bug and fallback-to-stock-Antigravity recovery method, and aborting immediately with zero system changes if declined.
  - Added regression test coverage in [`tests/web-assets.test.mjs`](tests/web-assets.test.mjs).

## [1.5.3] - 2026-12-06

### Added
- **Silent Daily Background Update Checker & Settings Tab Orange Dot**:
  - Added [`sidecars/panel/src/update-scheduler.mjs`](sidecars/panel/src/update-scheduler.mjs) to check for newer releases of both `agy-billion-panel` and `billion-context` silently in the background (~10s after sidecar startup, then throttled to once per 24 hours).
  - Persists successful check timestamps and versions to `~/.gemini/antigravity/plugin_data/agy-billion-panel/update-cache.json` (hydrated immediately on startup so `/api/overview` never blocks on network I/O, and shared with manual **🔍 检查更新** clicks).
  - Silent background failures (offline / timeout / rate limit) never pollute UI error banners and back off automatically.
  - Added a subtle orange indicator dot (`#tab-settings-dot`) on the **⚙️ 设置** tab (with tooltip summarizing pending updates / reload / proxy restart items) plus matching orange dots on the collapsed **agy-billion-panel 插件本体更新** and **Billion Context 本体安装与更新** cards; clears automatically once updated.
  - Added an **每日静默检查更新** (`autoCheckUpdates`, default `true`) toggle inside **⚙️ 设置 → agy-billion-panel 插件本体更新**.
- **Tests & Documentation**:
  - Added unit tests in [`tests/update-scheduler.test.mjs`](tests/update-scheduler.test.mjs) and updated [`tests/config.test.mjs`](tests/config.test.mjs) and [`tests/web-assets.test.mjs`](tests/web-assets.test.mjs).
  - Updated [`README.md`](README.md) and [`README.zh-CN.md`](README.zh-CN.md) (including Star History embed parameters).

## [1.5.2] - 2026-12-06

### Fixed
- **Triggered `billion-context` In-Memory Hot-Reload After Settings Config Changes**:
  - Previously, saving compression settings (including toggling **启用外部摘要服务**, editing thresholds/timeouts/output budgets, applying recommended defaults, or adding/removing 512K models) only wrote `antigravity.json` to disk without notifying the running `bili` proxy. Because `bili` caches `routes`, `namedProviders`, and `compress` in memory and does not `fs.watch` the config file, changes did not take effect until `bili` was restarted or reloaded manually.
  - Added `reloadBiliConfig()` (`POST /__bili/config/reload`) in [`sidecars/panel/src/bili-config-service.mjs`](sidecars/panel/src/bili-config-service.mjs) and wired it into `/api/bili/config/update` and `/api/bili/init-config` in [`sidecars/panel/main.mjs`](sidecars/panel/main.mjs).
  - Added a dedicated `/api/bili/config/reload` endpoint and **🔄 热重载配置** button in **⚙️ Settings** for reloading after manual edits to `antigravity.json`, along with accurate reload status toasts (`reloaded` vs proxy offline vs reload error).
- **Empty External-Summary Targets Guardrail**:
  - `patchBiliConfig()` now blocks enabling `externalSummary.enabled = true` when `externalSummary.targets` is empty (which otherwise causes `bili` to reject and ignore the entire `compress` block), and `readBiliConfigSummary()` surfaces an explicit `empty_external_targets` warning if encountered on disk.
- **Documentation & Tests**:
  - Updated [`AInstall.md`](AInstall.md), [`README.md`](README.md), and [`README.zh-CN.md`](README.zh-CN.md) to document `POST /__bili/config/reload` hot-reload behavior accurately, and added regression tests in [`tests/bili-config-service.test.mjs`](tests/bili-config-service.test.mjs) and [`tests/web-assets.test.mjs`](tests/web-assets.test.mjs).

## [1.5.1] - 2026-12-04

### Changed
- **Reordered & Collapsible Accordion Settings Cards (`⚙️ Settings`)**:
  - Reordered Settings cards by typical workflow frequency:
    1. **按需代理与 CDP 独立启动器**
    2. **第三方上下文插件注入设置**
    3. **Antigravity 压缩配置与防踩坑自检**
    4. **agy-billion-panel 插件本体更新**
    5. **Billion Context 本体安装与更新**
  - Converted all 5 cards into Claude Studio–style collapsible accordion cards (collapsed by default) with a live summary status badge on each header (`已生成` / `2/2 已同步` / `60% / 85%` / `v1.5.1` / `在线 v0.1.218`) and animated chevron, persisting expanded state in `localStorage`.
  - Clicking the quick ⚙️ button on the Overview sync card automatically jumps to Settings and expands **第三方上下文插件注入设置**.

## [1.5.0] - 2026-12-04

### Added
- **Full Windows & Linux Support (Installers, Independent On-Demand Launchers & Settings Button)**:
  - Added [`install.ps1`](install.ps1) for Windows PowerShell (`irm .../install.ps1 | iex`, copy mode, `-Link` with automatic directory Junction fallback when Developer Mode/admin is absent, and GitHub ZIP fallback when `git` is absent); aligned [`install.sh`](install.sh) copy bundle list and added Node.js `>= 20` pre-flight check.
  - Added [`scripts/create-windows-launcher.ps1`](scripts/create-windows-launcher.ps1) to generate independent Desktop & Start Menu `Antigravity (CDP).lnk` shortcuts (without modifying original shortcuts), backed by a zero-flash hidden launcher (`wscript.exe` + Node helper) that starts isolated `bili` on demand, sets `CLOUD_CODE_URL` + `--remote-debugging-port=0`, and stops `bili` when Antigravity exits.
  - Added [`scripts/create-linux-launcher.sh`](scripts/create-linux-launcher.sh) to generate `~/.local/bin/antigravity-cdp` and `~/.local/share/applications/antigravity-cdp.desktop` with AppImage mount-env cleanup and exit watcher.
  - Added [`sidecars/panel/src/launcher-service.mjs`](sidecars/panel/src/launcher-service.mjs), backend routes (`/api/launcher/info`, `/api/launcher/create`, `/api/open-file` `kind: 'launcher'`), and a new **「按需代理与 CDP 独立启动器」** card in **⚙️ Settings** with a one-click **「🚀 一键生成当前平台启动器」** button.
  - Added [`sidecars/panel/src/platform-utils.mjs`](sidecars/panel/src/platform-utils.mjs) centralizing cross-platform `PATH` merging, `.cmd`/`.bat` safe invocation (`ComSpec /d /s /c` + `windowsHide: true`, plus `npm-cli.js` direct Node execution), flat Windows `npm --prefix` package discovery, and cross-OS external URL/file opening.
  - Upgraded [`AInstall.md`](AInstall.md), [`README.md`](README.md), and [`README.zh-CN.md`](README.zh-CN.md) for macOS, Linux, and Windows PowerShell, and expanded GitHub Actions CI to a 3-OS matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`).

### Fixed
- **Windows `spawn EINVAL` & Flat npm Prefix Bugs**: Resolved Node.js CVE-2024-27980 `EINVAL` failures when spawning `.cmd` shims (`npm.cmd`, `bili.cmd`, `agy.cmd`), switched `bili` startup/version probing to run `node <dist/index.js>` directly (accurate PID + zero CMD window flash), and handled Windows flat `<prefix>\node_modules\billion-context` layout.
- **Windows Self-Updater `EBUSY` & GNU `tar` Drive-Colon Failure**: Copy-mode updates now use PowerShell `.zip` extraction on Windows (avoiding Git Bash GNU `tar` misinterpreting `C:\`) and perform in-place recursive file merges with rollback backup instead of deleting the active `sidecars/panel` CWD.
- **Cross-Platform CDP Discovery, Atomic Writes & External Openers**:
  - Expanded `DevToolsActivePort` discovery across `Antigravity` / `Antigravity IDE` / `%LOCALAPPDATA%` / `AG_CDP_PORT`, added `browserWsPath` + `/json/version` liveness verification with a 15s stale-port negative cache, and extended main-page URL matching to `localhost`, `[::1]`, and `file://`.
  - Respect `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME`, `ANTIGRAVITY_GEMINI_DIR`, and `AGY_BILLION_PANEL_PLUGIN_DATA` consistently with `billion-context`.
  - Added Windows `EPERM`/`EBUSY` retry + direct-write fallback in `writeJsonAtomic()`, guarded `fs.watch` against Linux `ENOSPC` inotify exhaustion, fixed Linux `xdg-open` 5s pipe-hang timeout (with WSL `wslview` support), and replaced Windows `cmd /c start` (which broke on `&` URLs) with hidden PowerShell `Start-Process` / `explorer.exe /select`.

## [1.4.0] - 2026-12-04

### Added
- **Built-in Mode-Aware Plugin Self-Updater (`⚙️ Settings → agy-billion-panel 插件本体更新`)**:
  - New zero-dependency [`sidecars/panel/src/plugin-updater.mjs`](sidecars/panel/src/plugin-updater.mjs) and sidecar APIs (`/api/plugin/info`, `/api/plugin/update`, `/api/plugin/job`, `/api/plugin/reload`, `/api/plugin/changelog`).
  - Checks remote `raw.githubusercontent.com/k-ying/agy-billion-panel/main/plugin.json` (no GitHub API rate limit) with automatic fallback to GitHub Releases API.
  - Automatically detects installation mode and picks the matching safe upgrade strategy:
    - **Git Clone (`git-clone`) & Dev Symlink (`git-symlink`)**: Enforces clean-worktree, allowed-branch (`main`/`master`/`release/*`), and fast-forward-only (`git merge-base --is-ancestor` + `git pull --ff-only`) guards so local uncommitted edits or unpushed commits are never overwritten; supports shallow (`--depth 1`) clones created by `install.sh`.
    - **Copy / Symlink-Copy (`copy` / `symlink-copy`, no `.git`)**: Downloads the official GitHub tarball to a temporary directory, verifies manifest identity and runs `node --check` on every `.mjs`/`.js` script *before* touching live files, then performs a rollback-safe bundle swap while keeping all user settings (`~/.gemini/antigravity/plugin_data/`) and proxy configs untouched.
  - Automatically detects disk vs running process version mismatch (`reloadRequired`), exposes a one-click **「🔄 重载插件」** action via detached `agy plugin disable && enable` (with graceful manual fallback if `agy` CLI is absent), and links directly to `CHANGELOG.md`.
  - Added full unit test suite in [`tests/plugin-updater.test.mjs`](tests/plugin-updater.test.mjs) covering all 4 install modes, shallow clones, dirty worktrees, diverged branches, corrupted tarballs, and reload spawning.

## [1.3.4] - 2026-12-04

### Fixed
- **Fixed Claude Studio Context Breakdown & Stacked Bar Mismatch (`HOOK_VERSION = 4`)**:
  - Previously, the CDP hook on `__agCsUsageCore.analyzeActiveConversation()` patched `contextUsed` / `msgTokens` / `toolIoTokens`, but did not scale `chatMsgTokens`, `toolResultsTokens`, `topSteps`, or `toolBreakdown`—the exact fields Claude Studio renders in its stacked progress bar, **"上下文窗口构成明细"** rows, and **Tools/Agents** leaderboard. This caused the outer hero metric to show the real compressed usage (e.g. `102.9K / 512.0K`) while the breakdown rows still showed uncompressed values (e.g. `436.5K` / `548.7K`) and a 100%-filled bar.
  - Updated `sidecars/panel/src/cdp-sync.mjs` to proportionally scale `chatMsgTokens`, `toolResultsTokens`, `toolIoTokens`, `userMsgTokens`, `botMsgTokens`, `msgChildren`, `topSteps`, `toolBreakdown` (and `sysChildren` / `toolsChildren` when needed) while guaranteeing `sysTokens + toolsTokens + chatMsgTokens + toolResultsTokens + overheadTokens === contextUsed`.
  - Added regression test in `tests/cdp-sync.test.mjs`.

## [1.3.3] - 2026-12-03

### Changed
- **In-Sidebar Session Deep-Linking**:
  - Clicking **打开** on any session in **📊 概览** now switches directly to the sidebar **🖥 控制台** tab and navigates the embedded `billion-context` console to `#/session/<sessionId>` instead of jumping out to the system browser.
  - Updated **↻ 重载** and **🌐 浏览器打开** inside the Console tab (plus `/api/open-web` in `sidecars/panel/main.mjs`) to preserve and deep-link to `#/session/<sessionId>` accurately.
- **Interactive `AInstall.md` & Concise README AI Setup Prompt**:
  - Added [`AInstall.md`](AInstall.md) with a structured Phase 0 → Phase 3 agent runbook that instructs AI coding agents to pop up an interactive choice dialog (`ask_question` / `AskUserQuestion`) for install mode, summary mode, compression thresholds, 512K model declarations, and macOS launcher before executing automatically with all anti-pitfall guardrails.
  - Simplified the AI one-click setup section in `README.md` and `README.zh-CN.md` down to a single copy-paste sentence referencing `AInstall.md`.
- Added regression tests in `tests/web-assets.test.mjs` for in-sidebar `#/session/` navigation and `AInstall.md` guardrails.

## [1.3.2] - 2026-12-03

### Changed
- **Unified Plugin Identity & Status Pill Clarity**:
  - Updated plugin display name, sidebar pane title/tooltip, and header title from `Billion Context` to `agy-billion-panel` (`plugin.json`, `sidecars/panel/sidecar.json`, `sidecars/panel/web/index.html`) to clearly distinguish the Antigravity panel plugin from the underlying `billion-context` core service.
  - Updated the header status pill format to `Billion Context v<version> · 在线/离线` (plus `Billion Context · 未安装 / 检测中… / 读取失败`), with responsive header wrapping for narrow sidebars.
- **Clearer Third-Party Context Sync Labels**:
  - Overview sync card title -> `第三方上下文插件同步（免改源码注入）` and status line -> `CDP调试端口 :<port> · Claude Studio ✓ · Usage Monitor ✓`.
  - Settings section title -> `第三方上下文插件注入设置` and status line -> `CDP端口 :<port> · ...`.
- Added regression checks in `tests/web-assets.test.mjs`.

## [1.3.1] - 2026-12-03

### Fixed
- **Eliminated 100% mid-turn context flicker in Claude Studio & Usage Monitor**:
  - Added `resolveDisplayContextTokens()` in `sidecars/panel/src/session-service.mjs` to prefer `bili`'s `contextBest.tokens` (calibrated estimate mid-turn, exact `usage` after settlement) over raw `contextTokens` (which `bili` temporarily sets to a 1-char-per-token `est.upperBound` while a request is in flight).
  - Updated `sidecars/panel/src/cdp-sync.mjs` to use `resolveDisplayContextTokens()`, retain `lastKnownSessionsMap` across transient `/__bili/sessions` timeouts instead of clearing `globalThis.__biliLiveSessions` to `{}`, and guard against unanchored `kind === 'upper'` spikes.
- Added regression unit test in `tests/session-service.test.mjs`.

## [1.3.0] - 2026-12-03

### Added
- **Antigravity Compression Config Editor & Anti-Pitfall Diagnostics**:
  - Added `sidecars/panel/src/bili-config-service.mjs` plus Sidecar APIs `/api/bili/config/get` and `/api/bili/config/update` for atomic hot-editing of `~/.config/billion-context/antigravity.json`.
  - Automatically detects active Antigravity models missing from the `512000` context map (which would otherwise fall back to `200K`) with 1-click `+ <model> (512K)` registration.
  - Automatically flags low external-summary reasoning budgets (`outputTokens < 16384` or `maxSummaryBytes < 128 KiB`) that trigger `finish_reason: "length"` -> `External summary response did not complete`.
  - Added **✨ Apply Recommended Settings** button in **⚙️ Settings** (preserves existing provider URLs and credential references) plus inline editors for compression thresholds, external summary toggle, timeouts, output budgets, and declared models.
  - Added unit tests in `tests/bili-config-service.test.mjs`.
- **AI-Assisted Setup Prompt Templates**:
  - Added copy-paste ready AI installation & configuration prompt templates with anti-pitfall guardrails to both `README.md` and `README.zh-CN.md`.

## [1.2.0] - 2026-12-03

### Added
- **Standalone Repository & Official Plugin Structure**:
  - Official Antigravity plugin manifest (`plugin.json`), aux-pane sidecar (`sidecars/panel/sidecar.json`), zero-tool stdio MCP keeper (`mcp_config.json` / `mcp-keeper.mjs`), copy/symlink installer (`install.sh`), macOS on-demand CDP launcher generator (`scripts/create-macos-launcher.sh`), and GitHub Actions CI.
- **Live Overview & Embedded Console**:
  - Real-time KPI cards, session context bars, embedded `/__bili/` iframe tab, and automatic collapsing/toggling of internal `pfa-*` command-classification sessions.
  - Host-theme aware styling (`--background`, `--card`, `--foreground`, `--muted-foreground`) to stay readable in both dark and light modes.
- **Built-in `billion-context` Installer, Updater & Proxy Lifecycle Manager**:
  - Check npm latest version, install/upgrade `billion-context` into `~/.local` with live streaming job logs, initialize default `antigravity.json`, and start/stop/restart the isolated proxy (`127.0.0.1:18789`) with `inFlight` safety protection.
- **Optional, Reversible Zero-Patch CDP Context Sync**:
  - Runtime CDP synchronization for **Claude Studio (`agy-claude-studio`)** and **Usage Monitor (`usage-monitor`)** without modifying third-party plugin source code.
  - Companion plugin auto-detection with per-plugin switches in **⚙️ Settings**; uninstalled or disabled companion plugins default to not injected and render greyed-out disabled switches; toggling off immediately restores original wrapped functions (`__biliOrig`).

### Fixed
- **Sidecar `plugin://` 401 Script Load Fix**:
  - Changed `<script type="module" src="/app.js">` to a classic `<script src="/app.js">` wrapped in an IIFE so Antigravity's `plugin://` custom protocol attaches sidecar auth credentials; added regression test in `tests/web-assets.test.mjs`.
