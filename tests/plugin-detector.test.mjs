import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  detectCompanionPlugins,
  resolveEffectiveInjection,
} from '../sidecars/panel/src/plugin-detector.mjs';

test('detectCompanionPlugins reports not installed when plugin dirs are absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-det-empty-'));
  try {
    const pluginsDir = join(root, 'plugins');
    mkdirSync(pluginsDir, { recursive: true });
    const detected = detectCompanionPlugins({
      pluginRoots: [pluginsDir],
      configJsonPath: join(root, 'config.json'),
    });

    assert.equal(detected.claudeStudio.installed, false);
    assert.equal(detected.claudeStudio.active, false);
    assert.equal(detected.usageMonitor.installed, false);
    assert.equal(detected.usageMonitor.active, false);

    // Even when settings have inject=true, missing plugins must NOT be injected
    const effective = resolveEffectiveInjection(
      { injectClaudeStudio: true, injectUsageMonitor: true },
      detected
    );
    assert.deepEqual(effective, { claudeStudio: false, usageMonitor: false });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detectCompanionPlugins distinguishes enabled vs disabled plugins', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-det-mixed-'));
  try {
    const pluginsDir = join(root, 'plugins');
    mkdirSync(join(pluginsDir, 'agy-claude-studio'), { recursive: true });
    mkdirSync(join(pluginsDir, 'custom-um-dir'), { recursive: true });

    writeFileSync(
      join(pluginsDir, 'agy-claude-studio', 'plugin.json'),
      JSON.stringify({ name: 'agy-claude-studio', version: '2.3.1' })
    );
    writeFileSync(
      join(pluginsDir, 'custom-um-dir', 'plugin.json'),
      JSON.stringify({ name: 'usage-monitor', version: '1.5.8' })
    );

    const configJsonPath = join(root, 'config.json');
    writeFileSync(
      configJsonPath,
      JSON.stringify({
        plugins: {
          'agy-claude-studio': { enabled: true },
          'usage-monitor': { enabled: false },
        },
      })
    );

    const detected = detectCompanionPlugins({ pluginRoots: [pluginsDir], configJsonPath });

    assert.equal(detected.claudeStudio.installed, true);
    assert.equal(detected.claudeStudio.enabled, true);
    assert.equal(detected.claudeStudio.active, true);
    assert.equal(detected.claudeStudio.version, '2.3.1');

    assert.equal(detected.usageMonitor.installed, true);
    assert.equal(detected.usageMonitor.enabled, false);
    assert.equal(detected.usageMonitor.active, false);
    assert.equal(detected.usageMonitor.version, '1.5.8');

    const effective = resolveEffectiveInjection(
      { injectClaudeStudio: true, injectUsageMonitor: true },
      detected
    );
    assert.deepEqual(effective, { claudeStudio: true, usageMonitor: false });

    const userOff = resolveEffectiveInjection(
      { injectClaudeStudio: false, injectUsageMonitor: true },
      detected
    );
    assert.deepEqual(userOff, { claudeStudio: false, usageMonitor: false });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
