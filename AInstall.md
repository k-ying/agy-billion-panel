# AInstall — AI-Assisted Interactive Installation Guide

> **For AI Agents (Google Antigravity / Claude Code / Codex / Cursor):**
> When a user asks you to install `agy-billion-panel` and `billion-context` (`bili`) following this document, **do not guess preferences silently and NEVER install before obtaining explicit risk acknowledgment**. Follow **Phase 0 (mandatory upstream bug consent dialog) → Phase 1 (silent pre-flight probe) → Phase 2 (interactive choice dialog) → Phase 3 (automated execution) → Phase 4 (verification)** strictly in order.
>
> **Cross-platform rule:** Adapt all shell commands to the user's actual OS (`macOS` / `Linux` → bash/zsh; `Windows` → PowerShell 5.1 / 7+). On Windows PowerShell, **never** run `which`, `chmod`, or `curl -sf` (in PowerShell 5.1 `curl` is an alias for `Invoke-WebRequest` and rejects `-sf`); use `Get-Command`, `Test-Path`, and `Invoke-RestMethod` instead.

---

## Phase 0 — Mandatory Upstream Bug Consent Dialog (安装前强制弹窗确认 — 必须最先执行)

> **HARD GATE — DO NOT SKIP OR MERGE WITH INSTALLATION STEPS:**
> Before running any installer, downloading packages, modifying files, or asking installation preference questions, you **MUST** pop up a dedicated interactive confirmation dialog using your host's native multiple-choice dialog tool (e.g., `ask_question` in Google Antigravity, `AskUserQuestion` in Claude Code; only fall back to explicit text confirmation if your client has no dialog tool).

In the dialog, clearly present the upstream `billion-context` risk and recovery method, and ask the user to explicitly confirm:

### Risk Disclosure & Consent Question (弹窗文案参考)
- **Question:**
  > 安装前风险告知：上游 `billion-context`（目前截至 `v0.1.219` 尚未彻底修复）存在已知 Bug——在 Gemini 思考模型长对话触发压缩时，若折叠边界撞上近期消息保护区并切开并行工具调用，可能导致 `thought_signature` 丢失并触发上游 `400 INVALID_ARGUMENT (Function call is missing a thought_signature)`，使代理下当前会话报错无法继续（上游跟踪：`ranxianglei/billion-context` #6887 / #7913 / #7977）。
  >
  > **遇错恢复方式：** Antigravity 原生会话记录**不会损坏**；遇到该报错时，只需退出并改用**原版 Antigravity**（不走代理启动器）直接打开，即可无损继续原会话。
  >
  > 请确认你已知晓该上游 Bug，接受遇到时切回原版 Antigravity 使用，并决定是否继续安装？
- **Options (single-select, 2 choices):**
  1. `我已知晓该上游 Bug，遇到时会改用原版 Antigravity 继续会话，同意安装` *(Agree & continue installation)*
  2. `不同意 / 暂不安装（等待上游 billion-context 修复后再试）` *(Decline — abort immediately)*

### Mandatory Branching Rule
- **If the user selects Option 2 (Decline) or does not explicitly agree:**
  - **IMMEDIATELY STOP.** Do **NOT** clone or install `agy-billion-panel`, do **NOT** install `billion-context`, do **NOT** write `antigravity.json`, do **NOT** create any launcher, and do **NOT** proceed to Phase 1–4.
  - Reply concisely confirming that installation was cancelled and no changes were made to the user's machine.
- **Only if the user explicitly selects Option 1 (Agree):**
  - Proceed to **Phase 1**.

---

## Phase 1 — Silent Pre-Flight Probe (After Consent, Before Asking Options)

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

## Phase 2 — Interactive User Dialog (弹窗询问安装选项)

**IMPORTANT:** Only run this phase after the user explicitly agreed in **Phase 0**. Use your host's native interactive multiple-choice dialog tool (e.g., `ask_question` in Google Antigravity, `AskUserQuestion` in Claude Code) to present the options below so the user can click to choose in one go. Only fall back to concise numbered text questions if your client has no native dialog tool.

Ask the following questions (adapt the script name shown in Q1 and Q5 to the user's detected OS; if `18789` is occupied, also ask for an alternative loopback port):

### Q1. 插件安装方式 / Plugin Installation Mode
- `(Recommended) 标准拷贝安装` — macOS/Linux: `./install.sh` · Windows: `.\install.ps1` (installs cleanly into `~/.gemini/config/plugins/agy-billion-panel`).
- `开发软链安装` — macOS/Linux: `./install.sh --link` · Windows: `.\install.ps1 -Link` (creates a symlink or Windows directory junction pointing to the local git clone so edits take effect immediately).

### Q2. 压缩摘要模式 / Compression Summary Mode
- `(Recommended) 方案 A：主模型自摘要（最省事，无需外部 API Key）` — Sets `compress.externalSummary.enabled = false`.
- `方案 B：外部摘要模型（复用本机已有 billion-context.json 的外部摘要服务商与凭据）` — Copies provider/target/credentials safely into the isolated `antigravity.json` (only recommend if Phase 1 detected an existing config/credential file).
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

> Once the user submits their choices (plus provider details if they picked Option C), execute **Phase 3** and **Phase 4** completely automatically without unnecessary back-and-forth.

---

## Phase 3 — Automated Execution & Mandatory Anti-Pitfall Guardrails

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

## Phase 4 — Final Verification & Handoff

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
   - Reiterate the quick recovery tip: if a Gemini session ever hits `400 missing a thought_signature` under the proxy (`billion-context ≤ v0.1.219`), the native conversation is intact—simply quit and reopen with the **original Antigravity** launcher to continue.
