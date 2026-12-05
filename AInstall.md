# AInstall — AI-Assisted Interactive Installation Guide

> **For AI Agents (Google Antigravity / Claude Code / Codex / Cursor):**
> When a user asks you to install `agy-billion-panel` and `billion-context` (`bili`) following this document, **do not guess preferences silently**. Follow **Phase 0 → Phase 1 (interactive choice dialog) → Phase 2 (automated execution) → Phase 3 (verification)** strictly in order.
>
> **Cross-platform rule:** Adapt all shell commands to the user's actual OS (`macOS` / `Linux` → bash/zsh; `Windows` → PowerShell 5.1 / 7+). On Windows PowerShell, **never** run `which`, `chmod`, or `curl -sf` (in PowerShell 5.1 `curl` is an alias for `Invoke-WebRequest` and rejects `-sf`); use `Get-Command`, `Test-Path`, and `Invoke-RestMethod` instead.

---

## Phase 0 — Silent Pre-Flight Probe (Before Asking the User)

Run quick read-only checks first so your interactive questions can reflect the user's real machine:

1. **OS & Node.js**:
   - Confirm OS (`macOS` / `Linux` / `Windows`) and `node -v` (`>= 20` required).
2. **Existing `bili` / `dsh` setup**:
   - **macOS / Linux:** Check `command -v bili` or `~/.local/bin/bili`; check `~/.config/billion-context/billion-context.json` and `~/.config/billion-context/billion-context.json.summary-credentials.json`.
   - **Windows (PowerShell):** Check `Get-Command bili -ErrorAction SilentlyContinue`, `Test-Path "$HOME\.local\bili.cmd"`, and `Test-Path "$HOME\.local\node_modules\billion-context\dist\index.js"`; check `Test-Path "$HOME\.config\billion-context\billion-context.json"` and `Test-Path "$HOME\.config\billion-context\billion-context.json.summary-credentials.json"` (if `$env:XDG_CONFIG_HOME` is set, check under `$env:XDG_CONFIG_HOME\billion-context\`).
   - Check if port `18789` is free (default isolated port; **never** reuse `dsh`'s `8787`).
3. **Antigravity CLI & companion plugins**:
   - **macOS / Linux:** `command -v agy` and inspect `~/.gemini/config/plugins/` for `agy-claude-studio`, `usage-monitor`, and any legacy `bili-panel`.
   - **Windows (PowerShell):** `Get-Command agy -ErrorAction SilentlyContinue` (also check `$env:LOCALAPPDATA\Programs\Antigravity\bin\agy.cmd`) and inspect `Get-ChildItem "$HOME\.gemini\config\plugins" -ErrorAction SilentlyContinue`.

---

## Phase 1 — Interactive User Dialog (弹窗询问用户选项)

**IMPORTANT:** Use your host's native interactive multiple-choice dialog tool (e.g., `ask_question` in Google Antigravity, `AskUserQuestion` in Claude Code) to present the options below so the user can click to choose in one go. Only fall back to concise numbered text questions if your client has no native dialog tool.

Ask the following questions (adapt the script name shown in Q1 and Q5 to the user's detected OS; if `18789` is occupied, also ask for an alternative loopback port):

### Q1. 插件安装方式 / Plugin Installation Mode
- `(Recommended) 标准拷贝安装` — macOS/Linux: `./install.sh` · Windows: `.\install.ps1` (installs cleanly into `~/.gemini/config/plugins/agy-billion-panel`).
- `开发软链安装` — macOS/Linux: `./install.sh --link` · Windows: `.\install.ps1 -Link` (creates a symlink or Windows directory junction pointing to the local git clone so edits take effect immediately).

### Q2. 压缩摘要模式 / Compression Summary Mode
- `(Recommended) 方案 A：主模型自摘要（最省事，无需外部 API Key）` — Sets `compress.externalSummary.enabled = false`.
- `方案 B：外部摘要模型（复用本机已有 billion-context.json 的外部摘要服务商与凭据）` — Copies provider/target/credentials safely into the isolated `antigravity.json` (only recommend if Phase 0 detected an existing config/credential file).
- `方案 C：外部摘要模型（手动配置新服务商与模型）` — Follow up once after this dialog to collect Base URL, API protocol (`openai` / `anthropic` / `google` / `responses`), target model(s), and credential source (API key or env var).

### Q3. 压缩触发阈值 / Compression Thresholds (512K Window)
- `(Recommended) 平衡推荐：高压力线 60% (~307K) / 紧急线 85% (~435K) / 增长 50K`
- `温和保守：高压力线 75% (~384K) / 紧急线 95% (~486K) / 增长 50K`
- `激进省流：高压力线 50% (~256K) / 紧急线 80% (~410K) / 增长 35K`

### Q4. 需要声明 512K 窗口的 Antigravity 模型 / Models to Declare at 512K *(multi-select)*
- `(Recommended) 全部预置 Gemini 4 系列（gemini-4-hydrogen-high/medium/low + gemini-4-neon-xhigh/high/medium/low）`
- `仅 Gemini 4 Hydrogen 系列`
- `仅 Gemini 4 Neon 系列`
- *(Users can add any custom model IDs in the dialog's "Other" input.)*

### Q5. 独立按需 CDP 启动器 / On-Demand CDP Launcher *(all platforms)*
Present the platform-appropriate label:
- `(Recommended) 创建独立 Antigravity (CDP) 启动器（启动自动拉起隔离 bili + 注入 CLOUD_CODE_URL 与 CDP 端口，退出自动关闭，不修改原快捷方式）`
  - **macOS:** `~/Applications/Antigravity (CDP).app`
  - **Windows:** Desktop & Start Menu `Antigravity (CDP).lnk` (hidden launch, zero black CMD window)
  - **Linux:** `~/.local/share/applications/antigravity-cdp.desktop` + `~/.local/bin/antigravity-cdp`
- `暂不创建（后续可在插件「⚙️ 设置」中点击「一键生成当前平台启动器」，或自行配置环境变量）`

> Once the user submits their choices (plus provider details if they picked Option C), execute **Phase 2** and **Phase 3** completely automatically without unnecessary back-and-forth.

---

## Phase 2 — Automated Execution & Mandatory Anti-Pitfall Guardrails

Follow every guardrail below strictly to avoid known `billion-context` + Antigravity pitfalls:

### 1. Install `agy-billion-panel` Plugin
- Clone `https://github.com/k-ying/agy-billion-panel.git` (or use the already-cloned repo) and install according to **Q1**:
  - **macOS / Linux:** `./install.sh` (copy) or `./install.sh --link` (symlink)
  - **Windows (PowerShell):** `powershell -ExecutionPolicy Bypass -File .\install.ps1` (copy) or `powershell -ExecutionPolicy Bypass -File .\install.ps1 -Link` (symlink / directory junction)
- Target path must be `~/.gemini/config/plugins/agy-billion-panel` (or `$env:USERPROFILE\.gemini\config\plugins\agy-billion-panel` on Windows).
- If a legacy `bili-panel` directory exists in the plugins folder, uninstall it via `agy plugin uninstall bili-panel` (do **not** manually edit `~/.gemini/config/config.json`).
- Validate with `agy plugin validate --strict <installed-dir>` (and enable via `agy plugin enable agy-billion-panel` if disabled).

### 2. Install `billion-context` (`bili`)
- If `bili` is missing (or the user wants the latest version), install into the user prefix without `sudo` / admin rights:
  - **macOS / Linux:**
    ```bash
    npm install -g billion-context --prefix "$HOME/.local" --no-fund --no-audit
    ```
    Entry binary: `~/.local/bin/bili` → `~/.local/lib/node_modules/billion-context/dist/index.js`.
  - **Windows (PowerShell):**
    ```powershell
    npm install -g billion-context --prefix "$HOME\.local" --no-fund --no-audit
    ```
    > **Windows npm layout note:** `npm -g --prefix` on Windows installs flat files: `$HOME\.local\bili.cmd` and `$HOME\.local\node_modules\billion-context\dist\index.js` (there is no `bin/` or `lib/` subdirectory). Verify with `node "$HOME\.local\node_modules\billion-context\dist\index.js" --version`.

### 3. Enforce Full Environment Isolation (Never Share with `dsh`)
Never share port `8787` or the default `index.db` with `dsh` or another `bili` instance (prevents SQLite lock contention and state cross-talk). Respect `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, and `XDG_STATE_HOME` if set:

| Variable / Resource | Required Isolated Value (macOS / Linux) | Required Isolated Value (Windows) |
| :--- | :--- | :--- |
| Listen address & port | `127.0.0.1:18789` (or user-approved non-8787 port) | `127.0.0.1:18789` |
| `BILI_CONFIG_FILE` | `~/.config/billion-context/antigravity.json` | `%USERPROFILE%\.config\billion-context\antigravity.json` |
| `BILI_SESSIONS_DIR` | `~/.local/share/billion-context-antigravity` | `%USERPROFILE%\.local\share\billion-context-antigravity` |
| `ACP_LOG_FILE` | `~/.local/state/billion-context-antigravity/bili.log` | `%USERPROFILE%\.local\state\billion-context-antigravity\bili.log` |

### 4. Write `antigravity.json` with 512K Declarations
- Under `providers["https://daily-cloudcode-pa.googleapis.com"].models`, declare **every selected model and variant** with `{"context": 512000}`.
  - **CRITICAL:** The field name inside route-scoped `models` MUST be **`context`** (NOT `contextWindow`). Any undeclared Antigravity model silently falls back to `bili`'s `200000` anonymous default and causes false compression pressure and output clamping.
- Set `compress.maxContextLimit`, `compress.emergencyThresholdPercent`, `compress.nudgeGrowthTokens`, and `compress.minPressureBenefitTokens` (`30000` for balanced/conservative, `20000` for aggressive) per **Q3**.
- **Hot-reload whenever `bili` is already running:** `bili` caches `routes`, `namedProviders`, and `compress` in memory at startup and does **not** watch `antigravity.json` on disk (`GET /__bili/config` reads disk directly and does not prove in-memory reload). After editing `antigravity.json` while `127.0.0.1:18789` is running (e.g., enabling/disabling `externalSummary` or adding models), explicitly call `POST /__bili/config/reload` (no Antigravity restart required):
  - **macOS / Linux:** `curl -sf -X POST http://127.0.0.1:18789/__bili/config/reload`
  - **Windows (PowerShell):** `Invoke-RestMethod -Method Post http://127.0.0.1:18789/__bili/config/reload`

### 5. External Summary Guardrails (Only If Option B or C Was Selected)
- **Matching credential file path:** `bili` resolves `credentialRef` from `${configFile}.summary-credentials.json`. When using `credentialRef` in `antigravity.json`, copy/write credentials to `antigravity.json.summary-credentials.json` alongside `antigravity.json`:
  - **macOS / Linux:**
    ```bash
    cp -p ~/.config/billion-context/billion-context.json.summary-credentials.json \
          ~/.config/billion-context/antigravity.json.summary-credentials.json
    chmod 600 ~/.config/billion-context/antigravity.json.summary-credentials.json
    ```
  - **Windows (PowerShell):**
    ```powershell
    Copy-Item "$HOME\.config\billion-context\billion-context.json.summary-credentials.json" `
              "$HOME\.config\billion-context\antigravity.json.summary-credentials.json" -Force
    ```
    *(Skip `chmod 600` on Windows; NTFS profile directories are user-scoped by default.)*
- **Prevent reasoning-model truncation (`External summary response did not complete`):**
  - `bili` does **not** pass `reasoning_effort` in OpenAI external summary payloads, defaults `outputTokens` to `8192`, defaults `maxSummaryBytes` to `64 KiB`, and only accepts `finish_reason === "stop"`.
  - On **every** external summary target model definition under `providers.<provider>.models.<model>`, set **`"outputTokens": 32768`** (and keep `contextWindow` as appropriate).
  - Under `compress.externalSummary.budget`, ALWAYS set:
    ```json
    {
      "targetTimeoutMs": 120000,
      "totalTimeoutMs": 200000,
      "maxSummaryBytes": 262144
    }
    ```
  - If a secondary fallback model is available, include it as the second entry in `compress.externalSummary.targets`.

### 6. Cross-Platform On-Demand CDP Launcher (Only If Q5 Selected Yes)
Run the platform script from the repository (does **not** modify the original Antigravity shortcut or install an always-on background service):
- **macOS:** `./scripts/create-macos-launcher.sh` → generates `~/Applications/Antigravity (CDP).app`.
- **Linux:** `./scripts/create-linux-launcher.sh` → generates `~/.local/bin/antigravity-cdp` + `~/.local/share/applications/antigravity-cdp.desktop`.
- **Windows (PowerShell):** `powershell -ExecutionPolicy Bypass -File .\scripts\create-windows-launcher.ps1` → generates Desktop & Start Menu `Antigravity (CDP).lnk` backed by a hidden launcher (`wscript.exe` + Node helper, zero black CMD flash).

Each launcher:
- Starts the isolated `bili` proxy (`127.0.0.1:18789`) on demand with `BILI_CONFIG_FILE`, `BILI_SESSIONS_DIR`, and `ACP_LOG_FILE`.
- Launches Antigravity with `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` and `--remote-debugging-port=0`.
- Runs a lightweight exit watcher that stops `bili` automatically when Antigravity quits.
- **Do NOT install an always-on `LaunchAgent` / `systemd` / Windows Startup service** unless the user explicitly asks for one.

### 7. Zero Third-Party Source Modification
- **Never** modify source files inside `~/.gemini/config/plugins/agy-claude-studio` or `~/.gemini/config/plugins/usage-monitor`.
- `agy-billion-panel` automatically detects installed/enabled companion plugins and exposes reversible CDP sync toggles in **⚙️ Settings** (uninstalled/disabled companions stay unchecked and greyed out).

---

## Phase 3 — Final Verification & Handoff

Before finishing, verify and report all items concisely to the user:

1. **Plugin validation**: `agy plugin validate --strict <installed-dir>` passed.
2. **Config self-check**: Run `readBiliConfigSummary()` from `sidecars/panel/src/bili-config-service.mjs` against `antigravity.json` and confirm `warnings: []` (0 anti-pitfall warnings).
3. **Proxy health check**: If the isolated proxy is running (or after starting it), confirm `http://127.0.0.1:18789/__bili/health` returns `{"ok":true,...}`:
   - **macOS / Linux:** `curl -sf http://127.0.0.1:18789/__bili/health`
   - **Windows (PowerShell):** `Invoke-RestMethod http://127.0.0.1:18789/__bili/health`
4. **Clear next step for the user**:
   - Quit Antigravity and relaunch via the new independent **`Antigravity (CDP)`** launcher:
     - macOS: `~/Applications/Antigravity (CDP).app`
     - Windows: Desktop / Start Menu **`Antigravity (CDP).lnk`**
     - Linux: Application menu **`Antigravity (CDP)`** (or `~/.local/bin/antigravity-cdp`)
   - Open **`agy-billion-panel`** in the auxiliary sidebar (Overview / Embedded Console / Settings).
   - Remind them they can hot-edit thresholds, toggle external summary, add future 512K models in 1 click (saving automatically calls `POST /__bili/config/reload` on the running proxy, and manual file edits can use **🔄 热重载配置**), regenerate the platform launcher, update `billion-context` or `agy-billion-panel`, and toggle Claude Studio / Usage Monitor sync anytime under **⚙️ Settings**.
