import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const PLUGIN_ID = 'agy-billion-panel';
export const PLUGIN_VERSION = '1.3.1';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export const DEFAULT_SETTINGS = Object.freeze({
  biliHost: '127.0.0.1',
  biliPort: 18789,
  biliPrefix: '~/.local',
  injectClaudeStudio: true,
  injectUsageMonitor: true,
  showInternalSessions: false,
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
  };
}

export function resolvePaths({ homeDir = homedir(), settings = DEFAULT_SETTINGS, platform = process.platform, env = process.env } = {}) {
  const safe = sanitizeSettings(settings);
  const pluginDataDir = join(homeDir, '.gemini', 'antigravity', 'plugin_data', PLUGIN_ID);
  const settingsPath = join(pluginDataDir, 'settings.json');
  const biliConfigDir = join(homeDir, '.config', 'billion-context');
  const biliConfigPath = join(biliConfigDir, 'antigravity.json');
  const biliLegacyConfigPath = join(biliConfigDir, 'billion-context.json');
  const biliSessionsDir = join(homeDir, '.local', 'share', 'billion-context-antigravity');
  const biliStateDir = join(homeDir, '.local', 'state', 'billion-context-antigravity');
  const biliPrefixDir = expandHome(safe.biliPrefix, homeDir);

  let devToolsPortFile = join(homeDir, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  if (platform === 'linux') {
    const xdgConfig = env?.XDG_CONFIG_HOME || join(homeDir, '.config');
    devToolsPortFile = join(xdgConfig, 'Antigravity', 'DevToolsActivePort');
  } else if (platform === 'win32') {
    const appData = env?.APPDATA || join(homeDir, 'AppData', 'Roaming');
    devToolsPortFile = join(appData, 'Antigravity', 'DevToolsActivePort');
  }

  const hostForUrl = safe.biliHost === '::1' ? '[::1]' : safe.biliHost;

  return {
    homeDir,
    pluginDataDir,
    settingsPath,
    geminiConfigPath: join(homeDir, '.gemini', 'config', 'config.json'),
    geminiPluginsDir: join(homeDir, '.gemini', 'config', 'plugins'),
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
    biliBase: `http://${hostForUrl}:${safe.biliPort}`,
  };
}

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  try {
    writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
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
