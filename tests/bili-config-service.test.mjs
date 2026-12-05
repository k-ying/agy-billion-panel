import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ANTIGRAVITY_ROUTE_KEY,
  patchBiliConfig,
  readBiliConfigSummary,
  reloadBiliConfig,
} from '../sidecars/panel/src/bili-config-service.mjs';

test('readBiliConfigSummary flags unconfigured live models and low reasoning output budgets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-bcfg-'));
  try {
    const configPath = join(dir, 'antigravity.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        providers: {
          commandcode: {
            baseUrl: 'https://api.commandcode.ai/provider/v1',
            api: 'openai',
            credentialRef: 'commandcode',
            models: {
              'deepseek/deepseek-v4.1-flash-fast': { contextWindow: 1000000 },
            },
          },
          [ANTIGRAVITY_ROUTE_KEY]: {
            models: {
              'gemini-4-hydrogen-high': { context: 512000 },
            },
          },
        },
        compress: {
          externalSummary: {
            enabled: true,
            targets: ['commandcode/deepseek/deepseek-v4.1-flash-fast'],
            budget: { totalTimeoutMs: 200000, targetTimeoutMs: 120000 },
          },
        },
      })
    );

    const summary = readBiliConfigSummary({
      configPath,
      liveSessions: [{ model: 'gemini-4-neon-xhigh' }, { model: 'gemini-4-hydrogen-high' }],
    });

    assert.equal(summary.exists, true);
    assert.deepEqual(summary.unconfiguredModels, ['gemini-4-neon-xhigh']);
    const codes = summary.warnings.map((w) => w.code);
    assert.ok(codes.includes('unconfigured_models'));
    assert.ok(codes.includes('low_external_output_tokens'));
    assert.ok(codes.includes('low_summary_bytes'));

    // One-click applyRecommended should fix all 3 warnings while preserving custom provider config
    const fixed = patchBiliConfig(
      { applyRecommended: true },
      { configPath, liveSessions: [{ model: 'gemini-4-neon-xhigh' }] }
    );
    assert.deepEqual(fixed.unconfiguredModels, []);
    assert.deepEqual(fixed.warnings, []);
    assert.equal(fixed.externalSummary.outputTokens, 32768);
    assert.equal(fixed.externalSummary.maxSummaryBytes, 262144);

    const disk = JSON.parse(readFileSync(configPath, 'utf8'));
    assert.equal(disk.providers.commandcode.credentialRef, 'commandcode');
    assert.equal(disk.providers.commandcode.baseUrl, 'https://api.commandcode.ai/provider/v1');
    assert.equal(disk.providers[ANTIGRAVITY_ROUTE_KEY].models['gemini-4-neon-xhigh'].context, 512000);
    assert.equal(disk.providers.commandcode.models['deepseek/deepseek-v4.1-flash-fast'].outputTokens, 32768);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('patchBiliConfig supports manual thresholds, external summary toggle, and add/remove models', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-bcfg-edit-'));
  try {
    const configPath = join(dir, 'antigravity.json');
    const updated = patchBiliConfig(
      {
        maxContextLimit: '65%',
        emergencyThresholdPercent: '88%',
        nudgeGrowthTokens: 45000,
        minPressureBenefitTokens: 25000,
        externalSummaryEnabled: false,
        addModel: { model: 'gemini-5-preview', context: 512000 },
      },
      { configPath }
    );

    assert.equal(updated.compress.maxContextLimit, '65%');
    assert.equal(updated.compress.emergencyThresholdPercent, '88%');
    assert.equal(updated.compress.nudgeGrowthTokens, 45000);
    assert.equal(updated.compress.minPressureBenefitTokens, 25000);
    assert.equal(updated.externalSummary.enabled, false);
    assert.ok(updated.antigravityModels.some((m) => m.model === 'gemini-5-preview' && m.context === 512000));

    const afterRemove = patchBiliConfig({ removeModel: 'gemini-5-preview' }, { configPath });
    assert.ok(!afterRemove.antigravityModels.some((m) => m.model === 'gemini-5-preview'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('externalSummary empty-targets guard rejects enabling via patch and warns on read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-bcfg-empty-ext-'));
  try {
    const configPath = join(dir, 'antigravity.json');
    assert.throws(
      () => patchBiliConfig({ externalSummaryEnabled: true }, { configPath }),
      /targets/
    );

    writeFileSync(
      configPath,
      JSON.stringify({
        providers: {
          [ANTIGRAVITY_ROUTE_KEY]: {
            models: { 'gemini-4-neon-high': { context: 512000 } },
          },
        },
        compress: {
          externalSummary: { enabled: true, targets: [] },
        },
      })
    );
    const summary = readBiliConfigSummary({ configPath });
    assert.ok(summary.warnings.some((w) => w.code === 'empty_external_targets'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('reloadBiliConfig calls POST /__bili/config/reload and handles online, error, and offline states', async () => {
  const calls = [];
  const okRes = await reloadBiliConfig('http://127.0.0.1:18789/', {
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          count: 1,
          routes: [ANTIGRAVITY_ROUTE_KEY],
        }),
      };
    },
  });
  assert.deepEqual(calls, [{ url: 'http://127.0.0.1:18789/__bili/config/reload', method: 'POST' }]);
  assert.equal(okRes.attempted, true);
  assert.equal(okRes.reloaded, true);
  assert.equal(okRes.online, true);
  assert.equal(okRes.count, 1);
  assert.deepEqual(okRes.routes, [ANTIGRAVITY_ROUTE_KEY]);

  const httpErr = await reloadBiliConfig('http://127.0.0.1:18789', {
    fetchImpl: async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'not found' }),
    }),
  });
  assert.equal(httpErr.attempted, true);
  assert.equal(httpErr.reloaded, false);
  assert.equal(httpErr.online, true);
  assert.equal(httpErr.status, 404);
  assert.equal(httpErr.error, 'not found');

  const offline = await reloadBiliConfig('http://127.0.0.1:18789', {
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(offline.attempted, true);
  assert.equal(offline.reloaded, false);
  assert.equal(offline.online, false);
  assert.equal(offline.error, 'ECONNREFUSED');

  const emptyBase = await reloadBiliConfig('');
  assert.equal(emptyBase.attempted, false);
  assert.equal(emptyBase.reloaded, false);
  assert.equal(emptyBase.reason, 'missing_base');
});
