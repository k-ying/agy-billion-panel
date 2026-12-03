# agy-billion-panel

[English README](./README.md) · [更新日志 (CHANGELOG)](./CHANGELOG.md)

面向 **Google Antigravity** 的 [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) 侧栏管理插件，提供实时压缩监控、`billion-context` 本体一键安装更新、Antigravity 专属防踩坑配置可视化热编辑，以及面向第三方监控插件的可选免改源码 CDP 真实上下文同步。

---

## 核心功能

1. **实时概览与内嵌控制台**
   - 展示会话数、累计压缩块数与节省 Token 数、平均缓存命中率、代理端口与存储引擎。
   - 自动识别并默认折叠 Antigravity 后台命令安全判定产生的 `pfa-*` 会话，一键展开/隐藏。
   - 内嵌 `http://127.0.0.1:18789/__bili/` Web 控制台，并支持一键在外部浏览器打开指定会话。

2. **插件内安装、更新与启停 `billion-context` 本体**
   - 在 **⚙️ 设置** 页内置 npm 管理器：检查 npm 最新版本、一键安装或升级 `billion-context`（默认安装至 `~/.local`，无需 `sudo`），实时显示安装日志。
   - 本地安装版本与运行中代理版本不一致时自动提示重启（并在检测到有进行中请求 `inFlight > 0` 时防止误断）。
   - 支持直接启动 / 重启 / 停止隔离代理实例。

3. **Antigravity 专属压缩配置热编辑与防踩坑自检**
   - 在 **⚙️ 设置 → Antigravity 压缩配置与防踩坑自检** 中直接修改 `~/.config/billion-context/antigravity.json`（`bili` 自动热重载，无需重启）：
     - **未声明模型自动检测**：切换 Antigravity 新模型（如 `gemini-4-neon-xhigh`）时，若未声明 `512000` 窗口会被 `bili` 降回默认 `200K`，面板会自动告警并提供 **一键 `+ 512K`** 按钮。
     - **外部思考模型防截断自检**：自动检测 `outputTokens < 16384`（`bili` 默认 `8192`）或 `maxSummaryBytes < 128 KiB`（默认 `64 KiB`），避免思考模型因 `finish_reason: "length"` 触发 `External summary response did not complete`，支持 **✨ 一键应用推荐参数**。
     - 可视化调整高压力线（推荐 `60%`）、紧急线（推荐 `85%`）、常规增长阈值、外部摘要开关、超时时间与输出预算。

4. **伴生插件真实上下文注入（免改源码 + 可开关 + 未安装置灰 + 防闪跳）**
   - 通过本地 CDP 运行时注入，**不修改任何第三方插件源码**，对方升级不受影响。
   - 在 **⚙️ 设置** 中分别为 **Claude Studio (`agy-claude-studio`)** 与 **Usage Monitor (`usage-monitor`)** 提供开关：
     - **未安装 / 在 Antigravity 中被禁用**：默认不注入，开关自动保持关闭并**置灰不可点击**。
     - **已安装且启用**：可随时开关；关闭后立即还原原函数（`__biliOrig`），无需重启 Antigravity。
   - 与 `bili` 官方 Web UI 保持一致，优先同步校准后的 `contextBest` 读数并在偶发轮询超时时保留缓存，避免模型思考/流式输出期间上下文短暂闪跳到 100%。
   - 零工具 MCP 守护进程（`mcp-keeper.mjs`）在侧栏未打开时仍可保持后台同步。

---

## 🤖 AI 一键安装与配置引导词模板（推荐）

如果你想让 AI 助手（Antigravity / Claude Code / Codex 等）帮你一次性装好并避开端口冲突、200K 窗口跌落、外部思考模型截断等所有常见坑，直接修改下面 `[方括号]` 里的偏好，整段复制发给 AI 即可：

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

---

## 推荐配置参数速查（可在侧栏「⚙️ 设置」直接修改并热生效）

| 配置项 | 推荐值 | 说明 |
| --- | --- | --- |
| `providers["https://daily-cloudcode-pa.googleapis.com"].models.<模型>.context` | `512000` | 对齐 Antigravity 宿主 512K 压缩线；漏配模型会跌回 200K 默认窗口 |
| `compress.maxContextLimit` | `"60%"`（约 307K） | 在撞上 Antigravity 原生截断前平滑压缩 |
| `compress.emergencyThresholdPercent` | `"85%"`（约 435K） | 紧急压线保护 |
| `compress.nudgeGrowthTokens` / `minPressureBenefitTokens` | `50000` / `30000` | 兼顾压缩频率与前缀缓存命中率 |
| 外部摘要模型 `outputTokens` | `32768` | 防止思考模型被默认 `8192` 截断（`finish_reason: "length"`） |
| `externalSummary.budget.targetTimeoutMs` / `totalTimeoutMs` | `120000` / `200000` | 单次 120s / 整批 200s 超时预算 |
| `externalSummary.budget.maxSummaryBytes` | `262144`（256 KiB） | 避免含 `reasoning_content` 的响应体超出默认 64 KiB 上限 |

---

## 手动安装方式

```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

# 标准拷贝安装到 ~/.gemini/config/plugins/agy-billion-panel
./install.sh

# 或者开发模式软链安装（改仓库源码即时生效）
./install.sh --link
```

或直接克隆到 Antigravity 插件目录：

```bash
git clone https://github.com/k-ying/agy-billion-panel.git \
  ~/.gemini/config/plugins/agy-billion-panel
```

### macOS 按需启动器（可选）

如果希望「打开 Antigravity 时自动拉起隔离 `bili`，退出 Antigravity 时自动关闭」（不留常驻后台进程），运行：

```bash
./scripts/create-macos-launcher.sh
```

脚本会生成 `~/Applications/Antigravity (CDP).app`，启动时自动拉起 `127.0.0.1:18789` 的隔离 `bili`、注入 `CLOUD_CODE_URL` 并开启 `--remote-debugging-port=0`，退出 Antigravity 后自动清理代理进程。

### 与 `dsh` 完全隔离的路径清单

| 项目 | Antigravity 专属实例 | `dsh` / 全局默认 `bili` |
| --- | --- | --- |
| 监听端口 | `127.0.0.1:18789` | `127.0.0.1:8787` |
| `bili` 配置 | `~/.config/billion-context/antigravity.json` | `~/.config/billion-context/billion-context.json` |
| 会话数据库 | `~/.local/share/billion-context-antigravity` | `~/.local/share/billion-context` |
| 日志与状态 | `~/.local/state/billion-context-antigravity/` | 默认状态目录 |
| 插件偏好设置 | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` | — |

### 伴生插件注入行为矩阵

在 **⚙️ 设置 → 插件压缩真实值注入 (CDP)** 中：

| 伴生插件 | 检测状态 | 开关状态 | 运行时行为 |
| --- | --- | --- | --- |
| `agy-claude-studio` | 已安装且启用 | 可点击（默认开启） | 包装 `__agCsUsageCore.analyzeActiveConversation`，关闭后立即还原原函数 |
| `agy-claude-studio` | 未安装或已禁用 | 保持关闭并置灰不可点击 | 永不注入 |
| `usage-monitor` | 已安装且启用 | 可点击（默认开启） | 拦截侧栏与顶栏 `/api/telemetry`，关闭后立即还原原函数 |
| `usage-monitor` | 未安装或已禁用 | 保持关闭并置灰不可点击 | 永不注入 |

---

## 开发与校验

```bash
npm run check      # 语法检查全部后端与前端脚本
npm test           # 运行 Node 原生单元测试
npm run validate   # 使用 agy plugin validate --strict 校验插件结构
```

## License

MIT
