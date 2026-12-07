(() => {
const SETTINGS_EXPANDED_KEY = 'agy-bp-settings-expanded-v1';
const UPSTREAM_NOTICE_COLLAPSED_KEY = 'agy-bp-upstream-notice-collapsed-v1';

function loadUpstreamNoticeCollapsed() {
  try {
    return window.localStorage?.getItem(UPSTREAM_NOTICE_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function applyUpstreamNoticeCollapsed(collapsed, { persist = true } = {}) {
  const box = document.getElementById('upstream-bug-notice');
  const btn = document.getElementById('btn-toggle-upstream-notice');
  if (!box || !btn) return;
  const isCollapsed = Boolean(collapsed);
  box.classList.toggle('is-collapsed', isCollapsed);
  btn.textContent = isCollapsed ? '展开' : '收起';
  btn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
  if (persist) {
    try {
      window.localStorage?.setItem(UPSTREAM_NOTICE_COLLAPSED_KEY, isCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }
}

function loadExpandedSections() {
  try {
    const raw = window.localStorage?.getItem(SETTINGS_EXPANDED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) return new Set(parsed.map((x) => String(x)));
  } catch {
    // ignore storage errors in restricted webviews
  }
  return new Set();
}

function saveExpandedSections(expandedSet) {
  try {
    window.localStorage?.setItem(SETTINGS_EXPANDED_KEY, JSON.stringify([...expandedSet]));
  } catch {
    // ignore storage errors
  }
}

const state = {
  activeTab: 'overview',
  proxyUrl: 'http://127.0.0.1:18789/__bili/',
  embedUrl: '',
  currentEmbedSessionId: '',
  embedLoaded: false,
  lastData: null,
  jobTimer: null,
  jobBoxDismissed: false,
  pluginJobTimer: null,
  pluginJobBoxDismissed: false,
  toastTimer: null,
  cfgDirty: false,
  cfgHydrated: false,
  expandedSections: loadExpandedSections(),
};

function setSectionExpanded(sectionId, expanded, { persist = true } = {}) {
  const card = document.querySelector(`.settings-section[data-section-id="${sectionId}"]`);
  if (!card) return;
  const isOpen = Boolean(expanded);
  card.classList.toggle('is-collapsed', !isOpen);
  const head = card.querySelector('.settings-head');
  if (head) head.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  if (isOpen) state.expandedSections.add(sectionId);
  else state.expandedSections.delete(sectionId);
  if (persist) saveExpandedSections(state.expandedSections);
}

function applyExpandedSections() {
  document.querySelectorAll('.settings-section[data-section-id]').forEach((card) => {
    const id = card.getAttribute('data-section-id');
    const isOpen = Boolean(id && state.expandedSections.has(id));
    card.classList.toggle('is-collapsed', !isOpen);
    const head = card.querySelector('.settings-head');
    if (head) head.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
}

function setSummaryBadge(id, text, tone = '') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = tone ? `badge ${tone}` : 'badge';
}

function renderUpdateIndicators(pluginUpdate, biliInfo) {
  const tabSettings = document.getElementById('tab-settings');
  const tabDot = document.getElementById('tab-settings-dot');
  const pluginDot = document.getElementById('dot-plugin-update');
  const biliDot = document.getElementById('dot-bili-core');

  const pluginHasNotice = Boolean(pluginUpdate?.updateAvailable || pluginUpdate?.reloadRequired);
  const biliHasNotice = Boolean(biliInfo?.updateAvailable || biliInfo?.restartRequired);

  if (pluginDot) pluginDot.hidden = !pluginHasNotice;
  if (biliDot) biliDot.hidden = !biliHasNotice;

  const reasons = [];
  if (pluginUpdate?.updateAvailable && pluginUpdate?.latestVersion) {
    reasons.push(`插件可更新至 v${pluginUpdate.latestVersion}`);
  } else if (pluginUpdate?.reloadRequired) {
    reasons.push('插件已更新，待重载生效');
  }
  if (biliInfo?.updateAvailable && biliInfo?.latestVersion) {
    reasons.push(`billion-context 可更新至 v${biliInfo.latestVersion}`);
  } else if (biliInfo?.restartRequired) {
    reasons.push('billion-context 已更新，待重启代理生效');
  }

  if (tabDot) tabDot.hidden = reasons.length === 0;
  if (tabSettings) {
    tabSettings.title = reasons.length > 0 ? reasons.join(' · ') : '设置与管理';
  }
}

async function apiPost(url, payload = {}) {
  if (typeof window.sidecar?.fetch !== 'function') {
    throw new Error('Antigravity sidecar bridge unavailable');
  }
  const res = await window.sidecar.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

function fmtK(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/<\/?USER_REQUEST>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function buildConsoleUrl(sessionId = '') {
  const base = (state.proxyUrl || 'http://127.0.0.1:18789/__bili/').replace(/#.*$/, '');
  const sid = String(sessionId || '').trim();
  return sid ? `${base}#/session/${encodeURIComponent(sid)}` : base;
}

function loadEmbedUrl(targetUrl, { forceReload = false } = {}) {
  const frame = document.getElementById('bili-frame');
  state.embedUrl = targetUrl;
  document.getElementById('embed-url').textContent = targetUrl;
  const needsBlankReset = forceReload || (state.embedLoaded && frame.src === targetUrl);
  state.embedLoaded = true;
  if (needsBlankReset) {
    frame.src = 'about:blank';
    setTimeout(() => {
      if (state.embedUrl === targetUrl) {
        frame.src = targetUrl;
      }
    }, 0);
  } else {
    frame.src = targetUrl;
  }
}

function openSessionInConsole(sessionId) {
  const sid = String(sessionId || '').trim();
  state.currentEmbedSessionId = sid;
  switchTab('embed');
  loadEmbedUrl(buildConsoleUrl(sid));
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `view-${tabName}`);
  });

  if (tabName === 'embed' && !state.embedLoaded) {
    loadEmbedUrl(buildConsoleUrl(state.currentEmbedSessionId));
  }
}

function formatPluginSyncLabel(name, pluginInfo, enabled, hooked) {
  if (!pluginInfo?.installed) return `${name} 未安装`;
  if (!pluginInfo?.enabled) return `${name} 已禁用`;
  if (!enabled) return `${name} 已关闭`;
  return hooked ? `${name} ✓` : `${name} 等待连接`;
}

function renderCompanionToggle(prefix, pluginInfo, settingEnabled, defaultDesc) {
  const row = document.getElementById(`row-inject-${prefix}`);
  const badge = document.getElementById(`badge-${prefix}`);
  const desc = document.getElementById(`desc-${prefix}`);
  const input = document.getElementById(`toggle-${prefix}`);

  const installed = Boolean(pluginInfo?.installed);
  const active = Boolean(pluginInfo?.active);

  if (!installed) {
    row.classList.add('is-disabled');
    input.checked = false;
    input.disabled = true;
    badge.className = 'badge';
    badge.textContent = '未安装';
    desc.textContent = `未检测到 ${pluginInfo?.id || prefix}，默认不注入`;
    return;
  }

  if (!active) {
    row.classList.add('is-disabled');
    input.checked = false;
    input.disabled = true;
    badge.className = 'badge warn';
    badge.textContent = '已禁用';
    desc.textContent = `${pluginInfo.id} 已安装但在 Antigravity 中被禁用，默认不注入`;
    return;
  }

  row.classList.remove('is-disabled');
  input.disabled = false;
  input.checked = Boolean(settingEnabled);
  badge.className = 'badge ok';
  badge.textContent = pluginInfo.version ? `已安装 v${pluginInfo.version}` : '已安装';
  desc.textContent = defaultDesc;
}

function renderJobBox(job) {
  const box = document.getElementById('bili-job-box');
  const statusEl = document.getElementById('bili-job-status');
  const logsEl = document.getElementById('bili-job-logs');

  if (!job || job.state === 'idle' || (state.jobBoxDismissed && job.state !== 'running')) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  const labelMap = {
    running: '⏳ 正在通过 npm 安装 / 更新 billion-context…',
    succeeded: '✅ 安装 / 更新完成',
    failed: `❌ 执行失败：${job.error || '未知错误'}`,
  };
  statusEl.textContent = labelMap[job.state] || job.state;
  logsEl.textContent = Array.isArray(job.logs) ? job.logs.join('\n') : '';
  logsEl.scrollTop = logsEl.scrollHeight;
}

function renderBiliManager(info) {
  if (!info) return;

  const installedEl = document.getElementById('bili-installed-ver');
  const latestEl = document.getElementById('bili-latest-ver');
  const runningEl = document.getElementById('bili-running-state');
  const prefixEl = document.getElementById('bili-prefix-val');
  const configPathEl = document.getElementById('bili-config-path');
  const restartBanner = document.getElementById('bili-restart-banner');

  const btnInstall = document.getElementById('btn-bili-install');
  const btnCheck = document.getElementById('btn-bili-check');
  const btnStart = document.getElementById('btn-proxy-start');
  const btnRestart = document.getElementById('btn-proxy-restart');
  const btnStop = document.getElementById('btn-proxy-stop');
  const btnInitConfig = document.getElementById('btn-init-config');

  installedEl.textContent = info.installed
    ? `v${info.installedVersion || 'unknown'}`
    : '未安装';

  if (info.latestVersion) {
    latestEl.textContent = info.updateAvailable
      ? `v${info.latestVersion} (有更新)`
      : `v${info.latestVersion} (最新)`;
  } else if (info.latestError) {
    latestEl.textContent = `检查失败 (${info.latestError})`;
  } else {
    latestEl.textContent = '未检查';
  }
  latestEl.title = info.latestCheckedAt ? `上次检查：${new Date(info.latestCheckedAt).toLocaleString()}` : '';

  runningEl.textContent = info.running
    ? `在线 · v${info.runningVersion || '?'} (PID ${info.runningPid || '?'})`
    : '未运行';

  prefixEl.textContent = info.prefixDir || '~/.local';
  configPathEl.textContent = info.configPath || '~/.config/billion-context/antigravity.json';
  restartBanner.hidden = !info.restartRequired;

  const isRunningJob = info.job?.state === 'running';
  btnInstall.disabled = isRunningJob;
  btnCheck.disabled = isRunningJob;

  if (isRunningJob) {
    btnInstall.textContent = '⏳ 正在安装/更新…';
  } else if (!info.installed) {
    btnInstall.textContent = '⬇️ 安装 billion-context';
  } else if (info.updateAvailable && info.latestVersion) {
    btnInstall.textContent = `⬆️ 更新到 v${info.latestVersion}`;
  } else {
    btnInstall.textContent = '⬆️ 更新 / 重装最新';
  }

  btnStart.disabled = !info.installed || info.running || isRunningJob;
  btnRestart.disabled = !info.installed || !info.running || isRunningJob;
  btnStop.disabled = !info.running || isRunningJob;
  btnInitConfig.textContent = info.hasAntigravityConfig ? '✨ 默认配置已就绪' : '✨ 初始化默认配置';
  btnInitConfig.disabled = Boolean(info.hasAntigravityConfig);

  if (isRunningJob) {
    setSummaryBadge('summary-bili-core', '处理中…', 'warn');
  } else if (!info.installed) {
    setSummaryBadge('summary-bili-core', '未安装', 'warn');
  } else if (info.restartRequired) {
    setSummaryBadge('summary-bili-core', '待重启', 'warn');
  } else if (info.updateAvailable && info.latestVersion) {
    setSummaryBadge('summary-bili-core', `可升 v${info.latestVersion}`, 'warn');
  } else if (info.running) {
    setSummaryBadge('summary-bili-core', `在线 v${info.runningVersion || info.installedVersion || '?'}`, 'ok');
  } else {
    setSummaryBadge('summary-bili-core', '未运行', 'err');
  }

  renderJobBox(info.job);
}

function renderLauncherCard(info) {
  if (!info) return;
  const platEl = document.getElementById('launcher-platform');
  const statusEl = document.getElementById('launcher-status');
  const pathEl = document.getElementById('launcher-path');
  const btnCreate = document.getElementById('btn-create-launcher');
  const btnReveal = document.getElementById('btn-reveal-launcher');

  if (!platEl || !statusEl || !pathEl || !btnCreate || !btnReveal) return;

  platEl.textContent = info.platformLabel || info.platform || '—';
  statusEl.textContent = info.exists ? `已生成 (${info.launcherName || 'Antigravity (CDP)'})` : '未生成';
  pathEl.textContent = info.primaryPath || '—';

  if (!btnCreate.dataset.busy) {
    btnCreate.disabled = !info.supported;
    if (!info.supported) {
      btnCreate.textContent = '当前平台暂不支持自动生成';
    } else if (info.exists) {
      btnCreate.textContent = `🔄 重新生成 ${info.platformLabel || ''} 启动器`;
    } else {
      btnCreate.textContent = `🚀 一键生成 ${info.platformLabel || '当前平台'} 启动器`;
    }
  }
  btnReveal.disabled = !info.exists;

  if (!info.supported) {
    setSummaryBadge('summary-launcher', '暂不支持');
  } else if (info.exists) {
    setSummaryBadge('summary-launcher', '已生成', 'ok');
  } else {
    setSummaryBadge('summary-launcher', '未生成', 'warn');
  }
}

function renderPluginJobBox(job) {
  const box = document.getElementById('plugin-job-box');
  const statusEl = document.getElementById('plugin-job-status');
  const logsEl = document.getElementById('plugin-job-logs');

  if (!job || job.state === 'idle' || (state.pluginJobBoxDismissed && job.state !== 'running')) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  const labelMap = {
    running: '⏳ 正在更新 agy-billion-panel 插件…',
    succeeded: '✅ 插件更新完成',
    failed: `❌ 更新失败：${job.error || '未知错误'}`,
  };
  statusEl.textContent = labelMap[job.state] || job.state;
  logsEl.textContent = Array.isArray(job.logs) ? job.logs.join('\n') : '';
  logsEl.scrollTop = logsEl.scrollHeight;
}

function renderPluginUpdater(info) {
  if (!info) return;

  const currentEl = document.getElementById('plugin-current-ver');
  const latestEl = document.getElementById('plugin-latest-ver');
  const modeEl = document.getElementById('plugin-install-mode');
  const strategyEl = document.getElementById('plugin-update-strategy');
  const blockBanner = document.getElementById('plugin-block-banner');
  const reloadBanner = document.getElementById('plugin-reload-banner');

  const btnCheck = document.getElementById('btn-plugin-check');
  const btnUpdate = document.getElementById('btn-plugin-update');
  const btnReload = document.getElementById('btn-plugin-reload');

  if (info.reloadRequired) {
    currentEl.textContent = `运行 v${info.runningVersion || '?'} · 磁盘 v${info.diskVersion || '?'}`;
  } else {
    currentEl.textContent = `v${info.diskVersion || info.runningVersion || '?'}`;
  }

  if (info.latestVersion) {
    latestEl.textContent = info.updateAvailable
      ? `v${info.latestVersion} (有更新)`
      : `v${info.latestVersion} (最新)`;
  } else if (info.latestError) {
    latestEl.textContent = `检查失败 (${info.latestError})`;
  } else {
    latestEl.textContent = '未检查';
  }
  latestEl.title = info.latestCheckedAt ? `上次检查：${new Date(info.latestCheckedAt).toLocaleString()}` : '';

  const branchSuffix = info.git?.branch ? ` · ${info.git.branch}` : '';
  const dirtySuffix = info.git?.dirty ? ` · ${info.git.dirtyCount} 处未提交` : '';
  modeEl.textContent = `${info.installModeLabel || info.installMode || '—'}${branchSuffix}${dirtySuffix}`;

  strategyEl.textContent =
    info.updateStrategy === 'git-ff' ? 'git pull --ff-only + 语法校验' : '源码包预检 + 安全替换';

  if (!info.canAutoUpdate && info.blockReason) {
    blockBanner.hidden = false;
    blockBanner.textContent = info.blockReason;
  } else {
    blockBanner.hidden = true;
    blockBanner.textContent = '';
  }

  reloadBanner.hidden = !info.reloadRequired;

  const jobRunning = info.job?.state === 'running';
  btnCheck.disabled = jobRunning;
  btnUpdate.disabled = jobRunning || !info.canAutoUpdate;
  if (jobRunning) {
    btnUpdate.textContent = '⏳ 更新中…';
  } else if (!info.canAutoUpdate) {
    btnUpdate.textContent = '🔒 自动更新已锁定';
  } else if (info.updateAvailable && info.latestVersion) {
    btnUpdate.textContent = `⬆️ 更新到 v${info.latestVersion}`;
  } else {
    btnUpdate.textContent = '⬇️ 一键更新插件';
  }

  btnReload.classList.toggle('primary', Boolean(info.reloadRequired));
  btnReload.disabled = jobRunning;
  btnReload.title = info.canReloadViaCli
    ? '通过 agy CLI 重载插件进程'
    : '未检测到 agy CLI，点击查看手动重载提示';

  if (jobRunning) {
    setSummaryBadge('summary-plugin-update', '更新中…', 'warn');
  } else if (info.reloadRequired) {
    setSummaryBadge('summary-plugin-update', '待重载', 'warn');
  } else if (info.updateAvailable && info.latestVersion) {
    setSummaryBadge('summary-plugin-update', `可升 v${info.latestVersion}`, 'warn');
  } else {
    setSummaryBadge('summary-plugin-update', `v${info.diskVersion || info.runningVersion || '?'}`, 'ok');
  }

  renderPluginJobBox(info.job);
}

function renderBiliConfig(cfg, { forceSync = false } = {}) {
  if (!cfg) return;

  const warnBox = document.getElementById('bili-cfg-warnings');
  const warnings = Array.isArray(cfg.warnings) ? cfg.warnings : [];
  if (warnings.length > 0) {
    warnBox.hidden = false;
    warnBox.innerHTML = warnings
      .map((w) => `<div class="notice warn">${esc(w.message)}</div>`)
      .join('');
  } else {
    warnBox.hidden = true;
    warnBox.innerHTML = '';
  }

  const form = document.getElementById('bili-cfg-form');
  const editingInside = form && form.contains(document.activeElement);
  if (forceSync || (!state.cfgDirty && !editingInside) || !state.cfgHydrated) {
    const c = cfg.compress || {};
    const ext = cfg.externalSummary || {};
    document.getElementById('cfg-max-limit').value = String(c.maxContextLimit ?? '60%');
    document.getElementById('cfg-emergency-limit').value = String(c.emergencyThresholdPercent ?? '85%');
    document.getElementById('cfg-nudge-growth').value = String(c.nudgeGrowthTokens ?? 50000);
    document.getElementById('cfg-min-benefit').value = String(c.minPressureBenefitTokens ?? 30000);
    document.getElementById('cfg-ext-enabled').checked = Boolean(ext.enabled);
    document.getElementById('cfg-target-timeout').value = String(ext.targetTimeoutMs ?? 120000);
    document.getElementById('cfg-total-timeout').value = String(ext.totalTimeoutMs ?? 200000);
    document.getElementById('cfg-ext-output').value = String(ext.outputTokens ?? 32768);
    document.getElementById('cfg-max-bytes').value = String(ext.maxSummaryBytes ?? 262144);
    document.getElementById('cfg-ext-fields').classList.toggle('is-dimmed', !ext.enabled);
    state.cfgHydrated = true;
    if (forceSync) state.cfgDirty = false;
  }

  const uncfgWrap = document.getElementById('bili-unconfigured-wrap');
  const uncfgList = document.getElementById('bili-unconfigured-list');
  const uncfgModels = Array.isArray(cfg.unconfiguredModels) ? cfg.unconfiguredModels : [];
  if (uncfgModels.length > 0) {
    uncfgWrap.hidden = false;
    uncfgList.innerHTML = uncfgModels
      .map((m) => `<button type="button" class="chip-add" data-add-model="${esc(m)}">+ ${esc(m)} (512K)</button>`)
      .join('');
    uncfgList.querySelectorAll('[data-add-model]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const model = btn.getAttribute('data-add-model');
        await saveBiliConfigPatch({ addModel: { model, context: 512000 } }, `已将 ${model} 加入 512K 声明`);
      });
    });
  } else {
    uncfgWrap.hidden = true;
    uncfgList.innerHTML = '';
  }

  const chipList = document.getElementById('bili-model-chips');
  const models = Array.isArray(cfg.antigravityModels) ? cfg.antigravityModels : [];
  if (models.length === 0) {
    chipList.innerHTML = '<span class="muted-text">尚未声明任何模型</span>';
  } else {
    chipList.innerHTML = models
      .map(
        (m) =>
          `<span class="chip">${esc(m.model)} · ${fmtK(m.context)}<button type="button" data-rm-model="${esc(m.model)}" title="移除该模型声明">×</button></span>`
      )
      .join('');
    chipList.querySelectorAll('[data-rm-model]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const model = btn.getAttribute('data-rm-model');
        await saveBiliConfigPatch({ removeModel: model }, `已移除 ${model}`);
      });
    });
  }

  if (!cfg.exists) {
    setSummaryBadge('summary-bili-config', '未初始化', 'warn');
  } else if (warnings.length > 0) {
    setSummaryBadge('summary-bili-config', `${warnings.length} 项告警`, 'warn');
  } else {
    const c = cfg.compress || {};
    setSummaryBadge(
      'summary-bili-config',
      `${c.maxContextLimit || '60%'} / ${c.emergencyThresholdPercent || '85%'}`,
      'ok'
    );
  }
}

function formatReloadToast(baseToast, reload) {
  if (!baseToast) return '';
  if (!reload || typeof reload !== 'object') return baseToast;
  if (reload.reloaded) return `${baseToast}，已通知 billion-context 热重载`;
  if (reload.online === false) return `${baseToast}（代理未运行，启动后自动生效）`;
  return `${baseToast}（热重载未成功：${reload.error || '未知错误'}，请重启代理生效）`;
}

async function saveBiliConfigPatch(patch, okToast) {
  try {
    const res = await apiPost('/api/bili/config/update', patch);
    if (!res.ok) {
      showToast(res.error || '更新配置失败');
      return;
    }
    state.cfgDirty = false;
    if (res.biliConfig) renderBiliConfig(res.biliConfig, { forceSync: true });
    const toast = formatReloadToast(okToast, res.reload);
    if (toast) showToast(toast);
    await refresh();
  } catch (err) {
    showToast(`保存失败: ${err?.message || 'unknown'}`);
  }
}

function renderOverview(data) {
  const pill = document.getElementById('status-pill');
  const list = document.getElementById('session-list');
  const toggleBtn = document.getElementById('btn-toggle-internal');

  const settings = data.settings || {};
  const plugins = data.plugins || {};
  const effective = data.effectiveInjection || {};
  const sync = data.sync || {};
  const biliInfo = data.biliInfo || null;
  const showInternal = Boolean(settings.showInternalSessions);

  if (data.proxyUrl) {
    state.proxyUrl = data.proxyUrl;
    const syncedUrl = buildConsoleUrl(state.currentEmbedSessionId);
    if (state.embedUrl) {
      state.embedUrl = syncedUrl;
    }
    document.getElementById('embed-url').textContent = state.embedUrl || data.proxyUrl;
  }

  // Render Settings companion toggles, bili manager, launcher & config editor regardless of proxy online state
  renderCompanionToggle('cs', plugins.claudeStudio, settings.injectClaudeStudio, '同步右下角圆环与顶栏上下文占用');
  renderCompanionToggle('um', plugins.usageMonitor, settings.injectUsageMonitor, '同步侧栏主代理上下文窗口与顶栏胶囊');
  const autoUpdateToggle = document.getElementById('toggle-auto-update');
  if (autoUpdateToggle) {
    autoUpdateToggle.checked = settings.autoCheckUpdates !== false;
  }
  renderBiliManager(biliInfo);
  renderLauncherCard(data.launcherInfo);
  renderPluginUpdater(data.pluginUpdate);
  renderBiliConfig(data.biliConfig);
  renderUpdateIndicators(data.pluginUpdate, biliInfo);

  // Sync status summary
  const launcherHint = data.launcherHint || '请通过 Antigravity (CDP) 启动器启动，或前往「⚙️ 设置」一键生成';
  const pluginSyncLabels = `${formatPluginSyncLabel('Claude Studio', plugins.claudeStudio, effective.claudeStudio, sync.claudeStudioHooked)} · ${formatPluginSyncLabel('Usage Monitor', plugins.usageMonitor, effective.usageMonitor, sync.usageMonitorHooked)}`;
  document.getElementById('sync-sub').textContent = !sync.cdpPort
    ? `未检测到 CDP调试端口（${launcherHint}）`
    : `CDP调试端口 :${sync.cdpPort} · ${pluginSyncLabels}`;
  document.getElementById('settings-cdp-status').textContent = !sync.cdpPort
    ? `未检测到 CDP端口（${launcherHint}）`
    : `CDP端口 :${sync.cdpPort} · ${pluginSyncLabels}`;

  const companionStates = [
    { info: plugins.claudeStudio, enabled: Boolean(effective.claudeStudio), hooked: Boolean(sync.claudeStudioHooked) },
    { info: plugins.usageMonitor, enabled: Boolean(effective.usageMonitor), hooked: Boolean(sync.usageMonitorHooked) },
  ];
  const activeCompanions = companionStates.filter((c) => c.info?.installed && c.info?.active);
  const enabledCompanions = activeCompanions.filter((c) => c.enabled);
  const hookedCompanions = enabledCompanions.filter((c) => c.hooked);
  if (activeCompanions.length === 0) {
    setSummaryBadge('summary-injection', '无可用插件');
  } else if (enabledCompanions.length === 0) {
    setSummaryBadge('summary-injection', '已关闭');
  } else if (!sync.cdpPort) {
    setSummaryBadge('summary-injection', '等待 CDP', 'warn');
  } else {
    setSummaryBadge(
      'summary-injection',
      `${hookedCompanions.length}/${enabledCompanions.length} 已同步`,
      hookedCompanions.length === enabledCompanions.length ? 'ok' : 'warn'
    );
  }

  if (!data.online) {
    if (biliInfo && !biliInfo.installed) {
      pill.className = 'pill warn';
      pill.innerHTML = '<span class="dot"></span><span>Billion Context · 未安装</span>';
      list.innerHTML = '<div class="empty">尚未检测到 <code>billion-context</code>，请切换到「⚙️ 设置」一键安装。</div>';
    } else {
      const offlineLabel = biliInfo?.installedVersion
        ? `Billion Context v${esc(biliInfo.installedVersion)} · 离线`
        : 'Billion Context · 离线';
      pill.className = 'pill err';
      pill.innerHTML = `<span class="dot"></span><span>${offlineLabel}</span>`;
      list.innerHTML = `<div class="empty">无法连接 <code>${esc(data.proxyUrl)}</code>（${esc(data.error || '离线')}）。可在「⚙️ 设置」中启动代理。</div>`;
    }
    document.getElementById('kpi-port').textContent = `${settings.biliPort || 18789} (未连接)`;
    toggleBtn.hidden = true;
    return;
  }

  const st = data.status || {};
  pill.className = 'pill ok';
  pill.innerHTML = `<span class="dot"></span><span>Billion Context v${esc(st.version || '?')} · 在线</span>`;

  const sessions = Array.isArray(data.sessions) ? data.sessions : [];
  const stats = data.stats || {};
  const realCount = typeof stats.realCount === 'number' ? stats.realCount : sessions.filter((s) => !s.isInternal).length;
  const internalCount = typeof stats.internalCount === 'number' ? stats.internalCount : sessions.filter((s) => s.isInternal).length;
  const totalBlocks = typeof stats.totalBlocks === 'number' ? stats.totalBlocks : 0;
  const totalSaved = typeof stats.totalSaved === 'number' ? stats.totalSaved : 0;
  const avgCache = typeof stats.avgCachePct === 'number' ? `${stats.avgCachePct}%` : '—';

  document.getElementById('kpi-sessions').textContent =
    internalCount > 0 ? `${realCount} 对话 · ${internalCount} 后台` : String(realCount);
  document.getElementById('kpi-saved').textContent = `${totalBlocks} 块 · ${fmtK(totalSaved)}`;
  document.getElementById('kpi-cache').textContent = avgCache;
  document.getElementById('kpi-port').textContent = `${settings.biliPort || 18789} · ${st.storageMode || 'sqlite'}`;
  document.getElementById('last-updated').textContent = new Date().toLocaleTimeString();

  if (internalCount > 0) {
    toggleBtn.hidden = false;
    toggleBtn.classList.toggle('on', showInternal);
    toggleBtn.textContent = showInternal ? `隐藏后台判定 (${internalCount})` : `显示后台判定 (${internalCount})`;
  } else {
    toggleBtn.hidden = true;
  }

  const visibleSessions = showInternal ? sessions : sessions.filter((s) => !s.isInternal);
  if (visibleSessions.length === 0) {
    list.innerHTML = internalCount > 0
      ? '<div class="empty">暂无正式对话记录（后台判定已隐藏，可点击右上角查看）。</div>'
      : '<div class="empty">暂无会话记录，发送一条消息后会自动出现。</div>';
    return;
  }

  list.innerHTML = visibleSessions
    .map((s) => {
      const win = s.contextWindow || 1048576;
      const pct = Math.min(100, Math.round(((s.contextTokens || 0) / win) * 1000) / 10);
      const cacheText = typeof s.cacheHitPct === 'number' ? `缓存 ${s.cacheHitPct}%` : '缓存 —';
      const prefix = s.isInternal ? '后台判定 · ' : '';
      return `
        <div class="session${s.isInternal ? ' internal' : ''}">
          <div class="session-top">
            <div class="session-title">${esc(prefix + (cleanTitle(s.title) || s.id))}</div>
            <button type="button" data-open-session="${esc(s.id)}" title="在侧栏控制台查看该会话">打开</button>
          </div>
          <div class="session-meta">
            <span>${esc(s.model || 'unknown')}</span>
            <span>上下文 ${fmtK(s.contextTokens)} / ${fmtK(win)} (${pct}%)</span>
            <span>${cacheText}</span>
            <span>轮次 ${s.requests}</span>
            <span>压缩块 ${s.blocks}</span>
          </div>
          <div class="bar"><span style="width:${pct}%"></span></div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-open-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.getAttribute('data-open-session') || '';
      openSessionInConsole(sid);
    });
  });
}

function startJobPolling() {
  if (state.jobTimer) return;
  state.jobTimer = setInterval(async () => {
    try {
      const res = await apiPost('/api/bili/job');
      const job = res?.job;
      renderJobBox(job);
      if (!job || job.state !== 'running') {
        clearInterval(state.jobTimer);
        state.jobTimer = null;
        if (job?.state === 'succeeded') {
          showToast('billion-context 安装/更新完成');
        } else if (job?.state === 'failed') {
          showToast(`安装/更新失败: ${job.error || 'unknown'}`);
        }
        await refresh();
      }
    } catch {
      clearInterval(state.jobTimer);
      state.jobTimer = null;
    }
  }, 800);
}

function startPluginJobPolling() {
  if (state.pluginJobTimer) return;
  state.pluginJobTimer = setInterval(async () => {
    try {
      const res = await apiPost('/api/plugin/job');
      const job = res?.job;
      renderPluginJobBox(job);
      if (!job || job.state !== 'running') {
        clearInterval(state.pluginJobTimer);
        state.pluginJobTimer = null;
        if (job?.state === 'succeeded') {
          showToast(
            job.newVersion && job.newVersion !== job.previousVersion
              ? `插件已更新至 v${job.newVersion}，请点击「重载插件」生效`
              : '插件已同步至最新代码'
          );
        } else if (job?.state === 'failed') {
          showToast(`插件更新失败: ${job.error || 'unknown'}`);
        }
        await refresh();
      }
    } catch {
      clearInterval(state.pluginJobTimer);
      state.pluginJobTimer = null;
    }
  }, 800);
}

async function refresh() {
  const pill = document.getElementById('status-pill');
  const list = document.getElementById('session-list');
  try {
    const data = await apiPost('/api/overview');
    state.lastData = data;
    renderOverview(data);
    if (data?.biliInfo?.job?.state === 'running') {
      startJobPolling();
    }
    if (data?.pluginUpdate?.job?.state === 'running') {
      startPluginJobPolling();
    }
  } catch (err) {
    pill.className = 'pill err';
    pill.innerHTML = '<span class="dot"></span><span>Billion Context · 读取失败</span>';
    list.innerHTML = `<div class="empty">${esc(err?.message || '未知错误')}</div>`;
  }
}

async function updateSetting(patch, toastText) {
  try {
    const res = await apiPost('/api/settings/update', patch);
    if (!res.ok) {
      showToast(res.error || '保存设置失败');
      return;
    }
    if (toastText) showToast(toastText);
    await refresh();
  } catch (err) {
    showToast(`保存失败: ${err?.message || 'unknown'}`);
  }
}

function bindEvents() {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('btn-refresh').addEventListener('click', () => void refresh());
  document.getElementById('btn-jump-settings').addEventListener('click', () => {
    switchTab('settings');
    setSectionExpanded('injection', true);
  });

  document.querySelectorAll('.settings-section[data-section-id] > .settings-head').forEach((head) => {
    head.addEventListener('click', () => {
      const card = head.closest('.settings-section');
      const sectionId = card?.getAttribute('data-section-id');
      if (!sectionId) return;
      const isCollapsed = card.classList.contains('is-collapsed');
      setSectionExpanded(sectionId, isCollapsed);
    });
  });

  const openWebExternal = async (sessionId = '') => {
    const payload = sessionId ? { sessionId } : {};
    const res = await apiPost('/api/open-web', payload);
    if (!res.ok) showToast(`打开浏览器失败: ${res.error || 'unknown'}`);
  };
  document.getElementById('btn-open-web').addEventListener('click', () => void openWebExternal());
  document.getElementById('btn-embed-external').addEventListener('click', () =>
    void openWebExternal(state.currentEmbedSessionId)
  );
  document.getElementById('btn-embed-reload').addEventListener('click', () => {
    loadEmbedUrl(state.embedUrl || buildConsoleUrl(state.currentEmbedSessionId), { forceReload: true });
  });

  const syncHandler = async () => {
    const res = await apiPost('/api/sync-now', {});
    showToast(res.ok ? '已触发同步' : '同步失败');
    await refresh();
  };
  document.getElementById('btn-sync-now').addEventListener('click', syncHandler);
  document.getElementById('btn-settings-sync').addEventListener('click', syncHandler);

  document.getElementById('btn-toggle-internal').addEventListener('click', () => {
    const cur = Boolean(state.lastData?.settings?.showInternalSessions);
    void updateSetting({ showInternalSessions: !cur });
  });

  document.getElementById('toggle-cs').addEventListener('change', (ev) => {
    const checked = Boolean(ev.target.checked);
    void updateSetting(
      { injectClaudeStudio: checked },
      checked ? '已开启 Claude Studio 真实上下文注入' : '已关闭 Claude Studio 注入并还原'
    );
  });

  document.getElementById('toggle-um').addEventListener('change', (ev) => {
    const checked = Boolean(ev.target.checked);
    void updateSetting(
      { injectUsageMonitor: checked },
      checked ? '已开启 Usage Monitor 真实上下文注入' : '已关闭 Usage Monitor 注入并还原'
    );
  });

  document.getElementById('toggle-auto-update').addEventListener('change', (ev) => {
    const checked = Boolean(ev.target.checked);
    void updateSetting(
      { autoCheckUpdates: checked },
      checked ? '已开启每日静默检查更新' : '已关闭自动检查更新（仍可随时手动检查）'
    );
  });

  document.getElementById('btn-bili-check').addEventListener('click', async () => {
    const btn = document.getElementById('btn-bili-check');
    btn.disabled = true;
    btn.textContent = '⏳ 检查中…';
    try {
      const res = await apiPost('/api/bili/info', { checkUpdates: true });
      if (res.ok && res.info) {
        if (state.lastData) state.lastData.biliInfo = res.info;
        renderBiliManager(res.info);
        renderUpdateIndicators(state.lastData?.pluginUpdate, res.info);
        if (res.info.latestError) {
          showToast(`检查更新失败: ${res.info.latestError}`);
        } else if (res.info.updateAvailable) {
          showToast(`发现新版本 v${res.info.latestVersion}`);
        } else if (res.info.latestVersion) {
          showToast(`当前已是最新版本 v${res.info.latestVersion}`);
        }
      }
    } catch (err) {
      showToast(`检查更新失败: ${err?.message || 'unknown'}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '🔍 检查更新';
    }
  });

  document.getElementById('btn-bili-install').addEventListener('click', async () => {
    const info = state.lastData?.biliInfo;
    const action = info?.installed ? 'update' : 'install';
    state.jobBoxDismissed = false;
    try {
      const res = await apiPost('/api/bili/install', { action, version: 'latest' });
      if (!res.ok) {
        showToast(res.error || '启动安装任务失败');
        return;
      }
      renderJobBox(res.job);
      startJobPolling();
      showToast(action === 'update' ? '开始更新 billion-context…' : '开始安装 billion-context…');
    } catch (err) {
      showToast(`启动失败: ${err?.message || 'unknown'}`);
    }
  });

  document.getElementById('btn-hide-job').addEventListener('click', () => {
    state.jobBoxDismissed = true;
    document.getElementById('bili-job-box').hidden = true;
  });

  document.getElementById('btn-create-launcher').addEventListener('click', async () => {
    const btn = document.getElementById('btn-create-launcher');
    btn.dataset.busy = '1';
    btn.disabled = true;
    btn.textContent = '⏳ 正在生成启动器…';
    try {
      const res = await apiPost('/api/launcher/create', {});
      if (res.info) {
        if (state.lastData) state.lastData.launcherInfo = res.info;
        renderLauncherCard(res.info);
      }
      showToast(res.ok ? res.message || '启动器已生成' : `生成失败: ${res.error || 'unknown'}`);
      await refresh();
    } catch (err) {
      showToast(`生成失败: ${err?.message || 'unknown'}`);
    } finally {
      delete btn.dataset.busy;
      if (state.lastData?.launcherInfo) renderLauncherCard(state.lastData.launcherInfo);
      else btn.disabled = false;
    }
  });

  document.getElementById('btn-reveal-launcher').addEventListener('click', async () => {
    const res = await apiPost('/api/open-file', { kind: 'launcher' });
    if (!res.ok) showToast(res.error || '未找到启动器位置');
  });

  document.getElementById('btn-plugin-check').addEventListener('click', async () => {
    const btn = document.getElementById('btn-plugin-check');
    btn.disabled = true;
    btn.textContent = '⏳ 检查中…';
    try {
      const res = await apiPost('/api/plugin/info', { checkUpdates: true });
      if (res.ok && res.info) {
        if (state.lastData) state.lastData.pluginUpdate = res.info;
        renderPluginUpdater(res.info);
        renderUpdateIndicators(res.info, state.lastData?.biliInfo);
        if (res.info.latestError) {
          showToast(`检查插件更新失败: ${res.info.latestError}`);
        } else if (res.info.updateAvailable) {
          showToast(`发现插件新版本 v${res.info.latestVersion}`);
        } else if (res.info.latestVersion) {
          showToast(`插件已是最新版本 v${res.info.latestVersion}`);
        }
      }
    } catch (err) {
      showToast(`检查失败: ${err?.message || 'unknown'}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '🔍 检查插件更新';
    }
  });

  document.getElementById('btn-plugin-update').addEventListener('click', async () => {
    state.pluginJobBoxDismissed = false;
    try {
      const res = await apiPost('/api/plugin/update', {});
      if (!res.ok) {
        showToast(res.error || '启动插件更新失败');
        return;
      }
      renderPluginJobBox(res.job);
      startPluginJobPolling();
      showToast('正在更新 agy-billion-panel…');
    } catch (err) {
      showToast(`启动失败: ${err?.message || 'unknown'}`);
    }
  });

  document.getElementById('btn-hide-plugin-job').addEventListener('click', () => {
    state.pluginJobBoxDismissed = true;
    document.getElementById('plugin-job-box').hidden = true;
  });

  document.getElementById('btn-plugin-reload').addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/plugin/reload', {});
      showToast(res.ok ? res.message || '正在重载插件…' : res.error || '重载失败');
    } catch (err) {
      showToast(`重载失败: ${err?.message || 'unknown'}`);
    }
  });

  document.getElementById('btn-plugin-changelog').addEventListener('click', async () => {
    const res = await apiPost('/api/plugin/changelog', {});
    if (!res.ok) showToast(`打开更新日志失败: ${res.error || 'unknown'}`);
  });

  document.getElementById('btn-proxy-start').addEventListener('click', async () => {
    showToast('正在启动代理…');
    const res = await apiPost('/api/bili/proxy', { action: 'start' });
    showToast(res.ok ? '代理已启动' : res.error || '启动失败');
    await refresh();
  });

  document.getElementById('btn-proxy-restart').addEventListener('click', async () => {
    showToast('正在重启代理…');
    const res = await apiPost('/api/bili/proxy', { action: 'restart', force: false });
    if (!res.ok && res.busy) {
      showToast(res.error);
      return;
    }
    showToast(res.ok ? '代理已重启' : res.error || '重启失败');
    await refresh();
  });

  document.getElementById('btn-proxy-stop').addEventListener('click', async () => {
    const res = await apiPost('/api/bili/proxy', { action: 'stop' });
    showToast(res.ok ? '代理已停止' : res.error || '停止失败');
    await refresh();
  });

  const cfgForm = document.getElementById('bili-cfg-form');
  cfgForm.addEventListener('input', () => {
    state.cfgDirty = true;
  });
  document.getElementById('cfg-ext-enabled').addEventListener('change', (ev) => {
    state.cfgDirty = true;
    document.getElementById('cfg-ext-fields').classList.toggle('is-dimmed', !ev.target.checked);
  });
  cfgForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void saveBiliConfigPatch(
      {
        maxContextLimit: document.getElementById('cfg-max-limit').value.trim(),
        emergencyThresholdPercent: document.getElementById('cfg-emergency-limit').value.trim(),
        nudgeGrowthTokens: Number(document.getElementById('cfg-nudge-growth').value),
        minPressureBenefitTokens: Number(document.getElementById('cfg-min-benefit').value),
        externalSummaryEnabled: document.getElementById('cfg-ext-enabled').checked,
        targetTimeoutMs: Number(document.getElementById('cfg-target-timeout').value),
        totalTimeoutMs: Number(document.getElementById('cfg-total-timeout').value),
        externalOutputTokens: Number(document.getElementById('cfg-ext-output').value),
        maxSummaryBytes: Number(document.getElementById('cfg-max-bytes').value),
      },
      '配置已保存'
    );
  });

  document.getElementById('btn-bili-apply-rec').addEventListener('click', () => {
    void saveBiliConfigPatch(
      { applyRecommended: true },
      '已应用推荐防踩坑参数（512K 窗口 + 思考模型输出预算）'
    );
  });

  document.getElementById('btn-add-model').addEventListener('click', () => {
    const input = document.getElementById('cfg-new-model');
    const model = input.value.trim();
    if (!model) {
      showToast('请先输入模型名');
      return;
    }
    input.value = '';
    void saveBiliConfigPatch({ addModel: { model, context: 512000 } }, `已添加 ${model} (512K)`);
  });

  document.getElementById('btn-reload-config').addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/bili/config/reload', {});
      if (res.biliConfig) renderBiliConfig(res.biliConfig, { forceSync: true });
      if (res.ok) {
        showToast('已通知 billion-context 热重载配置，下一轮请求立即生效');
      } else if (res.reload?.online === false) {
        showToast('代理未运行，启动后将自动读取最新配置');
      } else {
        showToast(`热重载失败: ${res.error || 'unknown'}`);
      }
      await refresh();
    } catch (err) {
      showToast(`热重载失败: ${err?.message || 'unknown'}`);
    }
  });

  document.getElementById('btn-init-config').addEventListener('click', async () => {
    const res = await apiPost('/api/bili/init-config', {});
    const baseMsg = res.message || (res.ok ? '配置已就绪' : '初始化失败');
    const toast = res.created ? formatReloadToast(baseMsg, res.reload) : baseMsg;
    showToast(toast);
    await refresh();
  });

  document.getElementById('btn-open-config').addEventListener('click', async () => {
    const res = await apiPost('/api/open-file', { kind: 'config' });
    if (!res.ok) showToast(res.error || '未找到配置文件');
  });

  document.getElementById('btn-open-log').addEventListener('click', async () => {
    const res = await apiPost('/api/open-file', { kind: 'log' });
    if (!res.ok) showToast(res.error || '未找到日志文件');
  });

  document.getElementById('btn-toggle-upstream-notice')?.addEventListener('click', () => {
    const box = document.getElementById('upstream-bug-notice');
    if (!box) return;
    applyUpstreamNoticeCollapsed(!box.classList.contains('is-collapsed'));
  });

  document.getElementById('btn-upstream-issue')?.addEventListener('click', async () => {
    const res = await apiPost('/api/open-upstream-issue', {});
    if (!res.ok) showToast(`打开上游 Issue 失败: ${res.error || 'unknown'}`);
  });
}

applyUpstreamNoticeCollapsed(loadUpstreamNoticeCollapsed(), { persist: false });
applyExpandedSections();
bindEvents();
void refresh();
setInterval(() => void refresh(), 5000);
})();
