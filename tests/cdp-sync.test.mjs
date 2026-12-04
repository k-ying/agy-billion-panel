import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  buildTargetEvalScript,
  HOOK_VERSION,
  isMainPageUrl,
  parseDevToolsActivePortText,
  probeDevToolsPort,
  readCdpPortCandidates,
} from '../sidecars/panel/src/cdp-sync.mjs';

function createMainSandbox() {
  const origAnalyze = (trajObj, opts) => ({
    cascadeId: opts?.cascadeId || 'conv-1',
    maxContextTokens: 512000,
    contextUsed: 410000,
    contextRemaining: 102000,
    contextPct: 80.1,
    contextRemainingPct: 19.9,
    sysTokens: 30000,
    toolsTokens: 20000,
    msgTokens: 360000,
    userMsgTokens: 100000,
    botMsgTokens: 100000,
    toolIoTokens: 160000,
  });

  const delivered = [];
  const origDeliver = (responses) => {
    delivered.push(responses);
    return responses;
  };

  const origFetch = async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'content-type': 'application/json' }),
    clone() {
      return {
        json: async () => ({
          activeCascadeId: 'conv-1',
          conversations: [{ cascadeId: 'conv-1', contextUsedPct: 80.1 }],
          activeConversation: {
            cascadeId: 'conv-1',
            context: {
              totalTokens: 410000,
              limitTokens: 512000,
              usedPct: 80.1,
              systemToolsTokens: 20000,
              messagesTokens: 390000,
            },
            agents: [
              {
                cascadeId: 'conv-1',
                context: { totalTokens: 410000, limitTokens: 512000, usedPct: 80.1 },
              },
            ],
          },
        }),
      };
    },
  });

  const win = {
    fetch: origFetch,
    __AGUsageMonitorOverlay: { deliverRpc: origDeliver },
    __AGUsageMonitorBridge: {},
  };

  const sandbox = {
    window: win,
    Headers,
    Response,
    __agCsUsageCore: { analyzeActiveConversation: origAnalyze },
    delivered,
    origAnalyze,
    origDeliver,
    origFetch,
  };
  sandbox.globalThis = sandbox;
  return vm.createContext(sandbox);
}

test('buildTargetEvalScript does not wrap disabled plugins and cleanly unwraps when toggled off', async () => {
  const ctx = createMainSandbox();
  const sessions = {
    'conv-1': {
      id: 'conv-1',
      contextTokens: 153600,
      contextWindow: 512000,
      tokensSaved: 180500,
      blocks: 1,
    },
  };

  // 1. Both disabled: neither plugin should be wrapped
  const resOff = vm.runInContext(
    buildTargetEvalScript(sessions, 'main', {
      enableClaudeStudio: false,
      enableUsageMonitor: false,
    }),
    ctx
  );
  assert.deepEqual({ ...resOff }, { studioHooked: false, monitorHooked: false });
  assert.equal(ctx.__agCsUsageCore.analyzeActiveConversation, ctx.origAnalyze);
  assert.equal(ctx.window.fetch, ctx.origFetch);
  assert.equal(ctx.window.__AGUsageMonitorOverlay.deliverRpc, ctx.origDeliver);

  // 2. Enable Claude Studio ONLY -> Claude Studio wrapped & rewrites, Usage Monitor untouched
  const resCsOnly = vm.runInContext(
    buildTargetEvalScript(sessions, 'main', {
      enableClaudeStudio: true,
      enableUsageMonitor: false,
    }),
    ctx
  );
  assert.equal(resCsOnly.studioHooked, true);
  assert.equal(resCsOnly.monitorHooked, false);
  assert.equal(ctx.__agCsUsageCore.__biliHookVer, HOOK_VERSION);
  assert.equal(ctx.window.fetch, ctx.origFetch);

  const csOut = ctx.__agCsUsageCore.analyzeActiveConversation({}, { cascadeId: 'conv-1' });
  assert.equal(csOut.contextUsed, 153600);
  assert.equal(Math.round(csOut.contextPct), 30);
  assert.equal(csOut.__biliSynced, true);

  // 3. Enable Usage Monitor too -> both wrapped and rewriting telemetry
  const resBoth = vm.runInContext(
    buildTargetEvalScript(sessions, 'main', {
      enableClaudeStudio: true,
      enableUsageMonitor: true,
    }),
    ctx
  );
  assert.equal(resBoth.studioHooked, true);
  assert.equal(resBoth.monitorHooked, true);

  const fetchRes = await ctx.window.fetch('/api/telemetry');
  const fetchJson = await fetchRes.json();
  assert.equal(fetchJson.conversations[0].contextUsedPct, 30);
  assert.equal(fetchJson.activeConversation.context.totalTokens, 153600);
  assert.equal(fetchJson.activeConversation.agents[0].context.usedPct, 30);

  // 4. Turn BOTH off -> both wrappers must cleanly restore original functions!
  const resUnwrap = vm.runInContext(
    buildTargetEvalScript(sessions, 'main', {
      enableClaudeStudio: false,
      enableUsageMonitor: false,
    }),
    ctx
  );
  assert.deepEqual({ ...resUnwrap }, { studioHooked: false, monitorHooked: false });
  assert.equal(ctx.__agCsUsageCore.__biliPatched, false);

  const restoredCs = ctx.__agCsUsageCore.analyzeActiveConversation({}, { cascadeId: 'conv-1' });
  assert.equal(restoredCs.contextUsed, 410000);
  assert.equal(restoredCs.__biliSynced, undefined);
});

test('buildTargetEvalScript wraps and unwraps usage-monitor sidecar iframe fetch', async () => {
  const origSidecarFetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({
      activeCascadeId: 'conv-1',
      activeConversation: {
        cascadeId: 'conv-1',
        context: { totalTokens: 410000, limitTokens: 512000, usedPct: 80.1 },
      },
    }),
  });
  const ctx = vm.createContext({
    window: { sidecar: { fetch: origSidecarFetch } },
    Headers,
  });
  ctx.globalThis = ctx;

  const sessions = {
    'conv-1': { id: 'conv-1', contextTokens: 128000, contextWindow: 512000, tokensSaved: 90000, blocks: 1 },
  };

  const onRes = vm.runInContext(
    buildTargetEvalScript(sessions, 'um_iframe', { enableUsageMonitor: true }),
    ctx
  );
  assert.equal(onRes.monitorHooked, true);

  const patchedResp = await ctx.window.sidecar.fetch('/api/telemetry');
  const patchedData = await patchedResp.json();
  assert.equal(patchedData.activeConversation.context.totalTokens, 128000);
  assert.equal(patchedData.activeConversation.context.usedPct, 25);

  const offRes = vm.runInContext(
    buildTargetEvalScript(sessions, 'um_iframe', { enableUsageMonitor: false }),
    ctx
  );
  assert.equal(offRes.monitorHooked, false);
  const rawResp = await ctx.window.sidecar.fetch('/api/telemetry');
  const rawData = await rawResp.json();
  assert.equal(rawData.activeConversation.context.totalTokens, 410000);
});

test('Claude Studio patch scales chatMsgTokens, toolResultsTokens, topSteps, and toolBreakdown coherently', () => {
  const origAnalyze = () => ({
    cascadeId: 'conv-detail',
    maxContextTokens: 512000,
    contextUsed: 1006800,
    contextRemaining: 0,
    contextPct: 100,
    contextRemainingPct: 0,
    sysTokens: 12000,
    toolsTokens: 9600,
    msgTokens: 985200,
    chatMsgTokens: 436500,
    toolResultsTokens: 548700,
    userMsgTokens: 36500,
    botMsgTokens: 400000,
    toolIoTokens: 548700,
    overheadTokens: 0,
    msgChildren: [
      { name: '1: run_command', label: 'run_command', tokens: 300000 },
      { name: '2: read_file', label: 'read_file', tokens: 248700 },
    ],
    topSteps: [
      { name: '1: run_command', label: 'run_command', tokens: 300000 },
      { name: '2: read_file', label: 'read_file', tokens: 248700 },
    ],
    toolBreakdown: [
      { name: 'run_command', count: 12, tokens: 300000 },
      { name: 'read_file', count: 8, tokens: 248700 },
    ],
  });

  const sandbox = {
    window: { fetch: async () => ({}) },
    Headers,
    Response,
    __agCsUsageCore: { analyzeActiveConversation: origAnalyze },
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const sessions = {
    'conv-detail': {
      id: 'conv-detail',
      contextTokens: 102900,
      contextWindow: 512000,
      tokensSaved: 800000,
      blocks: 6,
    },
  };

  const res = vm.runInContext(
    buildTargetEvalScript(sessions, 'main', {
      enableClaudeStudio: true,
      enableUsageMonitor: false,
    }),
    ctx
  );
  assert.equal(res.studioHooked, true);

  const out = ctx.__agCsUsageCore.analyzeActiveConversation({}, { cascadeId: 'conv-detail' });
  assert.equal(out.contextUsed, 102900);
  assert.equal(out.contextRemaining, 409100);
  assert.equal(out.sysTokens, 12000);
  assert.equal(out.toolsTokens, 9600);
  assert.equal(out.msgTokens, 81300);
  assert.equal(out.chatMsgTokens + out.toolResultsTokens, 81300);
  assert.equal(out.toolResultsTokens, out.toolIoTokens);
  assert.equal(
    out.sysTokens + out.toolsTokens + out.chatMsgTokens + out.toolResultsTokens + out.overheadTokens,
    out.contextUsed
  );
  // Proportions preserved: toolResultsTokens (~45.3K) > chatMsgTokens (~36.0K), both far below 102.9K
  assert.ok(out.chatMsgTokens > 30000 && out.chatMsgTokens < 42000);
  assert.ok(out.toolResultsTokens > 40000 && out.toolResultsTokens < 50000);
  assert.ok(out.topSteps[0].tokens < 30000);
  assert.ok(out.toolBreakdown[0].tokens < 30000);
});

test('DevTools port discovery validates browserWsPath, caches stale ports, and matches extended URLs', async () => {
  const parsed = parseDevToolsActivePortText('54321\r\n/devtools/browser/abc-123\r\n');
  assert.deepEqual(parsed, { port: 54321, browserWsPath: '/devtools/browser/abc-123' });
  assert.equal(parseDevToolsActivePortText('not-a-port'), null);

  assert.equal(isMainPageUrl('vscode-file://vscode-app/index.html'), true);
  assert.equal(isMainPageUrl('file:///C:/Users/alice/index.html'), true);
  assert.equal(isMainPageUrl('http://localhost:51234/index.html'), true);
  assert.equal(isMainPageUrl('https://[::1]:51234/index.html'), true);
  assert.equal(isMainPageUrl('https://example.com/'), false);

  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-cdp-probe-'));
  try {
    const staleFile = join(dir, 'DevToolsActivePort-stale');
    const liveFile = join(dir, 'DevToolsActivePort-live');
    writeFileSync(staleFile, '51111\n/devtools/browser/old-id\n');
    writeFileSync(liveFile, '52222\n/devtools/browser/live-id\n');

    const candidates = readCdpPortCandidates([staleFile, liveFile], { env: { AG_CDP_PORT: '50000' } });
    assert.deepEqual(
      candidates.map((c) => c.port),
      [50000, 51111, 52222]
    );

    const calls = [];
    const staleCache = new Map();
    const mockFetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes(':51111/')) {
        // Stale port returns mismatched browser ID
        return { ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:51111/devtools/browser/different-id' }) };
      }
      if (String(url).includes(':52222/')) {
        return { ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:52222/devtools/browser/live-id' }) };
      }
      throw new Error('ECONNREFUSED');
    };

    const t0 = 1_000_000;
    const found1 = await probeDevToolsPort({
      candidates: [staleFile, liveFile],
      env: {},
      fetchImpl: mockFetch,
      staleCache,
      now: t0,
    });
    assert.equal(found1, 52222);
    assert.equal(calls.length, 2);

    // Second probe within 15s TTL skips stale port 51111 via negative cache!
    const found2 = await probeDevToolsPort({
      candidates: [staleFile, liveFile],
      env: {},
      fetchImpl: mockFetch,
      staleCache,
      now: t0 + 3000,
    });
    assert.equal(found2, 52222);
    assert.equal(calls.length, 3);
    assert.match(calls[2], /:52222\//);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
