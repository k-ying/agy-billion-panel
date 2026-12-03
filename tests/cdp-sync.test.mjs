import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { buildTargetEvalScript, HOOK_VERSION } from '../sidecars/panel/src/cdp-sync.mjs';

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
