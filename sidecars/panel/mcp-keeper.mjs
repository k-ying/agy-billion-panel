import { PLUGIN_ID, PLUGIN_VERSION } from './src/config.mjs';
import { startCdpSync } from './src/cdp-sync.mjs';

const SUPPORTED_MCP_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);
const DEFAULT_MCP_VERSION = '2025-03-26';

function handleRpc(msg) {
  if (!msg || typeof msg !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(msg, 'id') || msg.id === undefined) return null;

  const { id, method } = msg;
  if (method === 'initialize') {
    const requested = String(msg.params?.protocolVersion || '').trim();
    const protocolVersion = SUPPORTED_MCP_VERSIONS.has(requested) ? requested : DEFAULT_MCP_VERSION;
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: {
          name: `${PLUGIN_ID}-keeper`,
          version: PLUGIN_VERSION,
        },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: [] } };
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [] } };
  if (method === 'resources/templates/list') return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
  if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: [] } };
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${String(method || '')}` },
  };
}

const cdpSync = startCdpSync();
let buffer = '';

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const req = JSON.parse(trimmed);
      const resp = handleRpc(req);
      if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
    } catch {
      // ignore malformed JSON-RPC frame
    }
  }
});

let exiting = false;
function shutdown() {
  if (exiting) return;
  exiting = true;
  cdpSync.stop();
  process.exit(0);
}

process.stdin.once('end', shutdown);
process.stdin.once('close', shutdown);
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
