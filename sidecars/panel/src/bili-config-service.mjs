import { existsSync, readFileSync } from 'node:fs';
import {
  buildDefaultAntigravityBiliConfig,
  resolvePaths,
  writeJsonAtomic,
} from './config.mjs';

export const ANTIGRAVITY_ROUTE_KEY = 'https://daily-cloudcode-pa.googleapis.com';

export const RECOMMENDED_BILI_DEFAULTS = Object.freeze({
  maxContextLimit: '60%',
  emergencyThresholdPercent: '85%',
  nudgeGrowthTokens: 50000,
  minPressureBenefitTokens: 30000,
  targetTimeoutMs: 120000,
  totalTimeoutMs: 200000,
  maxSummaryBytes: 262144,
  externalOutputTokens: 32768,
  defaultModelContext: 512000,
});

const PCT_OR_INT_RE = /^(?:\d{1,3}%|\d{4,7})$/;
const MODEL_NAME_RE = /^[A-Za-z0-9._:/-]{2,120}$/;

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function findAntigravityRouteKey(providers) {
  if (!isPlainObject(providers)) return ANTIGRAVITY_ROUTE_KEY;
  for (const key of Object.keys(providers)) {
    const normalized = key.replace(/\/+$/, '');
    if (normalized === ANTIGRAVITY_ROUTE_KEY) return key;
  }
  return ANTIGRAVITY_ROUTE_KEY;
}

function normalizeThreshold(raw, fallback) {
  const val = String(raw ?? '').trim();
  if (!val) return fallback;
  if (PCT_OR_INT_RE.test(val)) {
    if (val.endsWith('%')) {
      const pct = Number(val.slice(0, -1));
      if (pct >= 20 && pct <= 99) return `${pct}%`;
      return fallback;
    }
    const n = Number(val);
    if (Number.isInteger(n) && n >= 4096) return n;
  }
  return fallback;
}

function clampInt(raw, fallback, min, max) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

function readRawBiliConfig(configPath) {
  if (!existsSync(configPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function readBiliConfigSummary({ configPath, liveSessions = [] } = {}) {
  const targetPath = configPath || resolvePaths().biliConfigPath;
  const raw = readRawBiliConfig(targetPath);
  const exists = raw !== null;
  const cfg = raw || buildDefaultAntigravityBiliConfig();

  const providers = isPlainObject(cfg.providers) ? cfg.providers : {};
  const routeKey = findAntigravityRouteKey(providers);
  const agModelsRaw = isPlainObject(providers[routeKey]?.models) ? providers[routeKey].models : {};

  const antigravityModels = Object.entries(agModelsRaw)
    .map(([model, entry]) => ({
      model,
      context: Number(entry?.context || 0),
    }))
    .sort((a, b) => a.model.localeCompare(b.model));

  const declaredModelSet = new Set(antigravityModels.map((m) => m.model.toLowerCase()));

  const unconfiguredSet = new Set();
  for (const s of Array.isArray(liveSessions) ? liveSessions : []) {
    const m = String(s?.model || '').trim();
    if (!m || m === 'unknown') continue;
    if (!declaredModelSet.has(m.toLowerCase())) {
      unconfiguredSet.add(m);
    }
  }
  const unconfiguredModels = Array.from(unconfiguredSet).sort();

  const compress = isPlainObject(cfg.compress) ? cfg.compress : {};
  const ext = isPlainObject(compress.externalSummary) ? compress.externalSummary : {};
  const budget = isPlainObject(ext.budget) ? ext.budget : {};
  const targets = Array.isArray(ext.targets) ? ext.targets.map((t) => String(t)) : [];

  const targetModelBudgets = targets.map((ref) => {
    const slash = ref.indexOf('/');
    const providerName = slash > 0 ? ref.slice(0, slash) : '';
    const modelName = slash > 0 ? ref.slice(slash + 1) : ref;
    const modelCfg = providerName ? providers[providerName]?.models?.[modelName] : null;
    return {
      ref,
      provider: providerName,
      model: modelName,
      contextWindow: Number(modelCfg?.contextWindow || 0),
      outputTokens: Number(modelCfg?.outputTokens || 0),
      effectiveOutputTokens: Number(modelCfg?.outputTokens || 8192),
    };
  });

  const externalOutputTokens = targetModelBudgets.length
    ? Math.min(...targetModelBudgets.map((t) => t.effectiveOutputTokens))
    : RECOMMENDED_BILI_DEFAULTS.externalOutputTokens;

  const targetTimeoutMs = Number(budget.targetTimeoutMs || 25000);
  const totalTimeoutMs = Number(budget.totalTimeoutMs || 50000);
  const maxSummaryBytes = Number(budget.maxSummaryBytes || 65536);

  const warnings = [];
  if (!exists) {
    warnings.push({
      code: 'missing_config',
      message: '尚未创建 Antigravity 专属 antigravity.json，bili 将回退默认 200K/1M 窗口。',
    });
  }
  if (unconfiguredModels.length > 0) {
    warnings.push({
      code: 'unconfigured_models',
      models: unconfiguredModels,
      message: `检测到未声明 512K 窗口的活跃模型：${unconfiguredModels.join(', ')}（未声明可能跌回默认 200K 并触发误压缩）。`,
    });
  }
  if (ext.enabled === true && targetModelBudgets.length === 0) {
    warnings.push({
      code: 'empty_external_targets',
      message:
        '已开启外部摘要但未配置 targets（至少需要 1 个 provider/model），bili 会因此忽略整段 compress 配置；请先配置外部服务商或关闭该开关。',
    });
  }
  if (ext.enabled === true && targetModelBudgets.length > 0) {
    const lowOutput = targetModelBudgets.filter((t) => t.effectiveOutputTokens < 16384);
    if (lowOutput.length > 0) {
      warnings.push({
        code: 'low_external_output_tokens',
        models: lowOutput.map((t) => t.ref),
        message: `外部摘要模型 ${lowOutput.map((t) => t.model).join(', ')} 的 outputTokens 仅 ${externalOutputTokens}（默认 8192），思考模型易因 finish_reason=length 报未完成，建议 ≥ 32768。`,
      });
    }
    if (maxSummaryBytes < 131072) {
      warnings.push({
        code: 'low_summary_bytes',
        message: `externalSummary.budget.maxSummaryBytes 当前仅 ${Math.round(maxSummaryBytes / 1024)} KiB（默认 64 KiB），包含思考内容时建议 ≥ 256 KiB。`,
      });
    }
  }

  return {
    exists,
    configPath: targetPath,
    compress: {
      maxContextLimit: compress.maxContextLimit ?? RECOMMENDED_BILI_DEFAULTS.maxContextLimit,
      emergencyThresholdPercent:
        compress.emergencyThresholdPercent ?? RECOMMENDED_BILI_DEFAULTS.emergencyThresholdPercent,
      nudgeGrowthTokens: Number(
        compress.nudgeGrowthTokens ?? RECOMMENDED_BILI_DEFAULTS.nudgeGrowthTokens
      ),
      minPressureBenefitTokens: Number(
        compress.minPressureBenefitTokens ?? RECOMMENDED_BILI_DEFAULTS.minPressureBenefitTokens
      ),
    },
    externalSummary: {
      enabled: ext.enabled === true,
      targets,
      targetTimeoutMs,
      totalTimeoutMs,
      maxSummaryBytes,
      outputTokens: externalOutputTokens,
      targetModelBudgets,
    },
    antigravityModels,
    unconfiguredModels,
    warnings,
    recommended: RECOMMENDED_BILI_DEFAULTS,
  };
}

export function patchBiliConfig(patch = {}, { configPath, liveSessions = [] } = {}) {
  const targetPath = configPath || resolvePaths().biliConfigPath;
  const existing = readRawBiliConfig(targetPath);
  const cfg = existing ? structuredClone(existing) : buildDefaultAntigravityBiliConfig();

  if (!isPlainObject(cfg.providers)) cfg.providers = {};
  if (!isPlainObject(cfg.compress)) cfg.compress = {};

  const routeKey = findAntigravityRouteKey(cfg.providers);
  if (!isPlainObject(cfg.providers[routeKey])) cfg.providers[routeKey] = {};
  if (!isPlainObject(cfg.providers[routeKey].models)) cfg.providers[routeKey].models = {};
  const agModels = cfg.providers[routeKey].models;

  const input = isPlainObject(patch) ? patch : {};

  if (input.applyRecommended === true) {
    // Ensure default Antigravity models + any newly observed live models have 512K context
    const defaultModels = buildDefaultAntigravityBiliConfig().providers[ANTIGRAVITY_ROUTE_KEY].models;
    for (const [m, entry] of Object.entries(defaultModels)) {
      if (!agModels[m]) agModels[m] = { ...entry };
    }
    const extraModels = [
      ...(Array.isArray(input.addModels) ? input.addModels : []),
      ...(Array.isArray(liveSessions) ? liveSessions.map((s) => s?.model) : []),
    ];
    for (const rawModel of extraModels) {
      const m = String(rawModel || '').trim();
      if (m && m !== 'unknown' && MODEL_NAME_RE.test(m) && !agModels[m]) {
        agModels[m] = { context: RECOMMENDED_BILI_DEFAULTS.defaultModelContext };
      }
    }

    cfg.compress.maxContextLimit =
      cfg.compress.maxContextLimit ?? RECOMMENDED_BILI_DEFAULTS.maxContextLimit;
    cfg.compress.emergencyThresholdPercent =
      cfg.compress.emergencyThresholdPercent ?? RECOMMENDED_BILI_DEFAULTS.emergencyThresholdPercent;
    cfg.compress.nudgeGrowthTokens =
      cfg.compress.nudgeGrowthTokens ?? RECOMMENDED_BILI_DEFAULTS.nudgeGrowthTokens;
    cfg.compress.minPressureBenefitTokens =
      cfg.compress.minPressureBenefitTokens ?? RECOMMENDED_BILI_DEFAULTS.minPressureBenefitTokens;

    if (isPlainObject(cfg.compress.externalSummary) && cfg.compress.externalSummary.enabled === true) {
      const ext = cfg.compress.externalSummary;
      if (!isPlainObject(ext.budget)) ext.budget = {};
      ext.budget.targetTimeoutMs = Math.max(
        Number(ext.budget.targetTimeoutMs || 0),
        RECOMMENDED_BILI_DEFAULTS.targetTimeoutMs
      );
      ext.budget.totalTimeoutMs = Math.max(
        Number(ext.budget.totalTimeoutMs || 0),
        RECOMMENDED_BILI_DEFAULTS.totalTimeoutMs,
        ext.budget.targetTimeoutMs
      );
      ext.budget.maxSummaryBytes = Math.max(
        Number(ext.budget.maxSummaryBytes || 0),
        RECOMMENDED_BILI_DEFAULTS.maxSummaryBytes
      );

      for (const ref of Array.isArray(ext.targets) ? ext.targets : []) {
        const slash = String(ref).indexOf('/');
        if (slash <= 0) continue;
        const providerName = String(ref).slice(0, slash);
        const modelName = String(ref).slice(slash + 1);
        const modelCfg = cfg.providers?.[providerName]?.models?.[modelName];
        if (isPlainObject(modelCfg)) {
          const curOut = Number(modelCfg.outputTokens || 0);
          if (curOut < RECOMMENDED_BILI_DEFAULTS.externalOutputTokens) {
            modelCfg.outputTokens = RECOMMENDED_BILI_DEFAULTS.externalOutputTokens;
          }
        }
      }
    }
  }

  if (input.maxContextLimit !== undefined) {
    cfg.compress.maxContextLimit = normalizeThreshold(
      input.maxContextLimit,
      cfg.compress.maxContextLimit ?? RECOMMENDED_BILI_DEFAULTS.maxContextLimit
    );
  }
  if (input.emergencyThresholdPercent !== undefined) {
    cfg.compress.emergencyThresholdPercent = normalizeThreshold(
      input.emergencyThresholdPercent,
      cfg.compress.emergencyThresholdPercent ?? RECOMMENDED_BILI_DEFAULTS.emergencyThresholdPercent
    );
  }
  if (input.nudgeGrowthTokens !== undefined) {
    cfg.compress.nudgeGrowthTokens = clampInt(
      input.nudgeGrowthTokens,
      RECOMMENDED_BILI_DEFAULTS.nudgeGrowthTokens,
      5000,
      500000
    );
  }
  if (input.minPressureBenefitTokens !== undefined) {
    cfg.compress.minPressureBenefitTokens = clampInt(
      input.minPressureBenefitTokens,
      RECOMMENDED_BILI_DEFAULTS.minPressureBenefitTokens,
      1000,
      250000
    );
  }

  const hasExtUpdate =
    typeof input.externalSummaryEnabled === 'boolean' ||
    input.targetTimeoutMs !== undefined ||
    input.totalTimeoutMs !== undefined ||
    input.maxSummaryBytes !== undefined ||
    input.externalOutputTokens !== undefined;

  if (hasExtUpdate) {
    if (!isPlainObject(cfg.compress.externalSummary)) {
      cfg.compress.externalSummary = { enabled: false, targets: [] };
    }
    const ext = cfg.compress.externalSummary;
    if (typeof input.externalSummaryEnabled === 'boolean') {
      if (
        input.externalSummaryEnabled === true &&
        (!Array.isArray(ext.targets) || ext.targets.length === 0)
      ) {
        throw new Error(
          '尚未配置外部摘要目标模型（externalSummary.targets 为空），请先在 antigravity.json 或内置控制台中配置服务商与 targets 后再开启。'
        );
      }
      ext.enabled = input.externalSummaryEnabled;
    }
    if (
      input.targetTimeoutMs !== undefined ||
      input.totalTimeoutMs !== undefined ||
      input.maxSummaryBytes !== undefined
    ) {
      if (!isPlainObject(ext.budget)) ext.budget = {};
      const nextTotal = clampInt(
        input.totalTimeoutMs ?? ext.budget.totalTimeoutMs,
        RECOMMENDED_BILI_DEFAULTS.totalTimeoutMs,
        5000,
        600000
      );
      const nextTarget = clampInt(
        input.targetTimeoutMs ?? ext.budget.targetTimeoutMs,
        Math.min(RECOMMENDED_BILI_DEFAULTS.targetTimeoutMs, nextTotal),
        5000,
        nextTotal
      );
      const nextBytes = clampInt(
        input.maxSummaryBytes ?? ext.budget.maxSummaryBytes,
        RECOMMENDED_BILI_DEFAULTS.maxSummaryBytes,
        16384,
        1048576
      );
      ext.budget.totalTimeoutMs = nextTotal;
      ext.budget.targetTimeoutMs = nextTarget;
      ext.budget.maxSummaryBytes = nextBytes;
    }

    if (input.externalOutputTokens !== undefined && Array.isArray(ext.targets)) {
      const nextOut = clampInt(
        input.externalOutputTokens,
        RECOMMENDED_BILI_DEFAULTS.externalOutputTokens,
        1024,
        262144
      );
      for (const ref of ext.targets) {
        const slash = String(ref).indexOf('/');
        if (slash <= 0) continue;
        const providerName = String(ref).slice(0, slash);
        const modelName = String(ref).slice(slash + 1);
        const modelCfg = cfg.providers?.[providerName]?.models?.[modelName];
        if (isPlainObject(modelCfg)) {
          const maxAllowed = Math.max(1024, Number(modelCfg.contextWindow || 1000000) - 1);
          modelCfg.outputTokens = Math.min(nextOut, maxAllowed);
        }
      }
    }
  }

  if (isPlainObject(input.addModel)) {
    const name = String(input.addModel.model || '').trim();
    if (!MODEL_NAME_RE.test(name)) {
      throw new Error(`Invalid model name: ${name}`);
    }
    const ctx = clampInt(
      input.addModel.context,
      RECOMMENDED_BILI_DEFAULTS.defaultModelContext,
      32000,
      2000000
    );
    agModels[name] = { ...(isPlainObject(agModels[name]) ? agModels[name] : {}), context: ctx };
  }

  if (typeof input.removeModel === 'string' && input.removeModel.trim()) {
    delete agModels[input.removeModel.trim()];
  }

  writeJsonAtomic(targetPath, cfg);
  return readBiliConfigSummary({ configPath: targetPath, liveSessions });
}

export async function reloadBiliConfig(
  biliBase,
  { fetchImpl = globalThis.fetch, timeoutMs = 2500 } = {}
) {
  const base = String(biliBase || '')
    .trim()
    .replace(/\/+$/, '');
  if (!base) {
    return { attempted: false, reloaded: false, online: false, reason: 'missing_base' };
  }
  try {
    const res = await fetchImpl(`${base}/__bili/config/reload`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok || body?.ok === false) {
      return {
        attempted: true,
        reloaded: false,
        online: true,
        status: res.status,
        error: String(body?.error || `HTTP ${res.status}`),
      };
    }
    return {
      attempted: true,
      reloaded: true,
      online: true,
      status: res.status,
      count: Number(body?.count || 0),
      routes: Array.isArray(body?.routes) ? body.routes.map((r) => String(r)) : [],
    };
  } catch (err) {
    return {
      attempted: true,
      reloaded: false,
      online: false,
      error: err?.message || 'Proxy unreachable',
    };
  }
}
