# agy-billion-panel

[English README](./README.md)

面向 **Google Antigravity** 的 [billion-context (`bili`)](https://github.com/ranxianglei/billion-context) 侧栏管理插件，提供实时压缩监控、`billion-context` 本体一键安装更新、隔离代理启停控制，以及面向第三方监控插件的可选免改源码 CDP 真实上下文同步。

---

## 核心功能

1. **实时概览与内嵌控制台**
   - 展示会话数、累计压缩块数与节省 Token 数、平均缓存命中率、代理端口与存储引擎。
   - 自动识别并默认折叠 Antigravity 后台命令安全判定产生的 `pfa-*` 会话，一键展开/隐藏。
   - 内嵌 `http://127.0.0.1:18789/__bili/` Web 控制台，并支持一键在外部浏览器打开指定会话。

2. **通过插件安装与更新 `billion-context` 本体**
   - 在 **⚙️ 设置** 页内置 npm 管理器：检查 npm 最新版本、一键安装或升级 `billion-context`（默认安装至 `~/.local`，无需 `sudo`），实时显示安装日志。
   - 当本地安装版本高于当前运行中的代理版本时，自动提示重启代理（并在检测到有进行中请求时防止误断）。
   - 支持一键初始化 Antigravity 专属配置 `~/.config/billion-context/antigravity.json`，以及直接启动 / 重启 / 停止隔离代理实例。

3. **伴生插件真实上下文注入（免改源码 + 可开关 + 未安装置灰）**
   - 解决 `billion-context` 压缩后，Antigravity 语言服务器仍按未折叠历史估算上下文导致第三方插件虚高的问题。
   - 通过本地 CDP 运行时注入，**不修改任何第三方插件本体文件**，对方更新不受影响。
   - 在 **⚙️ 设置** 中分别为 **Claude Studio (`agy-claude-studio`)** 和 **Usage Monitor (`usage-monitor`)** 提供独立开关：
     - **未安装或在 Antigravity 中被禁用**：默认不注入，开关自动保持关闭并**置灰不可点击**。
     - **已安装且启用**：可随时勾选开启或关闭；关闭后立即还原原函数（`__biliOrig`），无需重启 Antigravity。
   - 内置零工具 MCP 守护进程（`mcp-keeper.mjs`），即使未打开侧栏也能在后台维持同步。

4. **原生主题适配与零运行时依赖**
   - 优先使用 Antigravity 宿主注入的 CSS 主题变量（`--background` / `--card` / `--foreground` / `--muted-foreground` / `--primary`），兼容亮暗双模式与 Claude Studio 主题。
   - 纯 Node.js ESM (`>=20`) + `sidecar_sdk`，无需 `npm install` 即可直接作为 Antigravity 插件运行。

---

## 与其他 `bili` 实例的隔离策略

为避免与 `dsh` 等其他工具使用的默认 `bili`（端口 `8787`）发生端口或 SQLite 锁冲突，本插件使用完全独立的 Antigravity 隔离目录：

| 项目 | 隔离路径 / 地址 |
| --- | --- |
| 代理监听地址 | `http://127.0.0.1:18789` |
| 专属配置文件 | `~/.config/billion-context/antigravity.json` |
| 会话数据库目录 | `~/.local/share/billion-context-antigravity` |
| 日志与 PID 目录 | `~/.local/state/billion-context-antigravity/` |
| 插件设置文件 | `~/.gemini/antigravity/plugin_data/agy-billion-panel/settings.json` |

---

## 安装方式

### 方式一：通过脚本安装（支持开发软链）

```bash
git clone https://github.com/k-ying/agy-billion-panel.git
cd agy-billion-panel

# 标准拷贝安装到 ~/.gemini/config/plugins/agy-billion-panel
./install.sh

# 或者开发模式软链安装（改代码即时生效）
./install.sh --link
```

### 方式二：直接克隆到 Antigravity 插件目录

```bash
git clone https://github.com/k-ying/agy-billion-panel.git \
  ~/.gemini/config/plugins/agy-billion-panel
```

安装完成后，在 Antigravity 右侧辅助栏打开 **Billion Context** 面板即可。

---

## macOS 按需启动器（推荐）

执行仓库自带脚本生成 `~/Applications/Antigravity (CDP).app`：

```bash
./scripts/create-macos-launcher.sh
```

通过该启动器打开 Antigravity 时会自动完成：
1. 若 `127.0.0.1:18789` 尚未运行，按需拉起隔离的 `bili` 代理；
2. 注入 `CLOUD_CODE_URL=http://127.0.0.1:18789/bili/https://daily-cloudcode-pa.googleapis.com` 并附带 `--remote-debugging-port=0` 启动 Antigravity；
3. Antigravity 完全退出后自动关闭对应的 `bili` 代理进程，不常驻后台。

---

## 开发与校验

```bash
npm run check      # 语法检查全部后端与前端脚本
npm test           # 运行 Node 原生单元测试（config / detector / sessions / bili-manager / cdp-sync）
npm run validate   # 使用 agy plugin validate --strict 校验插件结构
```

## License

MIT
