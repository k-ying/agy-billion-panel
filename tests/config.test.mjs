import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildDefaultAntigravityBiliConfig,
  DEFAULT_SETTINGS,
  expandHome,
  loadSettings,
  resolvePaths,
  sanitizeSettings,
  saveSettings,
} from '../sidecars/panel/src/config.mjs';

test('sanitizeSettings enforces loopback host and valid port bounds', () => {
  const s = sanitizeSettings({
    biliHost: '0.0.0.0',
    biliPort: 80,
    biliPrefix: '~/.local',
    injectClaudeStudio: false,
    injectUsageMonitor: true,
    showInternalSessions: true,
    autoCheckUpdates: false,
  });

  assert.equal(s.biliHost, '127.0.0.1');
  assert.equal(s.biliPort, DEFAULT_SETTINGS.biliPort);
  assert.equal(s.injectClaudeStudio, false);
  assert.equal(s.injectUsageMonitor, true);
  assert.equal(s.showInternalSessions, true);
  assert.equal(s.autoCheckUpdates, false);

  const valid = sanitizeSettings({ biliHost: 'localhost', biliPort: 19999 });
  assert.equal(valid.biliHost, 'localhost');
  assert.equal(valid.biliPort, 19999);
  assert.equal(valid.autoCheckUpdates, true);
});

test('loadSettings and saveSettings round-trip atomically', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-cfg-'));
  try {
    const settingsPath = join(dir, 'nested', 'settings.json');
    assert.deepEqual(loadSettings({ settingsPath }), DEFAULT_SETTINGS);

    const saved = saveSettings({ injectClaudeStudio: false, biliPort: 18790 }, { settingsPath });
    assert.equal(saved.injectClaudeStudio, false);
    assert.equal(saved.injectUsageMonitor, true);
    assert.equal(saved.biliPort, 18790);

    const reloaded = loadSettings({ settingsPath });
    assert.deepEqual(reloaded, saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resolvePaths formats platform DevToolsActivePort, XDG overrides, and biliBase', () => {
  const mac = resolvePaths({ homeDir: '/Users/alice', platform: 'darwin', env: {} });
  assert.equal(
    mac.devToolsPortFile,
    join('/Users/alice', 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort')
  );
  assert.equal(mac.devToolsPortCandidates.length, 2);
  assert.equal(mac.biliBase, 'http://127.0.0.1:18789');

  const linux = resolvePaths({
    homeDir: '/home/alice',
    platform: 'linux',
    env: {
      XDG_CONFIG_HOME: '/home/alice/.cfg',
      XDG_DATA_HOME: '/home/alice/.data',
      XDG_STATE_HOME: '/home/alice/.state',
      ANTIGRAVITY_GEMINI_DIR: '/home/alice/.custom-gemini',
    },
    settings: { biliHost: '::1', biliPort: 18888 },
  });
  assert.equal(linux.devToolsPortFile, join(resolve('/home/alice/.cfg'), 'Antigravity', 'DevToolsActivePort'));
  assert.equal(linux.biliConfigPath, join(resolve('/home/alice/.cfg'), 'billion-context', 'antigravity.json'));
  assert.equal(linux.biliSessionsDir, join(resolve('/home/alice/.data'), 'billion-context-antigravity'));
  assert.equal(linux.biliStateDir, join(resolve('/home/alice/.state'), 'billion-context-antigravity'));
  assert.equal(linux.geminiPluginsDir, join(resolve('/home/alice/.custom-gemini'), 'config', 'plugins'));
  assert.equal(linux.updateCachePath, join(linux.pluginDataDir, 'update-cache.json'));
  assert.equal(linux.biliBase, 'http://[::1]:18888');
  assert.equal(expandHome('~/.local', '/home/alice'), join('/home/alice', '.local'));

  const win = resolvePaths({
    homeDir: 'C:\\Users\\alice',
    platform: 'win32',
    env: {
      APPDATA: 'C:\\Users\\alice\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local',
    },
  });
  assert.equal(win.devToolsPortCandidates.length, 4);
  assert.ok(win.devToolsPortCandidates.some((p) => p.includes('Antigravity IDE')));
  assert.ok(win.devToolsPortCandidates.some((p) => p.includes('Local')));
});

test('buildDefaultAntigravityBiliConfig configures 512K Antigravity route and thresholds', () => {
  const cfg = buildDefaultAntigravityBiliConfig();
  const route = cfg.providers['https://daily-cloudcode-pa.googleapis.com'];
  assert.ok(route);
  assert.equal(route.models['gemini-4-hydrogen-high'].context, 512000);
  assert.equal(cfg.compress.maxContextLimit, '60%');
  assert.equal(cfg.compress.emergencyThresholdPercent, '85%');
});
