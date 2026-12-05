import { existsSync, readFileSync } from 'node:fs';
import { parseSemver } from './bili-manager.mjs';
import { writeJsonAtomic } from './config.mjs';

export const DEFAULT_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_INITIAL_DELAY_MS = 10 * 1000;
export const DEFAULT_POLL_INTERVAL_MS = 60 * 60 * 1000;
export const DEFAULT_FAILURE_RETRY_MS = 60 * 60 * 1000;
export const DEFAULT_SILENT_TIMEOUT_MS = 4500;

function sanitizePluginEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const checkedAt = Number(raw.checkedAt);
  const version = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!Number.isFinite(checkedAt) || checkedAt <= 0 || !parseSemver(version)) return null;
  return {
    checkedAt,
    version,
    source: typeof raw.source === 'string' ? raw.source.trim() : '',
  };
}

function sanitizeBiliEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const checkedAt = Number(raw.checkedAt);
  const latestVersion = typeof raw.latestVersion === 'string' ? raw.latestVersion.trim() : '';
  if (!Number.isFinite(checkedAt) || checkedAt <= 0 || !parseSemver(latestVersion)) return null;
  return {
    checkedAt,
    latestVersion,
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt.trim() : '',
  };
}

export function loadUpdateCache(cachePath) {
  if (!cachePath || !existsSync(cachePath)) {
    return { plugin: null, bili: null };
  }
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return { plugin: null, bili: null };
    }
    return {
      plugin: sanitizePluginEntry(parsed.plugin),
      bili: sanitizeBiliEntry(parsed.bili),
    };
  } catch {
    return { plugin: null, bili: null };
  }
}

export function saveUpdateCache(cachePath, cache) {
  if (!cachePath || !cache || typeof cache !== 'object') return false;
  const payload = {
    plugin: sanitizePluginEntry(cache.plugin),
    bili: sanitizeBiliEntry(cache.bili),
  };
  try {
    writeJsonAtomic(cachePath, payload);
    return true;
  } catch {
    return false;
  }
}

export function createUpdateScheduler({
  getSettings,
  getCachePath,
  pluginUpdater,
  biliManager,
  checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
  initialDelayMs = DEFAULT_INITIAL_DELAY_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  failureRetryMs = DEFAULT_FAILURE_RETRY_MS,
  silentTimeoutMs = DEFAULT_SILENT_TIMEOUT_MS,
  now = () => Date.now(),
} = {}) {
  const resolveCachePath = () => {
    try {
      return typeof getCachePath === 'function' ? String(getCachePath() || '').trim() : '';
    } catch {
      return '';
    }
  };

  let cache = loadUpdateCache(resolveCachePath());
  if (cache.plugin) {
    pluginUpdater?.hydrateLatestCache?.(cache.plugin);
  }
  if (cache.bili) {
    biliManager?.hydrateLatestCache?.(cache.bili);
  }

  let initialTimer = null;
  let pollTimer = null;
  let inFlight = null;
  let lastFailedAttempt = { plugin: 0, bili: 0 };

  function persist() {
    const path = resolveCachePath();
    if (!path) return false;
    return saveUpdateCache(path, cache);
  }

  function recordPluginCheck(entry) {
    const sanitized = sanitizePluginEntry(entry);
    if (!sanitized) return false;
    if (cache.plugin && sanitized.checkedAt < cache.plugin.checkedAt) return false;
    cache = { ...cache, plugin: sanitized };
    lastFailedAttempt.plugin = 0;
    return persist();
  }

  function recordBiliCheck(entry) {
    const sanitized = sanitizeBiliEntry(entry);
    if (!sanitized) return false;
    if (cache.bili && sanitized.checkedAt < cache.bili.checkedAt) return false;
    cache = { ...cache, bili: sanitized };
    lastFailedAttempt.bili = 0;
    return persist();
  }

  function isTargetDue(target, ts, force) {
    if (force) return true;
    const entry = cache[target];
    if (entry && ts - entry.checkedAt < checkIntervalMs) {
      return false;
    }
    const lastFail = lastFailedAttempt[target] || 0;
    if (lastFail && ts - lastFail < failureRetryMs) {
      return false;
    }
    return true;
  }

  async function runCheck({ force = false } = {}) {
    const settings = typeof getSettings === 'function' ? getSettings() : {};
    if (!force && settings && settings.autoCheckUpdates === false) {
      return { skipped: true, reason: 'disabled', checkedPlugin: false, checkedBili: false };
    }

    const ts = now();
    const pluginDue = Boolean(pluginUpdater?.checkLatest) && isTargetDue('plugin', ts, force);
    const biliDue = Boolean(biliManager?.checkLatestVersion) && isTargetDue('bili', ts, force);

    if (!pluginDue && !biliDue) {
      return { skipped: true, reason: 'fresh', checkedPlugin: false, checkedBili: false };
    }

    const tasks = [];
    if (pluginDue) {
      tasks.push(
        Promise.resolve()
          .then(() =>
            pluginUpdater.checkLatest({
              force: true,
              silent: true,
              timeoutMs: silentTimeoutMs,
            })
          )
          .then((res) => {
            if (!res || res.failed || res.error || !res.version) {
              lastFailedAttempt.plugin = now();
            } else {
              recordPluginCheck(res);
            }
          })
          .catch(() => {
            lastFailedAttempt.plugin = now();
          })
      );
    }

    if (biliDue) {
      tasks.push(
        Promise.resolve()
          .then(() =>
            biliManager.checkLatestVersion({
              force: true,
              silent: true,
              timeoutMs: silentTimeoutMs,
            })
          )
          .then((res) => {
            if (!res || res.failed || res.error || !res.latestVersion) {
              lastFailedAttempt.bili = now();
            } else {
              recordBiliCheck(res);
            }
          })
          .catch(() => {
            lastFailedAttempt.bili = now();
          })
      );
    }

    await Promise.allSettled(tasks);
    return { skipped: false, reason: 'checked', checkedPlugin: pluginDue, checkedBili: biliDue };
  }

  function checkIfDue(options = {}) {
    if (inFlight) return inFlight;
    inFlight = runCheck(options).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function start() {
    if (initialTimer || pollTimer) return;
    initialTimer = setTimeout(() => {
      initialTimer = null;
      void checkIfDue();
    }, initialDelayMs);
    initialTimer.unref?.();

    pollTimer = setInterval(() => {
      void checkIfDue();
    }, pollIntervalMs);
    pollTimer.unref?.();
  }

  function stop() {
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function getState() {
    return {
      cache: {
        plugin: cache.plugin ? { ...cache.plugin } : null,
        bili: cache.bili ? { ...cache.bili } : null,
      },
      running: Boolean(initialTimer || pollTimer),
      inFlight: Boolean(inFlight),
    };
  }

  return {
    start,
    stop,
    checkIfDue,
    recordPluginCheck,
    recordBiliCheck,
    getState,
  };
}
