/**
 * Standalone STDIO transport for Cairn MCP Server.
 * Run locally with: npm run mcp:stdio
 * Configure actor identity via CAIRN_USER_ID and CAIRN_AGENT_ID environment variables.
 */
import readline from 'node:readline';
import { loadDatabase, saveDatabase } from '../engine/store';
import { AmfService } from '../engine/service';
import { handleMcpRequest, type JsonRpcRequest } from './handler';

const db = loadDatabase();
const service = new AmfService(db, saveDatabase);

const actor = {
  userId: process.env.CAIRN_USER_ID || process.env.AMF_USER_ID || 'user_elena',
  agentId: process.env.CAIRN_AGENT_ID || process.env.AMF_AGENT_ID || 'agent_astra',
};

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest;
    const response = handleMcpRequest(service, actor, req);
    if (response) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  } catch (err) {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
      })}\n`,
    );
  }
});
