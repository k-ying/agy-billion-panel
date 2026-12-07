import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import {
  patchBiliConfig,
  readBiliConfigSummary,
  reloadBiliConfig,
} from './src/bili-config-service.mjs';
import { createBiliManager } from './src/bili-manager.mjs';
import { startCdpSync } from './src/cdp-sync.mjs';
import { loadSettings, PLUGIN_ID, PLUGIN_VERSION, resolvePaths, saveSettings } from './src/config.mjs';
import { createLauncherService } from './src/launcher-service.mjs';
import { getPlatformLauncherHint, openExternalTarget } from './src/platform-utils.mjs';
import { detectCompanionPlugins, resolveEffectiveInjection } from './src/plugin-detector.mjs';
import { createPluginUpdater } from './src/plugin-updater.mjs';
import { fetchBiliOverview } from './src/session-service.mjs';
import { createUpdateScheduler } from './src/update-scheduler.mjs';

const PANEL_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(PANEL_DIR, 'web');
const UPSTREAM_THOUGHT_SIG_ISSUE_URL = 'https://github.com/ranxianglei/billion-context/issues/7977';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Referrer-Policy': 'no-referrer',
};

function serveWebAsset(filename, contentType) {
  const fullPath = join(WEB_DIR, filename);
  const content = readFileSync(fullPath, 'utf8');
  return new Response(content, {
    status: 200,
    contentType,
    headers: NO_STORE_HEADERS,
  });
}

const app = new SidecarApp();
const cdpSync = startCdpSync();
let updateScheduler = null;
const biliManager = createBiliManager({
  getSettings: () => loadSettings(),
  onCacheUpdated: (entry) => updateScheduler?.recordBiliCheck(entry),
});
const pluginUpdater = createPluginUpdater({
  runningVersion: PLUGIN_VERSION,
  onCacheUpdated: (entry) => updateScheduler?.recordPluginCheck(entry),
});
updateScheduler = createUpdateScheduler({
  getSettings: () => loadSettings(),
  getCachePath: () => resolvePaths({ settings: loadSettings() }).updateCachePath,
  pluginUpdater,
  biliManager,
});
updateScheduler.start();
const launcherService = createLauncherService({ getSettings: () => loadSettings() });

app.page('/', () => serveWebAsset('index.html', 'text/html; charset=utf-8'));
app.page('/styles.css', () => serveWebAsset('styles.css', 'text/css; charset=utf-8'));
app.page('/app.js', () => serveWebAsset('app.js', 'application/javascript; charset=utf-8'));

app.api('/api/overview', async () => {
  const settings = loadSettings();
  const paths = resolvePaths({ settings });
  const plugins = detectCompanionPlugins();
  const effectiveInjection = resolveEffectiveInjection(settings, plugins);

  const [overview, biliInfo, pluginUpdate] = await Promise.all([
    fetchBiliOverview(paths.biliBase),
    biliManager.getInfo({ checkUpdates: false }),
    pluginUpdater.getInfo({ checkUpdates: false }),
  ]);

  const biliConfig = readBiliConfigSummary({
    configPath: paths.biliConfigPath,
    liveSessions: overview.sessions,
  });
  const launcherInfo = launcherService.getInfo();

  return {
    ...overview,
    platform: process.platform,
    launcherHint: getPlatformLauncherHint(process.platform),
    plugin: { id: PLUGIN_ID, version: PLUGIN_VERSION },
    settings,
    plugins,
    effectiveInjection,
    sync: cdpSync.getStatus(),
    biliInfo,
    biliConfig,
    pluginUpdate,
    launcherInfo,
  };
}, 'POST');

app.api('/api/sync-now', async () => {
  await cdpSync.triggerNow();
  const settings = loadSettings();
  const plugins = detectCompanionPlugins();
  return {
    ok: true,
    sync: cdpSync.getStatus(),
    plugins,
    effectiveInjection: resolveEffectiveInjection(settings, plugins),
  };
}, 'POST');

app.api('/api/settings/get', async () => {
  const settings = loadSettings();
  const plugins = detectCompanionPlugins();
  return {
    ok: true,
    settings,
    plugins,
    effectiveInjection: resolveEffectiveInjection(settings, plugins),
    sync: cdpSync.getStatus(),
  };
}, 'POST');

app.api('/api/settings/update', async (data) => {
  const patch = {};
  if (typeof data?.injectClaudeStudio === 'boolean') patch.injectClaudeStudio = data.injectClaudeStudio;
  if (typeof data?.injectUsageMonitor === 'boolean') patch.injectUsageMonitor = data.injectUsageMonitor;
  if (typeof data?.showInternalSessions === 'boolean') patch.showInternalSessions = data.showInternalSessions;
  if (typeof data?.autoCheckUpdates === 'boolean') patch.autoCheckUpdates = data.autoCheckUpdates;
  if (typeof data?.biliHost === 'string') patch.biliHost = data.biliHost;
  if (data?.biliPort !== undefined) patch.biliPort = Number(data.biliPort);
  if (typeof data?.biliPrefix === 'string') patch.biliPrefix = data.biliPrefix;

  const settings = saveSettings(patch);
  const plugins = detectCompanionPlugins();
  await cdpSync.triggerNow();
  if (patch.autoCheckUpdates === true) {
    void updateScheduler.checkIfDue();
  }

  return {
    ok: true,
    settings,
    plugins,
    effectiveInjection: resolveEffectiveInjection(settings, plugins),
    sync: cdpSync.getStatus(),
  };
}, 'POST');

app.api('/api/bili/info', async (data) => {
  const info = await biliManager.getInfo({ checkUpdates: Boolean(data?.checkUpdates) });
  return { ok: true, info };
}, 'POST');

app.api('/api/bili/install', async (data) => {
  try {
    return biliManager.startInstallOrUpdate({
      version: data?.version || 'latest',
      action: data?.action === 'update' ? 'update' : 'install',
    });
  } catch (err) {
    return { ok: false, error: err?.message || 'Invalid install request', job: biliManager.getJob() };
  }
}, 'POST');

app.api('/api/bili/job', async () => ({
  ok: true,
  job: biliManager.getJob(),
}), 'POST');

app.api('/api/bili/init-config', async () => {
  const result = biliManager.initDefaultConfig({ overwrite: false });
  const settings = loadSettings();
  const paths = resolvePaths({ settings });
  const [overview, info] = await Promise.all([
    fetchBiliOverview(paths.biliBase),
    biliManager.getInfo({ checkUpdates: false }),
  ]);
  const reload =
    result.created && overview.online
      ? await reloadBiliConfig(paths.biliBase)
      : { attempted: false, reloaded: false, online: Boolean(overview.online) };
  const biliConfig = readBiliConfigSummary({
    configPath: paths.biliConfigPath,
    liveSessions: overview.sessions,
  });
  return { ...result, reload, info, biliConfig };
}, 'POST');

app.api('/api/bili/config/get', async () => {
  const settings = loadSettings();
  const paths = resolvePaths({ settings });
  const overview = await fetchBiliOverview(paths.biliBase);
  const biliConfig = readBiliConfigSummary({
    configPath: paths.biliConfigPath,
    liveSessions: overview.sessions,
  });
  return { ok: true, biliConfig };
}, 'POST');

app.api('/api/bili/config/update', async (data) => {
  try {
    const settings = loadSettings();
    const paths = resolvePaths({ settings });
    const overview = await fetchBiliOverview(paths.biliBase);
    const biliConfig = patchBiliConfig(data, {
      configPath: paths.biliConfigPath,
      liveSessions: overview.sessions,
    });
    const reload = overview.online
      ? await reloadBiliConfig(paths.biliBase)
      : { attempted: false, reloaded: false, online: false, reason: 'proxy_offline' };
    return { ok: true, biliConfig, reload };
  } catch (err) {
    return { ok: false, error: err?.message || '更新配置失败' };
  }
}, 'POST');

app.api('/api/bili/config/reload', async () => {
  try {
    const settings = loadSettings();
    const paths = resolvePaths({ settings });
    const reload = await reloadBiliConfig(paths.biliBase);
    const overview = await fetchBiliOverview(paths.biliBase);
    const biliConfig = readBiliConfigSummary({
      configPath: paths.biliConfigPath,
      liveSessions: overview.sessions,
    });
    return { ok: reload.reloaded, reload, biliConfig, error: reload.reloaded ? '' : reload.error || '热重载失败' };
  } catch (err) {
    return { ok: false, error: err?.message || '热重载配置失败' };
  }
}, 'POST');

app.api('/api/bili/proxy', async (data) => {
  const action = String(data?.action || '').trim();
  let result;
  if (action === 'start') {
    result = await biliManager.startProxy();
  } else if (action === 'stop') {
    result = await biliManager.stopProxy();
  } else if (action === 'restart') {
    result = await biliManager.restartProxy({ force: Boolean(data?.force) });
  } else {
    return { ok: false, error: `Unknown proxy action: ${action}` };
  }
  const info = await biliManager.getInfo({ checkUpdates: false });
  return { ...result, info };
}, 'POST');

app.api('/api/plugin/info', async (data) => {
  const info = await pluginUpdater.getInfo({ checkUpdates: Boolean(data?.checkUpdates) });
  return { ok: true, info };
}, 'POST');

app.api('/api/plugin/update', async () => {
  try {
    return pluginUpdater.startUpdate();
  } catch (err) {
    return { ok: false, error: err?.message || '启动插件更新失败', job: pluginUpdater.getJob() };
  }
}, 'POST');

app.api('/api/plugin/job', async () => ({
  ok: true,
  job: pluginUpdater.getJob(),
}), 'POST');

app.api('/api/plugin/reload', async () => pluginUpdater.reloadPlugin(), 'POST');

app.api('/api/plugin/changelog', async () => {
  const info = await pluginUpdater.getInfo({ checkUpdates: false });
  return openExternalTarget(info.changelogUrl);
}, 'POST');

app.api('/api/open-upstream-issue', async () => openExternalTarget(UPSTREAM_THOUGHT_SIG_ISSUE_URL), 'POST');

app.api('/api/launcher/info', async () => ({
  ok: true,
  info: launcherService.getInfo(),
}), 'POST');

app.api('/api/launcher/create', async () => launcherService.createLauncher(), 'POST');

app.api('/api/open-web', async (data) => {
  const settings = loadSettings();
  const paths = resolvePaths({ settings });
  const rawId = typeof data?.sessionId === 'string' ? data.sessionId.trim() : '';
  let targetUrl = `${paths.biliBase}/__bili/`;
  if (rawId && /^[A-Za-z0-9._-]+$/.test(rawId)) {
    targetUrl = `${paths.biliBase}/__bili/#/session/${encodeURIComponent(rawId)}`;
  }
  return openExternalTarget(targetUrl);
}, 'POST');

app.api('/api/open-file', async (data) => {
  const kind = String(data?.kind || '');
  const settings = loadSettings();
  const paths = resolvePaths({ settings });

  if (kind === 'config') {
    const cfg = existsSync(paths.biliConfigPath) ? paths.biliConfigPath : paths.biliLegacyConfigPath;
    if (!existsSync(cfg)) {
      return { ok: false, error: '未找到配置文件，可先在「设置」中初始化默认配置。' };
    }
    return openExternalTarget(cfg);
  }
  if (kind === 'log') {
    if (!existsSync(paths.biliLogPath)) {
      return { ok: false, error: '未找到日志文件（代理尚未产生日志）。' };
    }
    return openExternalTarget(paths.biliLogPath, { reveal: true });
  }
  if (kind === 'launcher') {
    const info = launcherService.getInfo();
    const target = existsSync(info.primaryPath)
      ? info.primaryPath
      : info.secondaryPath && existsSync(info.secondaryPath)
        ? info.secondaryPath
        : '';
    if (!target) {
      return { ok: false, error: '尚未生成启动器，请先点击「一键生成当前平台启动器」。' };
    }
    return openExternalTarget(target, { reveal: true });
  }
  return { ok: false, error: 'Unknown file target' };
}, 'POST');

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  updateScheduler.stop();
  cdpSync.stop();
  try {
    app.stop?.();
  } catch {
    // ignore stop error
  }
  process.exit(0);
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

app.run();
