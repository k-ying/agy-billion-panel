export function resolveDisplayContextTokens(raw) {
  const best = Number(raw?.contextBest?.tokens || 0);
  if (Number.isFinite(best) && best > 0) return Math.round(best);
  const fallback = Number(raw?.contextTokens || 0);
  return Number.isFinite(fallback) && fallback > 0 ? Math.round(fallback) : 0;
}

export function mapSession(raw) {
  const id = String(raw?.id || '');
  return {
    id,
    title: String(raw?.title || raw?.label || id || 'Untitled'),
    model: String(raw?.model || raw?.lastModel || ''),
    live: Boolean(raw?.live),
    requests: Number(raw?.requests || 0),
    contextTokens: resolveDisplayContextTokens(raw),
    contextTokensKind: String(raw?.contextBest?.kind || raw?.contextTokensSource || ''),
    contextWindow: Number(raw?.contextWindow || 0),
    tokensSaved: Number(raw?.tokensSaved || 0),
    inputTokens: Number(raw?.inputTokens || 0),
    cachedTokens: Number(raw?.cachedTokens || 0),
    outputTokens: Number(raw?.outputTokens || 0),
    cacheHitPct: typeof raw?.cacheHitPct === 'number' ? raw.cacheHitPct : null,
    blocks: Number(raw?.blocks || 0),
    lastSeen: String(raw?.lastSeen || ''),
    isInternal: id.startsWith('pfa-'),
  };
}

export function summarizeSessions(rawSessions, { maxReal = 30, maxInternal = 20 } = {}) {
  if (!Array.isArray(rawSessions)) {
    return {
      sessions: [],
      stats: {
        totalCount: 0,
        realCount: 0,
        internalCount: 0,
        totalBlocks: 0,
        totalSaved: 0,
        avgCachePct: null,
      },
    };
  }

  const sorted = rawSessions
    .slice()
    .sort((a, b) => Date.parse(b?.lastSeen || 0) - Date.parse(a?.lastSeen || 0))
    .map(mapSession);

  const real = sorted.filter((s) => !s.isInternal);
  const internal = sorted.filter((s) => s.isInternal);
  const totalBlocks = sorted.reduce((acc, s) => acc + s.blocks, 0);
  const totalSaved = sorted.reduce((acc, s) => acc + s.tokensSaved, 0);

  const cachePool = (real.length > 0 ? real : sorted).filter(
    (s) => typeof s.cacheHitPct === 'number' && s.requests > 1
  );
  const avgCachePct = cachePool.length
    ? Math.round(cachePool.reduce((acc, s) => acc + s.cacheHitPct, 0) / cachePool.length)
    : null;

  return {
    sessions: [...real.slice(0, maxReal), ...internal.slice(0, maxInternal)],
    stats: {
      totalCount: sorted.length,
      realCount: real.length,
      internalCount: internal.length,
      totalBlocks,
      totalSaved,
      avgCachePct,
    },
  };
}

export async function fetchBiliOverview(biliBase, { fetchImpl = globalThis.fetch, timeoutMs = 2000 } = {}) {
  const fetchJson = async (url) => {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  try {
    const [status, sessionsResp] = await Promise.all([
      fetchJson(`${biliBase}/__bili/status`),
      fetchJson(`${biliBase}/__bili/sessions`).catch(() => ({ sessions: [] })),
    ]);

    const { sessions, stats } = summarizeSessions(sessionsResp?.sessions);

    return {
      online: true,
      proxyUrl: `${biliBase}/__bili/`,
      status: {
        version: String(status?.version || ''),
        origin: String(status?.origin || ''),
        inFlight: Number(status?.inFlight || 0),
        storageEngine: String(status?.storage?.engine?.name || ''),
        storageMode: String(status?.storage?.effective || ''),
      },
      stats,
      sessions,
    };
  } catch (err) {
    return {
      online: false,
      proxyUrl: `${biliBase}/__bili/`,
      error: err?.message || 'Proxy unreachable',
      status: null,
      stats: {
        totalCount: 0,
        realCount: 0,
        internalCount: 0,
        totalBlocks: 0,
        totalSaved: 0,
        avgCachePct: null,
      },
      sessions: [],
    };
  }
}
