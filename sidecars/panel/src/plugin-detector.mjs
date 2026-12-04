import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePaths } from './config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const COMPANION_SPECS = {
  claudeStudio: {
    id: 'agy-claude-studio',
    label: 'Claude Studio',
    directDirs: ['agy-claude-studio', 'claude-studio'],
    matchName: (name) => name === 'agy-claude-studio' || name === 'claude-studio',
  },
  usageMonitor: {
    id: 'usage-monitor',
    label: 'Usage Monitor',
    directDirs: ['usage-monitor', 'antigravity-usage-monitor'],
    matchName: (name) => name === 'usage-monitor' || name === 'antigravity-usage-monitor',
  },
};

function readDisabledPluginMap(configJsonPath) {
  const disabled = new Set();
  if (!configJsonPath || !existsSync(configJsonPath)) return disabled;
  try {
    const parsed = JSON.parse(readFileSync(configJsonPath, 'utf8'));
    const plugins = parsed?.plugins;
    if (plugins && typeof plugins === 'object') {
      for (const [key, val] of Object.entries(plugins)) {
        if (val && typeof val === 'object' && val.enabled === false) {
          disabled.add(String(key).toLowerCase());
        }
      }
    }
  } catch {
    // ignore unreadable host config
  }
  return disabled;
}

function readManifestSafe(manifestPath) {
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }
}

function scanPluginDirectories(roots) {
  const found = [];
  const seenRoots = new Set();

  for (const rawRoot of roots) {
    if (!rawRoot) continue;
    const root = resolve(String(rawRoot));
    const rootKey = process.platform === 'win32' ? root.toLowerCase() : root;
    if (seenRoots.has(rootKey)) continue;
    seenRoots.add(rootKey);

    if (!existsSync(root)) continue;
    let entries;
    try {
      entries = readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const pluginDir = join(root, entry.name);
      const manifestPath = join(pluginDir, 'plugin.json');
      if (!existsSync(manifestPath)) continue;
      const manifest = readManifestSafe(manifestPath);
      found.push({
        dir: entry.name,
        path: pluginDir,
        name: String(manifest?.name || entry.name).trim(),
        version: String(manifest?.version || '').trim(),
        displayName: String(manifest?.displayName || '').trim(),
      });
    }
  }
  return found;
}

export function detectCompanionPlugins({ pluginRoots, configJsonPath, homeDir = homedir(), env = process.env } = {}) {
  const defaultSiblingRoot = resolve(__dirname, '..', '..', '..', '..');
  const resolved = resolvePaths({ homeDir, env });
  const roots =
    Array.isArray(pluginRoots) && pluginRoots.length > 0
      ? pluginRoots
      : [
          resolved.geminiPluginsDir,
          join(resolved.geminiBaseDir, 'antigravity', 'plugins'),
          defaultSiblingRoot,
        ];

  const cfgPath = configJsonPath ?? resolved.geminiConfigPath;
  const disabledSet = readDisabledPluginMap(cfgPath);
  const discovered = scanPluginDirectories(roots);

  const result = {};
  for (const [key, spec] of Object.entries(COMPANION_SPECS)) {
    const match = discovered.find((item) => {
      const dirLower = item.dir.toLowerCase();
      const nameLower = item.name.toLowerCase();
      return spec.directDirs.includes(dirLower) || spec.matchName(nameLower);
    });

    if (!match) {
      result[key] = {
        id: spec.id,
        label: spec.label,
        installed: false,
        enabled: false,
        active: false,
        version: '',
        dir: '',
        path: '',
      };
      continue;
    }

    const isDisabled =
      disabledSet.has(match.dir.toLowerCase()) || disabledSet.has(match.name.toLowerCase());
    const enabled = !isDisabled;

    result[key] = {
      id: spec.id,
      label: spec.label,
      installed: true,
      enabled,
      active: enabled,
      version: match.version,
      dir: match.dir,
      path: match.path,
    };
  }

  return result;
}

export function resolveEffectiveInjection(settings, detectedPlugins) {
  const csAvailable = Boolean(detectedPlugins?.claudeStudio?.active);
  const umAvailable = Boolean(detectedPlugins?.usageMonitor?.active);
  return {
    claudeStudio: csAvailable && Boolean(settings?.injectClaudeStudio),
    usageMonitor: umAvailable && Boolean(settings?.injectUsageMonitor),
  };
}
