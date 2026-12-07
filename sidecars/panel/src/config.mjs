import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const PLUGIN_ID = 'agy-billion-panel';
export const PLUGIN_VERSION = '1.5.4';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export const DEFAULT_SETTINGS = Object.freeze({
  biliHost: '127.0.0.1',
  biliPort: 18789,
  biliPrefix: '~/.local',
  injectClaudeStudio: true,
  injectUsageMonitor: true,
  showInternalSessions: false,
  autoCheckUpdates: true,
});

export function expandHome(inputPath, homeDir = homedir()) {
  const raw = String(inputPath || '').trim();
  if (!raw) return homeDir;
  if (raw === '~') return homeDir;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return join(homeDir, raw.slice(2));
  }
  return resolve(raw);
}

export function sanitizeSettings(raw = {}, fallback = DEFAULT_SETTINGS) {
  const base = { ...DEFAULT_SETTINGS, ...(fallback || {}) };
  const input = raw && typeof raw === 'object' ? raw : {};

  const candidateHost = String(input.biliHost ?? base.biliHost).trim().toLowerCase();
  const biliHost = LOOPBACK_HOSTS.has(candidateHost) ? candidateHost : DEFAULT_SETTINGS.biliHost;

  const candidatePort = Number(input.biliPort ?? base.biliPort);
  const biliPort =
    Number.isInteger(candidatePort) && candidatePort >= 1024 && candidatePort <= 65535
      ? candidatePort
      : DEFAULT_SETTINGS.biliPort;

  const rawPrefix = String(input.biliPrefix ?? base.biliPrefix).trim();
  const biliPrefix = rawPrefix && !/[\0\r\n]/.test(rawPrefix) ? rawPrefix : DEFAULT_SETTINGS.biliPrefix;

  return {
    biliHost,
    biliPort,
    biliPrefix,
    injectClaudeStudio:
      typeof input.injectClaudeStudio === 'boolean'
        ? input.injectClaudeStudio
        : Boolean(base.injectClaudeStudio),
    injectUsageMonitor:
      typeof input.injectUsageMonitor === 'boolean'
        ? input.injectUsageMonitor
        : Boolean(base.injectUsageMonitor),
    showInternalSessions:
      typeof input.showInternalSessions === 'boolean'
        ? input.showInternalSessions
        : Boolean(base.showInternalSessions),
    autoCheckUpdates:
      typeof input.autoCheckUpdates === 'boolean'
        ? input.autoCheckUpdates
        : Boolean(base.autoCheckUpdates),
  };
}

function resolveXdgBase(envVar, fallbackRel, homeDir, env) {
  const raw = String(env?.[envVar] || '').trim();
  if (raw) return expandHome(raw, homeDir);
  return join(homeDir, ...fallbackRel);
}

export function resolveDevToolsPortCandidates({
  homeDir = homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  const list = [];
  const push = (p) => {
    if (!p) return;
    const key = platform === 'win32' ? p.toLowerCase() : p;
    if (!list.some((item) => (platform === 'win32' ? item.toLowerCase() : item) === key)) {
      list.push(p);
    }
  };

  if (platform === 'linux') {
    const xdgConfig = resolveXdgBase('XDG_CONFIG_HOME', ['.config'], homeDir, env);
    push(join(xdgConfig, 'Antigravity', 'DevToolsActivePort'));
    push(join(xdgConfig, 'Antigravity IDE', 'DevToolsActivePort'));
  } else if (platform === 'win32') {
    const appData = String(env?.APPDATA || '').trim() || join(homeDir, 'AppData', 'Roaming');
    const localAppData = String(env?.LOCALAPPDATA || '').trim() || join(homeDir, 'AppData', 'Local');
    push(join(appData, 'Antigravity', 'DevToolsActivePort'));
    push(join(localAppData, 'Antigravity', 'DevToolsActivePort'));
    push(join(appData, 'Antigravity IDE', 'DevToolsActivePort'));
    push(join(localAppData, 'Antigravity IDE', 'DevToolsActivePort'));
  } else {
    const appSupport = join(homeDir, 'Library', 'Application Support');
    push(join(appSupport, 'Antigravity', 'DevToolsActivePort'));
    push(join(appSupport, 'Antigravity IDE', 'DevToolsActivePort'));
  }

  return list;
}

export function resolvePaths({
  homeDir = homedir(),
  settings = DEFAULT_SETTINGS,
  platform = process.platform,
  env = process.env,
} = {}) {
  const safe = sanitizeSettings(settings);
  const explicitGeminiDir = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim();
  const geminiBaseDir = explicitGeminiDir ? expandHome(explicitGeminiDir, homeDir) : join(homeDir, '.gemini');

  const explicitPluginData = String(env?.AGY_BILLION_PANEL_PLUGIN_DATA || '').trim();
  const pluginDataDir = explicitPluginData
    ? expandHome(explicitPluginData, homeDir)
    : join(geminiBaseDir, 'antigravity', 'plugin_data', PLUGIN_ID);
  const settingsPath = join(pluginDataDir, 'settings.json');
  const updateCachePath = join(pluginDataDir, 'update-cache.json');

  // Align with billion-context's xdg() helper on Linux while preserving ~/.config / ~/.local defaults
  const xdgConfigBase = resolveXdgBase('XDG_CONFIG_HOME', ['.config'], homeDir, env);
  const xdgDataBase = resolveXdgBase('XDG_DATA_HOME', ['.local', 'share'], homeDir, env);
  const xdgStateBase = resolveXdgBase('XDG_STATE_HOME', ['.local', 'state'], homeDir, env);

  const biliConfigDir = join(xdgConfigBase, 'billion-context');
  const biliConfigPath = join(biliConfigDir, 'antigravity.json');
  const biliLegacyConfigPath = join(biliConfigDir, 'billion-context.json');
  const biliSessionsDir = join(xdgDataBase, 'billion-context-antigravity');
  const biliStateDir = join(xdgStateBase, 'billion-context-antigravity');
  const biliPrefixDir = expandHome(safe.biliPrefix, homeDir);

  const devToolsPortCandidates = resolveDevToolsPortCandidates({ homeDir, platform, env });
  const devToolsPortFile = devToolsPortCandidates[0];

  const hostForUrl = safe.biliHost === '::1' ? '[::1]' : safe.biliHost;

  return {
    homeDir,
    geminiBaseDir,
    pluginDataDir,
    settingsPath,
    updateCachePath,
    geminiConfigPath: join(geminiBaseDir, 'config', 'config.json'),
    geminiPluginsDir: join(geminiBaseDir, 'config', 'plugins'),
    biliPrefixDir,
    biliConfigDir,
    biliConfigPath,
    biliLegacyConfigPath,
    biliSessionsDir,
    biliStateDir,
    biliLogPath: join(biliStateDir, 'bili.log'),
    biliStdoutLogPath: join(biliStateDir, 'stdout.log'),
    biliPidPath: join(biliStateDir, 'bili.pid'),
    cdpSyncLockPath: join(biliStateDir, 'cdp-sync.lock'),
    cdpSyncStatusPath: join(biliStateDir, 'cdp-sync-status.json'),
    devToolsPortFile,
    devToolsPortCandidates,
    biliBase: `http://${hostForUrl}:${safe.biliPort}`,
  };
}

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  let renamed = false;
  try {
    writeFileSync(tmpPath, serialized, 'utf8');
    let lastRenameErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        renameSync(tmpPath, filePath);
        renamed = true;
        lastRenameErr = null;
        break;
      } catch (err) {
        lastRenameErr = err;
        const retryable = err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES';
        if (!retryable) break;
      }
    }
    if (lastRenameErr) {
      // On Windows, concurrent readers / AV scanners can block atomic rename; fall back to direct write.
      if (
        lastRenameErr.code === 'EPERM' ||
        lastRenameErr.code === 'EBUSY' ||
        lastRenameErr.code === 'EACCES' ||
        lastRenameErr.code === 'EXDEV'
      ) {
        writeFileSync(filePath, serialized, 'utf8');
      } else {
        throw lastRenameErr;
      }
    }
  } finally {
    if (!renamed) {
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}

export function loadSettings({ settingsPath } = {}) {
  const targetPath = settingsPath || resolvePaths().settingsPath;
  if (!existsSync(targetPath)) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const parsed = JSON.parse(readFileSync(targetPath, 'utf8'));
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch, { settingsPath } = {}) {
  const targetPath = settingsPath || resolvePaths().settingsPath;
  const current = loadSettings({ settingsPath: targetPath });
  const next = sanitizeSettings({ ...current, ...(patch || {}) }, current);
  writeJsonAtomic(targetPath, next);
  return next;
}

export function buildDefaultAntigravityBiliConfig() {
  return {
    providers: {
      'https://daily-cloudcode-pa.googleapis.com': {
        models: {
          'gemini-4-hydrogen-high': { context: 512000 },
          'gemini-4-hydrogen-medium': { context: 512000 },
          'gemini-4-hydrogen-low': { context: 512000 },
          'gemini-4-hydrogen': { context: 512000 },
          'gemini-4-neon-xhigh': { context: 512000 },
          'gemini-4-neon-high': { context: 512000 },
          'gemini-4-neon-medium': { context: 512000 },
          'gemini-4-neon-low': { context: 512000 },
          'gemini-4-neon': { context: 512000 },
        },
      },
    },
    compress: {
      nudgeGrowthTokens: 50000,
      minPressureBenefitTokens: 30000,
      maxContextLimit: '60%',
      emergencyThresholdPercent: '85%',
    },
  };
}
