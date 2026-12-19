#!/usr/bin/env node
/**
 * Cairn — One-Command Interactive Setup Wizard
 * Usage: npm run setup
 *
 * Installs dependencies if missing, asks 3 focused questions to figure out
 * whether you want Personal (1 person, many agents) or Team/Company shared
 * memory, writes a git-ignored MCP config snippet (.cairn-mcp-config.json),
 * and prints the exact command to connect your AI agents.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { execSync } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';

const ROOT = process.cwd();
const IS_DRY_RUN = process.argv.includes('--dry-run');
const OUTPUT_FILE = path.join(ROOT, '.cairn-mcp-config.json');

const AGENT_CHOICES = {
  '1': { id: 'claude', name: 'Claude Code', transport: 'stdio' },
  '2': { id: 'cursor', name: 'Cursor / Windsurf', transport: 'stdio' },
  '3': { id: 'vscode', name: 'VS Code / Generic STDIO', transport: 'stdio' },
  '4': { id: 'http', name: 'Streamable HTTP (/mcp)', transport: 'http' },
};

function buildConfig({ mode, agentId, storage, serverUrl }) {
  const userId = mode === 'team' ? 'user_marcus' : 'user_elena';
  const defaultAgentId =
    mode === 'team'
      ? agentId === 'claude'
        ? 'agent_claude_marcus'
        : 'agent_codex_priya'
      : 'agent_astra';

  const env = {
    CAIRN_USER_ID: userId,
    CAIRN_AGENT_ID: defaultAgentId,
    ...(storage === 'local' ? { CAIRN_MODE: 'local' } : {}),
  };

  if (agentId === 'http') {
    return {
      mcpServers: {
        cairn: {
          url: `${serverUrl.replace(/\/$/, '')}/mcp`,
          headers: {
            'X-Cairn-User-Id': userId,
            'X-Cairn-Agent-Id': defaultAgentId,
          },
        },
      },
    };
  }

  return {
    mcpServers: {
      cairn: {
        command: 'npm',
        args: ['run', 'mcp:stdio'],
        cwd: ROOT,
        env,
      },
    },
  };
}

async function main() {
  console.log('\n  Cairn — Interactive Setup\n');

  if (!fs.existsSync(path.join(ROOT, 'node_modules')) && !IS_DRY_RUN) {
    console.log('  Installing dependencies first...');
    execSync('npm install', { stdio: 'inherit', cwd: ROOT });
    console.log('');
  }

  if (IS_DRY_RUN) {
    const sample = buildConfig({
      mode: 'personal',
      agentId: 'claude',
      storage: 'local',
      serverUrl: 'http://localhost:3000',
    });
    console.log('  Dry run OK. Sample generated config:\n');
    console.log(JSON.stringify(sample, null, 2));
    return;
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.log('  1) Who is connecting to this memory?');
    console.log('     [1] Personal — 1 person, many AI agents (private device memory)');
    console.log('     [2] Team / Company — many people, 1 shared workspace database');
    const modeAns = (await rl.question('     Choose [1/2] (default 1): ')).trim();
    const mode = modeAns === '2' ? 'team' : 'personal';

    console.log('\n  2) Which AI agent / client are you connecting?');
    console.log('     [1] Claude Code (STDIO)');
    console.log('     [2] Cursor / Windsurf (STDIO)');
    console.log('     [3] VS Code / Generic MCP (STDIO)');
    console.log('     [4] Streamable HTTP Gateway (http://localhost:3000/mcp)');
    const agentAns = (await rl.question('     Choose [1-4] (default 1): ')).trim();
    const chosenAgent = AGENT_CHOICES[agentAns] || AGENT_CHOICES['1'];

    console.log('\n  3) Where should memory be stored?');
    console.log('     [1] This device only (~/.cairn, zero API keys)');
    console.log('     [2] Team / hosted server URL');
    const storeAns = (await rl.question('     Choose [1/2] (default 1): ')).trim();
    const storage = storeAns === '2' ? 'remote' : 'local';

    let serverUrl = 'http://localhost:3000';
    if (storage === 'remote' || chosenAgent.id === 'http') {
      const urlAns = (await rl.question('     Server URL (default http://localhost:3000): ')).trim();
      if (urlAns) serverUrl = urlAns;
    }

    const config = buildConfig({
      mode,
      agentId: chosenAgent.id,
      storage,
      serverUrl,
    });

    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(config, null, 2) + '\n', 'utf-8');

    console.log('\n  ✓ Saved ready-to-paste MCP config to .cairn-mcp-config.json (git-ignored)');
    console.log(`  ✓ Mode: ${mode === 'personal' ? 'Personal (1 person · many agents)' : 'Team / Company (shared workspace)'}`);
    console.log(`  ✓ Client: ${chosenAgent.name}\n`);
    console.log(JSON.stringify(config, null, 2));
    console.log('\n  Next steps:');
    console.log('    • Start the dashboard & /mcp server:  npm run dev');
    console.log('    • Or run standalone STDIO MCP server: npm run mcp:stdio');
    if (mode === 'team' && storage === 'remote') {
      console.log('    • Optional Postgres RLS schema:       migrations/001_initial_schema.sql');
    }
    console.log('');
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('\n  Setup failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
