import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBiliManager } from '../sidecars/panel/src/bili-manager.mjs';
import { createPluginUpdater } from '../sidecars/panel/src/plugin-updater.mjs';
import {
  createUpdateScheduler,
  DEFAULT_CHECK_INTERVAL_MS,
  loadUpdateCache,
  saveUpdateCache,
} from '../sidecars/panel/src/update-scheduler.mjs';

function makeMinimalPlugin(dir, version = '1.5.2') {
  mkdirSync(join(dir, 'sidecars', 'panel'), { recursive: true });
  writeFileSync(
    join(dir, 'plugin.json'),
    JSON.stringify({ name: 'agy-billion-panel', displayName: 'agy-billion-panel', version }, null, 2)
  );
  writeFileSync(join(dir, 'sidecars', 'panel', 'main.mjs'), 'export const ok = true;\n');
}

function makeFakeBiliPrefix(dir, version = '0.1.218') {
  const prefixDir = join(dir, '.local');
  const binDir = join(prefixDir, 'bin');
  const pkgDir = join(prefixDir, 'lib', 'node_modules', 'billion-context');
  mkdirSync(binDir, { recursive: true });
  mkdirSync(join(pkgDir, 'dist'), { recursive: true });
  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'billion-context', version }));
  writeFileSync(join(pkgDir, 'dist', 'index.js'), '#!/usr/bin/env node\n');
  writeFileSync(join(binDir, 'bili'), '#!/bin/sh\n');
  return { prefixDir, binDir };
}

test('loadUpdateCache and saveUpdateCache validate entries and handle corrupt/missing files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-ucache-'));
  try {
    const cachePath = join(dir, 'update-cache.json');
    assert.deepEqual(loadUpdateCache(cachePath), { plugin: null, bili: null });

    writeFileSync(cachePath, '{broken json', 'utf8');
    assert.deepEqual(loadUpdateCache(cachePath), { plugin: null, bili: null });

    const ts = 1796500000000;
    assert.equal(
      saveUpdateCache(cachePath, {
        plugin: { checkedAt: ts, version: '1.5.3', source: 'raw' },
        bili: { checkedAt: ts, latestVersion: 'not-semver', publishedAt: '' },
      }),
      true
    );

    const loaded = loadUpdateCache(cachePath);
    assert.deepEqual(loaded.plugin, { checkedAt: ts, version: '1.5.3', source: 'raw' });
    assert.equal(loaded.bili, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createUpdateScheduler hydrates disk cache immediately and skips network when fresh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-sched-fresh-'));
  try {
    const pluginDir = join(dir, 'plugin');
    makeMinimalPlugin(pluginDir, '1.5.2');
    const { prefixDir, binDir } = makeFakeBiliPrefix(dir, '0.1.218');
    const cachePath = join(dir, 'update-cache.json');

    let clock = 1796500000000;
    saveUpdateCache(cachePath, {
      plugin: { checkedAt: clock - 3600_000, version: '1.5.3', source: 'raw' },
      bili: { checkedAt: clock - 3600_000, latestVersion: '0.1.225', publishedAt: '' },
    });

    let remoteCalls = 0;
    const mockFetch = async (url) => {
      const s = String(url);
      if (s.includes('raw.githubusercontent.com') || s.includes('api.github.com') || s.includes('registry.npmjs.org')) {
        remoteCalls += 1;
        return { ok: false, status: 500 };
      }
      return { ok: false, status: 404 };
    };

    const pluginUpdater = createPluginUpdater({
      pluginRoot: pluginDir,
      installedDir: pluginDir,
      runningVersion: '1.5.2',
      fetchImpl: mockFetch,
      platform: 'linux',
      homeDir: dir,
    });
    const biliManager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      env: { PATH: binDir },
      platform: 'linux',
      homeDir: dir,
    });

    const scheduler = createUpdateScheduler({
      getSettings: () => ({ autoCheckUpdates: true }),
      getCachePath: () => cachePath,
      pluginUpdater,
      biliManager,
      now: () => clock,
    });

    // Hydrated immediately on startup without hitting remote APIs
    const pluginInfo = await pluginUpdater.getInfo({ checkUpdates: false });
    const biliInfo = await biliManager.getInfo({ checkUpdates: false });
    assert.equal(pluginInfo.latestVersion, '1.5.3');
    assert.equal(pluginInfo.updateAvailable, true);
    assert.equal(biliInfo.latestVersion, '0.1.225');
    assert.equal(biliInfo.updateAvailable, true);

    const checkRes = await scheduler.checkIfDue();
    assert.equal(checkRes.skipped, true);
    assert.equal(checkRes.reason, 'fresh');
    assert.equal(remoteCalls, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createUpdateScheduler runs silent checks once per 24h and persists results to disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-sched-due-'));
  try {
    const pluginDir = join(dir, 'plugin');
    makeMinimalPlugin(pluginDir, '1.5.2');
    const { prefixDir, binDir } = makeFakeBiliPrefix(dir, '0.1.218');
    const cachePath = join(dir, 'update-cache.json');

    let clock = 1796500000000;
    let pluginFetches = 0;
    let biliFetches = 0;

    const mockFetch = async (url) => {
      const s = String(url);
      if (s.includes('raw.githubusercontent.com')) {
        pluginFetches += 1;
        return { ok: true, json: async () => ({ version: '1.5.3' }) };
      }
      if (s.includes('registry.npmjs.org')) {
        biliFetches += 1;
        return { ok: true, json: async () => ({ version: '0.1.222', time: '2026-12-06T00:00:00Z' }) };
      }
      return { ok: false, status: 404 };
    };

    let scheduler = null;
    const pluginUpdater = createPluginUpdater({
      pluginRoot: pluginDir,
      installedDir: pluginDir,
      runningVersion: '1.5.2',
      fetchImpl: mockFetch,
      platform: 'linux',
      homeDir: dir,
      onCacheUpdated: (entry) => scheduler?.recordPluginCheck(entry),
    });
    const biliManager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      env: { PATH: binDir },
      platform: 'linux',
      homeDir: dir,
      onCacheUpdated: (entry) => scheduler?.recordBiliCheck(entry),
    });

    scheduler = createUpdateScheduler({
      getSettings: () => ({ autoCheckUpdates: true }),
      getCachePath: () => cachePath,
      pluginUpdater,
      biliManager,
      now: () => clock,
    });

    const first = await scheduler.checkIfDue();
    assert.equal(first.skipped, false);
    assert.equal(first.checkedPlugin, true);
    assert.equal(first.checkedBili, true);
    assert.equal(pluginFetches, 1);
    assert.equal(biliFetches, 1);

    const onDisk = loadUpdateCache(cachePath);
    assert.equal(onDisk.plugin?.version, '1.5.3');
    assert.equal(onDisk.bili?.latestVersion, '0.1.222');

    // Within 24h window -> skipped
    clock = Math.max(onDisk.plugin.checkedAt, onDisk.bili.checkedAt) + 60_000;
    const second = await scheduler.checkIfDue();
    assert.equal(second.skipped, true);
    assert.equal(second.reason, 'fresh');
    assert.equal(pluginFetches, 1);
    assert.equal(biliFetches, 1);

    // Past 24h window -> checks again
    clock = Math.max(onDisk.plugin.checkedAt, onDisk.bili.checkedAt) + DEFAULT_CHECK_INTERVAL_MS + 1000;
    const third = await scheduler.checkIfDue();
    assert.equal(third.skipped, false);
    assert.equal(pluginFetches, 2);
    assert.equal(biliFetches, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createUpdateScheduler respects autoCheckUpdates=false and keeps silent network failures quiet', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-sched-quiet-'));
  try {
    const pluginDir = join(dir, 'plugin');
    makeMinimalPlugin(pluginDir, '1.5.2');
    const { prefixDir, binDir } = makeFakeBiliPrefix(dir, '0.1.218');
    const cachePath = join(dir, 'update-cache.json');

    let enabled = false;
    let clock = 1796500000000;
    let fetchCount = 0;

    const failingFetch = async (url) => {
      const s = String(url);
      if (s.includes('raw.githubusercontent.com') || s.includes('api.github.com') || s.includes('registry.npmjs.org')) {
        fetchCount += 1;
        throw new Error('network offline');
      }
      return { ok: false, status: 404 };
    };

    const pluginUpdater = createPluginUpdater({
      pluginRoot: pluginDir,
      installedDir: pluginDir,
      runningVersion: '1.5.2',
      fetchImpl: failingFetch,
      platform: 'linux',
      homeDir: dir,
    });
    const biliManager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: failingFetch,
      env: { PATH: binDir },
      platform: 'linux',
      homeDir: dir,
    });

    const scheduler = createUpdateScheduler({
      getSettings: () => ({ autoCheckUpdates: enabled }),
      getCachePath: () => cachePath,
      pluginUpdater,
      biliManager,
      failureRetryMs: 3600_000,
      now: () => clock,
    });

    // Disabled -> skips cleanly without hitting network
    const disabledRes = await scheduler.checkIfDue();
    assert.equal(disabledRes.skipped, true);
    assert.equal(disabledRes.reason, 'disabled');
    assert.equal(fetchCount, 0);

    // Enable -> silent failure must NOT pollute UI latestError fields
    enabled = true;
    const failedRes = await scheduler.checkIfDue();
    assert.equal(failedRes.skipped, false);
    assert.ok(fetchCount >= 2);

    const pluginInfo = await pluginUpdater.getInfo({ checkUpdates: false });
    const biliInfo = await biliManager.getInfo({ checkUpdates: false });
    assert.equal(pluginInfo.latestError, '');
    assert.equal(biliInfo.latestError, '');

    // Backoff prevents immediate retry spam within failureRetryMs
    const prevCount = fetchCount;
    clock += 60_000;
    const throttled = await scheduler.checkIfDue();
    assert.equal(throttled.skipped, true);
    assert.equal(fetchCount, prevCount);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('manual checkUpdates persists fresh cache via onCacheUpdated and syncs scheduler', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-sched-manual-'));
  try {
    const pluginDir = join(dir, 'plugin');
    makeMinimalPlugin(pluginDir, '1.5.2');
    const { prefixDir, binDir } = makeFakeBiliPrefix(dir, '0.1.218');
    const cachePath = join(dir, 'update-cache.json');

    let remoteCalls = 0;
    const mockFetch = async (url) => {
      const s = String(url);
      if (s.includes('raw.githubusercontent.com')) {
        remoteCalls += 1;
        return { ok: true, json: async () => ({ version: '1.5.4' }) };
      }
      if (s.includes('registry.npmjs.org')) {
        remoteCalls += 1;
        return { ok: true, json: async () => ({ version: '0.1.228' }) };
      }
      return { ok: false, status: 404 };
    };

    let scheduler = null;
    const pluginUpdater = createPluginUpdater({
      pluginRoot: pluginDir,
      installedDir: pluginDir,
      runningVersion: '1.5.2',
      fetchImpl: mockFetch,
      platform: 'linux',
      homeDir: dir,
      onCacheUpdated: (entry) => scheduler?.recordPluginCheck(entry),
    });
    const biliManager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      env: { PATH: binDir },
      platform: 'linux',
      homeDir: dir,
      onCacheUpdated: (entry) => scheduler?.recordBiliCheck(entry),
    });

    scheduler = createUpdateScheduler({
      getSettings: () => ({ autoCheckUpdates: true }),
      getCachePath: () => cachePath,
      pluginUpdater,
      biliManager,
    });

    // User manually triggers both checks
    await pluginUpdater.getInfo({ checkUpdates: true });
    await biliManager.getInfo({ checkUpdates: true });
    assert.equal(remoteCalls, 2);

    const saved = loadUpdateCache(cachePath);
    assert.equal(saved.plugin?.version, '1.5.4');
    assert.equal(saved.bili?.latestVersion, '0.1.228');

    // Subsequent background check sees fresh cache and skips network
    const bgRes = await scheduler.checkIfDue();
    assert.equal(bgRes.skipped, true);
    assert.equal(bgRes.reason, 'fresh');
    assert.equal(remoteCalls, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
