export type SetupMode = 'personal' | 'team';
export type AgentClient = 'claude' | 'cursor' | 'vscode' | 'http';
export type StorageTarget = 'local' | 'server';

export interface McpSetupOptions {
  mode: SetupMode;
  client: AgentClient;
  storage: StorageTarget;
  serverUrl?: string;
}

export const CLIENT_LABELS: Record<AgentClient, { label: string; configPath: string }> = {
  claude: { label: 'Claude Code', configPath: '~/.claude.json' },
  cursor: { label: 'Cursor', configPath: '.cursor/mcp.json' },
  vscode: { label: 'VS Code / Generic', configPath: '.vscode/mcp.json' },
  http: { label: 'HTTP / Custom', configPath: 'POST /mcp' },
};

export function generateMcpConfig({
  mode,
  client,
  storage,
  serverUrl = 'http://localhost:3000',
}: McpSetupOptions): string {
  const userId = mode === 'team' ? 'user_marcus' : 'user_elena';
  const agentId =
    mode === 'team'
      ? client === 'claude'
        ? 'agent_claude_marcus'
        : 'agent_codex_priya'
      : 'agent_astra';

  if (client === 'http' || storage === 'server') {
    const cleanUrl = serverUrl.replace(/\/$/, '');
    return JSON.stringify(
      {
        mcpServers: {
          cairn: {
            url: `${cleanUrl}/mcp`,
            headers: {
              'X-Cairn-User-Id': userId,
              'X-Cairn-Agent-Id': agentId,
            },
          },
        },
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      mcpServers: {
        cairn: {
          command: 'npm',
          args: ['run', 'mcp:stdio'],
          env: {
            CAIRN_USER_ID: userId,
            CAIRN_AGENT_ID: agentId,
          },
        },
      },
    },
    null,
    2,
  );
}

export function getRecommendedCommand(opts: McpSetupOptions): string {
  if (opts.client === 'http' || opts.storage === 'server') {
    return 'npm run setup && npm run dev';
  }
  return 'npm run setup && npm run mcp:stdio';
}
