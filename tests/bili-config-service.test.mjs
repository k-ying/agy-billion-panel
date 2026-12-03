import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ANTIGRAVITY_ROUTE_KEY,
  patchBiliConfig,
  readBiliConfigSummary,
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
