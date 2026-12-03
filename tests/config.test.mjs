import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  });

  assert.equal(s.biliHost, '127.0.0.1');
  assert.equal(s.biliPort, DEFAULT_SETTINGS.biliPort);
  assert.equal(s.injectClaudeStudio, false);
  assert.equal(s.injectUsageMonitor, true);
  assert.equal(s.showInternalSessions, true);

  const valid = sanitizeSettings({ biliHost: 'localhost', biliPort: 19999 });
  assert.equal(valid.biliHost, 'localhost');
  assert.equal(valid.biliPort, 19999);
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

test('resolvePaths formats platform DevToolsActivePort and biliBase', () => {
  const mac = resolvePaths({ homeDir: '/Users/alice', platform: 'darwin' });
  assert.equal(
    mac.devToolsPortFile,
    '/Users/alice/Library/Application Support/Antigravity/DevToolsActivePort'
  );
  assert.equal(mac.biliBase, 'http://127.0.0.1:18789');

  const linux = resolvePaths({
    homeDir: '/home/alice',
    platform: 'linux',
    env: { XDG_CONFIG_HOME: '/home/alice/.cfg' },
    settings: { biliHost: '::1', biliPort: 18888 },
  });
  assert.equal(linux.devToolsPortFile, '/home/alice/.cfg/Antigravity/DevToolsActivePort');
  assert.equal(linux.biliBase, 'http://[::1]:18888');
  assert.equal(expandHome('~/.local', '/home/alice'), '/home/alice/.local');
});

test('buildDefaultAntigravityBiliConfig configures 512K Antigravity route and thresholds', () => {
  const cfg = buildDefaultAntigravityBiliConfig();
  const route = cfg.providers['https://daily-cloudcode-pa.googleapis.com'];
  assert.ok(route);
  assert.equal(route.models['gemini-4-hydrogen-high'].context, 512000);
  assert.equal(cfg.compress.maxContextLimit, '60%');
  assert.equal(cfg.compress.emergencyThresholdPercent, '85%');
});
