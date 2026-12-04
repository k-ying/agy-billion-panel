import { existsSync, mkdirSync, readFileSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadSettings, resolvePaths, writeJsonAtomic } from './config.mjs';
import { detectCompanionPlugins, resolveEffectiveInjection } from './plugin-detector.mjs';
import { resolveDisplayContextTokens } from './session-service.mjs';

export const HOOK_VERSION = 4;
const LOCK_STALE_MS = 15_000;
const SYNC_INTERVAL_MS = 2500;
const PLUGIN_DETECT_TTL_MS = 5000;
const STALE_PORT_TTL_MS = 15_000;
const MAX_STALE_CACHE_ENTRIES = 64;

export function parseDevToolsActivePortText(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return null;
  const port = Number(lines[0]);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const browserWsPath = lines[1] && lines[1].startsWith('/devtools/browser/') ? lines[1] : '';
  return { port, browserWsPath };
}

export function readCdpPortCandidates(portFileOrCandidates, { env = process.env } = {}) {
  const results = [];
  const seenPorts = new Set();

  const envPort = Number(String(env?.AG_CDP_PORT || '').trim());
  if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) {
    seenPorts.add(envPort);
    results.push({ port: envPort, browserWsPath: '', source: 'env:AG_CDP_PORT' });
  }

  const files = Array.isArray(portFileOrCandidates)
    ? portFileOrCandidates
    : portFileOrCandidates
      ? [portFileOrCandidates]
      : resolvePaths({ env }).devToolsPortCandidates;

  for (const filePath of files) {
    if (!filePath || !existsSync(filePath)) continue;
    try {
      const parsed = parseDevToolsActivePortText(readFileSync(filePath, 'utf8'));
      if (!parsed || seenPorts.has(parsed.port)) continue;
      seenPorts.add(parsed.port);
      results.push({ ...parsed, source: filePath });
    } catch {
      // ignore unreadable file
    }
  }
  return results;
}

export function readCdpPort(portFileOrCandidates, { env = process.env } = {}) {
  const list = readCdpPortCandidates(portFileOrCandidates, { env });
  return list.length > 0 ? list[0].port : 0;
}

export async function probeDevToolsPort({
  candidates,
  env = process.env,
  fetchImpl = globalThis.fetch,
  staleCache = new Map(),
  now = Date.now(),
} = {}) {
  const descriptors = readCdpPortCandidates(candidates, { env });
  for (const desc of descriptors) {
    const cacheKey = `${desc.port}:${desc.browserWsPath}`;
    const failedAt = staleCache.get(cacheKey);
    if (failedAt && now - failedAt < STALE_PORT_TTL_MS) {
      continue;
    }

    try {
      const res = await fetchImpl(`http://127.0.0.1:${desc.port}/json/version`, {
        signal: AbortSignal.timeout(1200),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const info = await res.json();
      const wsUrl = String(info?.webSocketDebuggerUrl || '');
      if (desc.browserWsPath && wsUrl && !wsUrl.endsWith(desc.browserWsPath)) {
        throw new Error('browserWsPath mismatch');
      }
      staleCache.delete(cacheKey);
      return desc.port;
    } catch {
      staleCache.set(cacheKey, now);
      if (staleCache.size > MAX_STALE_CACHE_ENTRIES) {
        const oldestKey = staleCache.keys().next().value;
        if (oldestKey !== undefined) staleCache.delete(oldestKey);
      }
    }
  }
  return 0;
}

export function isMainPageUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return false;
  if (/^(?:vscode-file|file):\/\//i.test(url)) return true;
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):/i.test(url);
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function tryAcquireLock(lockPath) {
  try {
    mkdirSync(dirname(lockPath), { recursive: true });
    if (existsSync(lockPath)) {
      const raw = JSON.parse(readFileSync(lockPath, 'utf8'));
      const ownerPid = Number(raw?.pid || 0);
      const updatedAt = Number(raw?.updatedAt || 0);
      if (
        ownerPid &&
        ownerPid !== process.pid &&
        isPidAlive(ownerPid) &&
        Date.now() - updatedAt < LOCK_STALE_MS
      ) {
        return false;
      }
    }
    writeFileSync(lockPath, JSON.stringify({ pid: process.pid, updatedAt: Date.now() }), 'utf8');
    const confirm = JSON.parse(readFileSync(lockPath, 'utf8'));
    return Number(confirm?.pid) === process.pid;
  } catch {
    return false;
  }
}

function releaseLock(lockPath) {
  try {
    if (!existsSync(lockPath)) return;
    const raw = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (Number(raw?.pid) === process.pid) {
      unlinkSync(lockPath);
    }
  } catch {
    // ignore cleanup error
  }
}

export function readSyncStatus(statusPath = resolvePaths().cdpSyncStatusPath) {
  try {
    if (!existsSync(statusPath)) return null;
    return JSON.parse(readFileSync(statusPath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Generates an idempotent, reversible runtime script injected into Antigravity
 * CDP targets. When an injection flag is disabled, any previously installed
 * wrapper is cleanly restored to its saved `__biliOrig` implementation.
 */
export function buildTargetEvalScript(
  sessionsMap,
  mode,
  { enableClaudeStudio = false, enableUsageMonitor = false } = {}
) {
  const sessionsJson = typeof sessionsMap === 'string' ? sessionsMap : JSON.stringify(sessionsMap || {});
  const flagsJson = JSON.stringify({
    claudeStudio: Boolean(enableClaudeStudio),
    usageMonitor: Boolean(enableUsageMonitor),
  });

  return `(() => {
    const HOOK_VER = ${HOOK_VERSION};
    const sessions = ${sessionsJson};
    const flags = ${flagsJson};
    globalThis.__biliLiveSessions = sessions;
    globalThis.__biliSyncFlags = flags;

    const getBiliSession = (cid) => {
      const key = String(cid || '').trim().toLowerCase();
      return key && globalThis.__biliLiveSessions ? globalThis.__biliLiveSessions[key] || null : null;
    };

    const patchContextObj = (ctx, b) => {
      if (!ctx || typeof ctx !== 'object' || !b || !(b.contextTokens > 0)) return;
      const lim = b.contextWindow || ctx.compactionLimitTokens || ctx.limitTokens || 512000;
      const used = b.contextTokens;
      const pct = lim > 0 ? Math.min(100, +((used / lim) * 100).toFixed(1)) : 0;
      ctx.totalTokens = used;
      ctx.limitTokens = lim;
      ctx.usedPct = pct;
      ctx.compactionUsedTokens = used;
      ctx.compactionLimitTokens = lim;
      ctx.compactionUsedPct = pct;

      const staticSum =
        Number(ctx.systemToolsTokens || 0) +
        Number(ctx.mcpToolsTokens || 0) +
        Number(ctx.skillsTokens || 0) +
        Number(ctx.systemPromptTokens || 0) +
        Number(ctx.userRulesTokens || 0);
      if (staticSum <= used) {
        const targetMsgs = Math.max(0, used - staticSum);
        const prevMsgs = Number(ctx.messagesTokens || 0);
        if (prevMsgs > targetMsgs && prevMsgs > 0) {
          const r = targetMsgs / prevMsgs;
          ctx.userInputTokens = Math.round(Number(ctx.userInputTokens || 0) * r);
          ctx.assistantTokens = Math.round(Number(ctx.assistantTokens || 0) * r);
          ctx.toolResultsTokens = Math.round(Number(ctx.toolResultsTokens || 0) * r);
          ctx.subagentTokens = Math.round(Number(ctx.subagentTokens || 0) * r);
          ctx.checkpointTokens = Math.max(
            0,
            targetMsgs - ctx.userInputTokens - ctx.assistantTokens - ctx.toolResultsTokens - ctx.subagentTokens
          );
        } else if (prevMsgs === 0) {
          ctx.checkpointTokens = targetMsgs;
        }
        ctx.messagesTokens = targetMsgs;
      } else {
        const totalStatic = staticSum || 1;
        const r = used / totalStatic;
        ctx.systemToolsTokens = Math.round(Number(ctx.systemToolsTokens || 0) * r);
        ctx.mcpToolsTokens = Math.round(Number(ctx.mcpToolsTokens || 0) * r);
        ctx.skillsTokens = Math.round(Number(ctx.skillsTokens || 0) * r);
        ctx.systemPromptTokens = Math.round(Number(ctx.systemPromptTokens || 0) * r);
        ctx.userRulesTokens = Math.max(
          0,
          used - ctx.systemToolsTokens - ctx.mcpToolsTokens - ctx.skillsTokens - ctx.systemPromptTokens
        );
        ctx.userInputTokens = 0;
        ctx.assistantTokens = 0;
        ctx.toolResultsTokens = 0;
        ctx.subagentTokens = 0;
        ctx.checkpointTokens = 0;
        ctx.messagesTokens = 0;
      }
    };

    globalThis.__biliRewriteUsageMonitorPayload = (payload) => {
      if (!globalThis.__biliSyncFlags?.usageMonitor) return payload;
      if (!payload || typeof payload !== 'object' || !globalThis.__biliLiveSessions) return payload;
      const patchList = (arr) => {
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const b = getBiliSession(item.cascadeId);
          if (b && b.contextTokens > 0) {
            const lim = b.contextWindow || 512000;
            item.contextUsedPct = lim > 0 ? Math.min(100, +((b.contextTokens / lim) * 100).toFixed(1)) : 0;
          }
        }
      };
      patchList(payload.conversations);
      patchList(payload.runningConversations);

      const ac = payload.activeConversation;
      if (ac && typeof ac === 'object') {
        const rootCid = ac.cascadeId || payload.activeCascadeId;
        const rootB = getBiliSession(rootCid);
        if (ac.context && rootB) {
          patchContextObj(ac.context, rootB);
        }
        if (Array.isArray(ac.agents)) {
          for (const ag of ac.agents) {
            if (!ag || typeof ag !== 'object' || !ag.context) continue;
            const agB = getBiliSession(ag.cascadeId || rootCid);
            if (agB) {
              patchContextObj(ag.context, agB);
            }
          }
        }
      }
      return payload;
    };

    const wrapResponseJson = (res) => {
      if (!res || typeof res.json !== 'function') return res;
      const origJson = res.json.bind(res);
      const origText = typeof res.text === 'function' ? res.text.bind(res) : null;
      let cachedPatched = null;
      const getPatched = async () => {
        if (cachedPatched !== null) return cachedPatched;
        const data = await origJson();
        cachedPatched = globalThis.__biliRewriteUsageMonitorPayload(data);
        return cachedPatched;
      };
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText || '',
        headers: res.headers,
        url: res.url || '',
        json: getPatched,
        text: async () => {
          if (!res.ok && origText) return origText();
          const data = await getPatched();
          return JSON.stringify(data);
        },
        clone() {
          return this;
        },
      };
    };

    const restoreWrapped = (obj, prop) => {
      if (!obj || typeof obj[prop] !== 'function') return;
      if (obj[prop].__biliOrig) {
        obj[prop] = obj[prop].__biliOrig;
      }
    };

    let studioHooked = false;
    let monitorHooked = false;

    if (${JSON.stringify(mode)} === 'main') {
      // 1. Claude Studio hook / unwrap
      const uc = globalThis.__agCsUsageCore;
      if (uc && typeof uc.analyzeActiveConversation === 'function') {
        if (flags.claudeStudio) {
          if (uc.__biliHookVer !== HOOK_VER) {
            const origAnalyze = uc.analyzeActiveConversation.__biliOrig || uc.analyzeActiveConversation.bind(uc);
            const patchedAnalyze = function biliPatchedAnalyze(trajObj, opts) {
              const res = origAnalyze(trajObj, opts);
              if (!globalThis.__biliSyncFlags?.claudeStudio) return res;
              try {
                const cid = opts?.cascadeId || res?.cascadeId || '';
                const b = getBiliSession(cid);
                if (res && b && b.contextTokens > 0) {
                  const win = b.contextWindow || res.maxContextTokens || 512000;
                  const used = b.contextTokens;
                  res.maxContextTokens = win;
                  res.contextUsed = used;
                  res.contextRemaining = Math.max(0, win - used);
                  res.contextPct = win > 0 ? Math.min(100, (used / win) * 100) : 0;
                  res.contextRemainingPct = win > 0 ? Math.max(0, Math.min(100, (res.contextRemaining / win) * 100)) : 100;

                  const rawSys = Number(res.sysTokens || 0);
                  const rawTools = Number(res.toolsTokens || 0);
                  const rawToolRes = Number(res.toolResultsTokens ?? res.toolIoTokens ?? 0);
                  const rawChat = Number(
                    res.chatMsgTokens != null
                      ? res.chatMsgTokens
                      : Math.max(0, Number(res.msgTokens || 0) - rawToolRes)
                  );
                  const rawDynamic = rawChat + rawToolRes;
                  const rawMsg = Math.max(Number(res.msgTokens || 0), rawDynamic);
                  const scaleChildren = (arr, ratio) =>
                    Array.isArray(arr)
                      ? arr.map((c) => ({
                          ...c,
                          tokens: Math.round(Number(c?.tokens || 0) * ratio),
                        }))
                      : arr;

                  if (rawSys + rawTools + rawMsg > used) {
                    const applyDynamicScaling = (targetMsg) => {
                      const dynamicRatio =
                        rawDynamic > 0 ? targetMsg / rawDynamic : rawMsg > 0 ? targetMsg / rawMsg : 0;
                      const scaledToolRes =
                        rawDynamic > 0 ? Math.round(targetMsg * (rawToolRes / rawDynamic)) : 0;
                      const scaledChat = Math.max(0, targetMsg - scaledToolRes);
                      const toolResRatio = rawToolRes > 0 ? scaledToolRes / rawToolRes : dynamicRatio;
                      const rawUser = Number(res.userMsgTokens || 0);
                      const rawBot = Number(res.botMsgTokens || 0);
                      const uBotSum = rawUser + rawBot;

                      res.msgTokens = targetMsg;
                      res.chatMsgTokens = scaledChat;
                      res.toolResultsTokens = scaledToolRes;
                      res.toolIoTokens = scaledToolRes;
                      res.userMsgTokens = uBotSum > 0 ? Math.round(scaledChat * (rawUser / uBotSum)) : 0;
                      res.botMsgTokens = Math.max(0, scaledChat - res.userMsgTokens);
                      if (Array.isArray(res.msgChildren)) {
                        res.msgChildren = scaleChildren(res.msgChildren, dynamicRatio);
                        res.topSteps = [...res.msgChildren]
                          .sort((a, b) => Number(b?.tokens || 0) - Number(a?.tokens || 0))
                          .slice(0, 10);
                      } else if (Array.isArray(res.topSteps)) {
                        res.topSteps = scaleChildren(res.topSteps, toolResRatio);
                      }
                      if (Array.isArray(res.toolBreakdown)) {
                        res.toolBreakdown = scaleChildren(res.toolBreakdown, toolResRatio);
                      }
                    };

                    if (rawSys + rawTools <= used) {
                      applyDynamicScaling(Math.max(0, used - rawSys - rawTools));
                    } else {
                      const sumAll = rawSys + rawTools + rawMsg || 1;
                      const scale = used / sumAll;
                      res.sysTokens = Math.round(rawSys * scale);
                      res.toolsTokens = Math.round(rawTools * scale);
                      if (Array.isArray(res.sysChildren)) {
                        res.sysChildren = scaleChildren(res.sysChildren, scale);
                      }
                      if (Array.isArray(res.toolsChildren)) {
                        res.toolsChildren = scaleChildren(res.toolsChildren, scale);
                      }
                      applyDynamicScaling(Math.max(0, used - res.sysTokens - res.toolsTokens));
                    }
                  } else {
                    res.chatMsgTokens = rawChat;
                    res.toolResultsTokens = rawToolRes;
                    res.toolIoTokens = rawToolRes;
                  }
                  res.overheadTokens = Math.max(
                    0,
                    used -
                      Number(res.sysTokens || 0) -
                      Number(res.toolsTokens || 0) -
                      Number(res.chatMsgTokens || 0) -
                      Number(res.toolResultsTokens || 0)
                  );
                  res.__biliSynced = true;
                  res.__biliSavedTokens = Number(b.tokensSaved || 0);
                  res.__biliBlocks = Number(b.blocks || 0);
                }
              } catch {}
              return res;
            };
            patchedAnalyze.__biliOrig = origAnalyze;
            patchedAnalyze.__biliHookVer = HOOK_VER;
            uc.analyzeActiveConversation = patchedAnalyze;
            uc.__biliPatched = true;
            uc.__biliHookVer = HOOK_VER;
          }
          studioHooked = Boolean(uc.__biliPatched);
        } else {
          restoreWrapped(uc, 'analyzeActiveConversation');
          uc.__biliPatched = false;
          uc.__biliHookVer = 0;
          studioHooked = false;
        }
      }

      // 2. Usage Monitor main-window capsule hook / unwrap
      const br = typeof window !== 'undefined' ? window.__AGUsageMonitorBridge : null;
      const ov = typeof window !== 'undefined' ? window.__AGUsageMonitorOverlay : null;

      if (flags.usageMonitor) {
        if (typeof window !== 'undefined' && typeof window.fetch === 'function' && window.fetch.__biliHookVer !== HOOK_VER) {
          const origFetch = window.fetch.__biliOrig || window.fetch.bind(window);
          const wrappedFetch = async function biliWrappedFetch(input, init) {
            const res = await origFetch(input, init);
            if (!globalThis.__biliSyncFlags?.usageMonitor) return res;
            try {
              const url = typeof input === 'string' ? input : String(input?.url || '');
              if (res?.ok && url.includes('/api/telemetry') && (url.startsWith('/') || url.includes('127.0.0.1') || url.includes('localhost'))) {
                const data = await res.clone().json();
                globalThis.__biliRewriteUsageMonitorPayload(data);
                const headers = new Headers(res.headers);
                headers.delete('content-length');
                headers.delete('content-encoding');
                headers.set('Content-Type', 'application/json; charset=utf-8');
                return new Response(JSON.stringify(data), {
                  status: res.status,
                  statusText: res.statusText,
                  headers,
                });
              }
            } catch {}
            return res;
          };
          wrappedFetch.__biliWrapped = true;
          wrappedFetch.__biliHookVer = HOOK_VER;
          wrappedFetch.__biliOrig = origFetch;
          window.fetch = wrappedFetch;
        }

        if (br && br.initialTelemetry) {
          globalThis.__biliRewriteUsageMonitorPayload(br.initialTelemetry);
        }

        if (ov && typeof ov.deliverRpc === 'function' && ov.deliverRpc.__biliHookVer !== HOOK_VER) {
          const origDeliver = ov.deliverRpc.__biliOrig || ov.deliverRpc.bind(ov);
          const wrappedDeliver = function biliWrappedDeliverRpc(responses) {
            if (globalThis.__biliSyncFlags?.usageMonitor) {
              try {
                if (Array.isArray(responses)) {
                  for (const item of responses) {
                    if (
                      item?.ok &&
                      item?.data &&
                      typeof item.data === 'object' &&
                      (item.data.activeConversation || item.data.conversations)
                    ) {
                      globalThis.__biliRewriteUsageMonitorPayload(item.data);
                    }
                  }
                }
              } catch {}
            }
            return origDeliver(responses);
          };
          wrappedDeliver.__biliWrapped = true;
          wrappedDeliver.__biliHookVer = HOOK_VER;
          wrappedDeliver.__biliOrig = origDeliver;
          ov.deliverRpc = wrappedDeliver;
        }

        const hasUmDom = typeof document !== 'undefined' && Boolean(document.getElementById('ag-usage-monitor-capsule'));
        monitorHooked = Boolean(window?.fetch?.__biliWrapped && (br || ov || hasUmDom));
      } else {
        if (typeof window !== 'undefined') restoreWrapped(window, 'fetch');
        if (ov) restoreWrapped(ov, 'deliverRpc');
        monitorHooked = false;
      }
    } else {
      // Usage Monitor sidecar iframe
      const sc = typeof window !== 'undefined' ? window.sidecar : null;
      if (flags.usageMonitor) {
        if (sc && typeof sc.fetch === 'function' && sc.fetch.__biliHookVer !== HOOK_VER) {
          const origSidecarFetch = sc.fetch.__biliOrig || sc.fetch.bind(sc);
          const wrappedSidecarFetch = async function biliWrappedSidecarFetch(url, init) {
            const res = await origSidecarFetch(url, init);
            if (!globalThis.__biliSyncFlags?.usageMonitor) return res;
            try {
              if (res?.ok && String(url || '').includes('/api/telemetry')) {
                return wrapResponseJson(res);
              }
            } catch {}
            return res;
          };
          wrappedSidecarFetch.__biliWrapped = true;
          wrappedSidecarFetch.__biliHookVer = HOOK_VER;
          wrappedSidecarFetch.__biliOrig = origSidecarFetch;
          sc.fetch = wrappedSidecarFetch;
        }
        monitorHooked = Boolean(sc?.fetch?.__biliWrapped);
      } else {
        if (sc) restoreWrapped(sc, 'fetch');
        if (typeof window !== 'undefined') restoreWrapped(window, 'fetch');
        monitorHooked = false;
      }
    }

    return { studioHooked, monitorHooked };
  })()`;
}

class CdpTargetPool {
  constructor() {
    this.conns = new Map();
  }

  async getConn(wsUrl) {
    const existing = this.conns.get(wsUrl);
    if (existing && existing.ws.readyState === WebSocket.OPEN) {
      return existing;
    }
    if (existing) {
      this.dropConn(wsUrl);
    }

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const state = { ws, nextId: 1, pending: new Map() };
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error('CDP connect timeout'));
      }, 2000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.conns.set(wsUrl, state);
        resolve(state);
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data || ''));
          if (msg.id && state.pending.has(msg.id)) {
            const entry = state.pending.get(msg.id);
            state.pending.delete(msg.id);
            clearTimeout(entry.timer);
            entry.resolve(msg);
          }
        } catch {
          // ignore malformed CDP message
        }
      });

      ws.addEventListener('close', () => {
        clearTimeout(timer);
        this.dropConn(wsUrl);
      });

      ws.addEventListener('error', () => {
        clearTimeout(timer);
        this.dropConn(wsUrl);
        reject(new Error('CDP socket error'));
      });
    });
  }

  dropConn(wsUrl) {
    const state = this.conns.get(wsUrl);
    if (!state) return;
    this.conns.delete(wsUrl);
    for (const entry of state.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP connection closed'));
    }
    state.pending.clear();
    try {
      state.ws.close();
    } catch {}
  }

  async evaluate(wsUrl, expression) {
    const conn = await this.getConn(wsUrl);
    const id = conn.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.pending.delete(id);
        reject(new Error('CDP evaluate timeout'));
      }, 2000);
      conn.pending.set(id, { resolve, reject, timer });
      conn.ws.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true },
        })
      );
    });
  }

  prune(activeWsUrls) {
    for (const wsUrl of Array.from(this.conns.keys())) {
      if (!activeWsUrls.has(wsUrl)) {
        this.dropConn(wsUrl);
      }
    }
  }

  closeAll() {
    for (const wsUrl of Array.from(this.conns.keys())) {
      this.dropConn(wsUrl);
    }
  }
}

export function startCdpSync({ settingsPath } = {}) {
  const pool = new CdpTargetPool();
  let timer = null;
  let fsWatcher = null;
  let watchDebounce = null;
  let running = false;
  let stopped = false;

  let cachedPlugins = { at: 0, value: null };
  let previouslyActive = { claudeStudio: false, usageMonitor: false };
  let lastKnownSessionsMap = {};
  const stalePortCache = new Map();

  const status = {
    active: false,
    ownerPid: process.pid,
    updatedAt: 0,
    cdpPort: 0,
    biliOnline: false,
    sessionCount: 0,
    syncedPages: 0,
    syncedUsageMonitorFrames: 0,
    claudeStudioEnabled: false,
    usageMonitorEnabled: false,
    claudeStudioHooked: false,
    usageMonitorHooked: false,
    lastError: '',
  };

  const getPathsAndSettings = () => {
    const settings = loadSettings({ settingsPath });
    const paths = resolvePaths({ settings });
    return { settings, paths };
  };

  const getPlugins = (force = false) => {
    const now = Date.now();
    if (!force && cachedPlugins.value && now - cachedPlugins.at < PLUGIN_DETECT_TTL_MS) {
      return cachedPlugins.value;
    }
    const value = detectCompanionPlugins();
    cachedPlugins = { at: now, value };
    return value;
  };

  const persistStatus = (statusPath) => {
    try {
      writeJsonAtomic(statusPath, status);
    } catch {
      // ignore write error
    }
  };

  const tick = async ({ forceDetect = false } = {}) => {
    if (stopped || running) return;
    running = true;
    const { settings, paths } = getPathsAndSettings();
    try {
      const hasLock = tryAcquireLock(paths.cdpSyncLockPath);
      if (!hasLock) {
        status.active = false;
        return;
      }

      const detected = getPlugins(forceDetect);
      const effective = resolveEffectiveInjection(settings, detected);

      status.active = true;
      status.ownerPid = process.pid;
      status.updatedAt = Date.now();
      status.lastError = '';
      status.claudeStudioEnabled = effective.claudeStudio;
      status.usageMonitorEnabled = effective.usageMonitor;

      const needUnwrap =
        (previouslyActive.claudeStudio && !effective.claudeStudio) ||
        (previouslyActive.usageMonitor && !effective.usageMonitor);

      let sessionsMap = lastKnownSessionsMap;
      if (effective.claudeStudio || effective.usageMonitor) {
        try {
          const sessRes = await fetch(`${paths.biliBase}/__bili/sessions`, {
            signal: AbortSignal.timeout(1500),
          });
          if (sessRes.ok) {
            const parsed = await sessRes.json();
            const list = Array.isArray(parsed?.sessions) ? parsed.sessions : [];
            const nextMap = {};
            for (const s of list) {
              const id = String(s?.id || '').trim();
              if (!id) continue;
              const prevEntry = lastKnownSessionsMap[id.toLowerCase()];
              const rawBestKind = String(s?.contextBest?.kind || '');
              let displayTokens = resolveDisplayContextTokens(s);
              // Guard against unanchored worst-case char-count spikes overwriting a known reading
              if (
                rawBestKind === 'upper' &&
                prevEntry &&
                prevEntry.contextTokens > 0 &&
                displayTokens > prevEntry.contextTokens * 2
              ) {
                displayTokens = prevEntry.contextTokens;
              }
              nextMap[id.toLowerCase()] = {
                id,
                contextTokens: displayTokens,
                contextWindow: Number(s?.contextWindow || 0),
                tokensSaved: Number(s?.tokensSaved || 0),
                blocks: Number(s?.blocks || 0),
              };
            }
            lastKnownSessionsMap = nextMap;
            sessionsMap = nextMap;
            status.biliOnline = true;
            status.sessionCount = Object.keys(sessionsMap).length;
          } else {
            status.biliOnline = false;
          }
        } catch (err) {
          status.biliOnline = false;
          status.lastError = err?.message || 'bili offline';
        }
      }

      const cdpPort = await probeDevToolsPort({
        candidates: paths.devToolsPortCandidates,
        staleCache: stalePortCache,
      });
      status.cdpPort = cdpPort;

      if (!cdpPort || (!effective.claudeStudio && !effective.usageMonitor && !needUnwrap)) {
        pool.closeAll();
        status.syncedPages = 0;
        status.syncedUsageMonitorFrames = 0;
        status.claudeStudioHooked = false;
        status.usageMonitorHooked = false;
        previouslyActive = { ...effective };
        persistStatus(paths.cdpSyncStatusPath);
        return;
      }

      const targetsRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, {
        signal: AbortSignal.timeout(1500),
      });
      if (!targetsRes.ok) {
        throw new Error(`CDP HTTP ${targetsRes.status}`);
      }
      const targets = await targetsRes.json();
      const sessionsJson = JSON.stringify(sessionsMap);
      const activeWsUrls = new Set();

      let syncedPages = 0;
      let syncedUmFrames = 0;
      let studioHooked = false;
      let monitorHooked = false;

      const touchMain =
        effective.claudeStudio ||
        effective.usageMonitor ||
        previouslyActive.claudeStudio ||
        previouslyActive.usageMonitor;
      const touchUmFrame = effective.usageMonitor || previouslyActive.usageMonitor;

      for (const t of Array.isArray(targets) ? targets : []) {
        const wsUrl = String(t?.webSocketDebuggerUrl || '');
        const url = String(t?.url || '');
        const type = String(t?.type || '');
        if (!wsUrl) continue;

        let mode = '';
        if (touchMain && type === 'page' && isMainPageUrl(url)) {
          mode = 'main';
        } else if (touchUmFrame && type === 'iframe' && url.startsWith('plugin://usage-monitor--')) {
          mode = 'um_iframe';
        } else {
          continue;
        }

        activeWsUrls.add(wsUrl);
        try {
          const expr = buildTargetEvalScript(sessionsJson, mode, {
            enableClaudeStudio: effective.claudeStudio,
            enableUsageMonitor: effective.usageMonitor,
          });
          const out = await pool.evaluate(wsUrl, expr);
          const val = out?.result?.result?.value;
          if (mode === 'main') syncedPages += 1;
          if (mode === 'um_iframe') syncedUmFrames += 1;
          if (val?.studioHooked) studioHooked = true;
          if (val?.monitorHooked) monitorHooked = true;
        } catch {
          pool.dropConn(wsUrl);
        }
      }

      if (!effective.claudeStudio && !effective.usageMonitor) {
        pool.closeAll();
      } else {
        pool.prune(activeWsUrls);
      }

      previouslyActive = { ...effective };
      status.syncedPages = syncedPages;
      status.syncedUsageMonitorFrames = syncedUmFrames;
      status.claudeStudioHooked = studioHooked;
      status.usageMonitorHooked = monitorHooked;
      persistStatus(paths.cdpSyncStatusPath);
    } catch (err) {
      status.lastError = err?.message || 'sync failed';
      persistStatus(paths.cdpSyncStatusPath);
    } finally {
      running = false;
    }
  };

  const setupSettingsWatcher = () => {
    try {
      const { paths } = getPathsAndSettings();
      mkdirSync(paths.pluginDataDir, { recursive: true });
      fsWatcher = watch(paths.pluginDataDir, () => {
        if (stopped) return;
        if (watchDebounce) clearTimeout(watchDebounce);
        watchDebounce = setTimeout(() => {
          void tick({ forceDetect: true });
        }, 120);
        watchDebounce.unref?.();
      });
      fsWatcher.on?.('error', () => {
        try {
          fsWatcher?.close();
        } catch {}
        fsWatcher = null;
      });
      fsWatcher.unref?.();
    } catch {
      // fallback silently to interval polling
    }
  };

  setupSettingsWatcher();
  void tick({ forceDetect: true });
  timer = setInterval(() => void tick(), SYNC_INTERVAL_MS);
  timer.unref?.();

  return {
    triggerNow: () => tick({ forceDetect: true }),
    getStatus: () => {
      const { paths } = getPathsAndSettings();
      return readSyncStatus(paths.cdpSyncStatusPath) || { ...status };
    },
    stop: () => {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      if (watchDebounce) clearTimeout(watchDebounce);
      watchDebounce = null;
      try {
        fsWatcher?.close();
      } catch {}
      fsWatcher = null;
      pool.closeAll();
      const { paths } = getPathsAndSettings();
      releaseLock(paths.cdpSyncLockPath);
    },
  };
}
