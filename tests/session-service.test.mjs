import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchBiliOverview, summarizeSessions } from '../sidecars/panel/src/session-service.mjs';

test('summarizeSessions separates real conversations from pfa-* internal classifications', () => {
  const raw = [
    {
      id: 'pfa-1',
      title: 'Classify command A',
      requests: 1,
      contextTokens: 6400,
      contextWindow: 512000,
      tokensSaved: 0,
      blocks: 0,
      cacheHitPct: 0,
      lastSeen: '2026-12-03T10:00:05Z',
    },
    {
      id: 'conv-abc',
      title: 'Real coding session',
      requests: 20,
      contextTokens: 165000,
      contextWindow: 512000,
      tokensSaved: 180500,
      blocks: 2,
      cacheHitPct: 93,
      lastSeen: '2026-12-03T10:00:02Z',
    },
    {
      id: 'pfa-2',
      title: 'Classify command B',
      requests: 2,
      contextTokens: 6500,
      contextWindow: 512000,
      tokensSaved: 0,
      blocks: 0,
      cacheHitPct: 10,
      lastSeen: '2026-12-03T10:00:06Z',
    },
  ];

  const { sessions, stats } = summarizeSessions(raw);
  assert.equal(stats.totalCount, 3);
  assert.equal(stats.realCount, 1);
  assert.equal(stats.internalCount, 2);
  assert.equal(stats.totalBlocks, 2);
  assert.equal(stats.totalSaved, 180500);
  // avgCachePct should use real sessions when available (ignoring pfa-*)
  assert.equal(stats.avgCachePct, 93);
  assert.equal(sessions[0].id, 'conv-abc');
  assert.equal(sessions[0].isInternal, false);
  assert.equal(sessions[1].isInternal, true);
});

test('fetchBiliOverview handles offline proxy gracefully', async () => {
  const res = await fetchBiliOverview('http://127.0.0.1:18789', {
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });

  assert.equal(res.online, false);
  assert.equal(res.error, 'ECONNREFUSED');
  assert.deepEqual(res.sessions, []);
});
