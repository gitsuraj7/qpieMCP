import { useEffect, useState } from 'react';
import { Cloud, Copy, Download, Play, Plus, RefreshCw, Shield, Upload } from 'lucide-react';
import type { ActorIdentity, Agent, User } from '../engine/types';
import { amfApi, type WorkspaceSnapshot } from '../lib/api';

interface McpSecurityViewProps {
  actor: ActorIdentity;
  snapshot: WorkspaceSnapshot;
  users: User[];
  agents: Agent[];
  onRefresh: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

const buildPresets = (namespaceId: string) => [
  { label: 'initialize', method: 'initialize', params: {} },
  { label: 'tools/list', method: 'tools/list', params: {} },
  { label: 'resources/list', method: 'resources/list', params: {} },
  { label: 'prompts/list', method: 'prompts/list', params: {} },
  {
    label: 'memory_search',
    method: 'tools/call',
    params: { name: 'memory_search', arguments: { namespace_id: namespaceId, query: 'Auth' } },
  },
  {
    label: 'memory_get_context',
    method: 'tools/call',
    params: { name: 'memory_get_context', arguments: { namespace_id: namespaceId, task_query: 'Review active decisions', token_budget: 300 } },
  },
];

export function McpSecurityView({
  actor,
  snapshot,
  users,
  agents,
  onRefresh,
  onNotice,
}: McpSecurityViewProps) {
  const [subTab, setSubTab] = useState<'inspector' | 'sync' | 'agents' | 'audit' | 'schema'>('inspector');
  const [method, setMethod] = useState('tools/list');
  const [paramsText, setParamsText] = useState('{}');
  const [responseText, setResponseText] = useState('');
  const [sending, setSending] = useState(false);

  const [schemaSql, setSchemaSql] = useState('');
  const [syncSql, setSyncSql] = useState('');
  const [syncStatus, setSyncStatus] = useState<{
    configured: boolean;
    mode: 'device_local' | 'supabase_team';
    projectHost: string | null;
    table: string;
    lastSyncedAt: string | null;
    lastSyncedNamespaceId: string | null;
  } | null>(null);
  const [syncBusy, setSyncBusy] = useState<'status' | 'push' | 'pull' | null>(null);
  const [geniffyPreview, setGeniffyPreview] = useState('');
  const [geniffyBusy, setGeniffyBusy] = useState(false);

  const [showRegister, setShowRegister] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [agentProvider, setAgentProvider] = useState('Anthropic');
  const [agentTransport, setAgentTransport] = useState<'stdio' | 'streamable_http'>('streamable_http');

  const userName = (id: string) => users.find((u) => u.id === id)?.displayName ?? id;
  const resolveAgentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const mcpPresets = buildPresets(snapshot.namespace.id);

  function copyWithFeedback(text: string, label: string) {
    if (!navigator.clipboard) {
      onNotice('Clipboard unavailable in this browser context.', 'error');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => onNotice(`Copied ${label}.`),
      () => onNotice('Clipboard permission denied.', 'error'),
    );
  }

  useEffect(() => {
    if (subTab === 'schema' && !schemaSql) {
      amfApi.getSchemaSql().then(setSchemaSql).catch(() => setSchemaSql('-- Failed to load schema.'));
    }
    if (subTab === 'sync') {
      void refreshSyncStatus();
      if (!syncSql) {
        amfApi.getSyncSchemaSql().then(setSyncSql).catch(() => setSyncSql('-- Failed to load sync migration.'));
      }
    }
  }, [subTab, schemaSql, syncSql]);

  async function refreshSyncStatus() {
    setSyncBusy('status');
    try {
      const next = await amfApi.getSyncStatus();
      setSyncStatus(next);
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleSyncPush() {
    setSyncBusy('push');
    try {
      await amfApi.pushTeamSync(actor, snapshot.namespace.id);
      onNotice(`Pushed "${snapshot.namespace.name}" snapshot to Supabase team sync.`);
      await refreshSyncStatus();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sync push failed.', 'error');
      setSyncBusy(null);
    }
  }

  async function handleSyncPull() {
    setSyncBusy('pull');
    try {
      const res = await amfApi.pullTeamSync(actor, snapshot.namespace.id);
      if (res.snapshot) {
        onNotice(`Pulled latest "${snapshot.namespace.name}" snapshot (${new Date(res.snapshot.updatedAt).toLocaleTimeString()}).`);
        onRefresh();
      } else {
        onNotice(`No remote snapshot found yet for "${snapshot.namespace.name}".`);
      }
      await refreshSyncStatus();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sync pull failed.', 'error');
      setSyncBusy(null);
    }
  }

  async function runMcpRequest(nextMethod = method, nextParamsText = paramsText) {
    setSending(true);
    try {
      const parsedParams = nextParamsText.trim() ? JSON.parse(nextParamsText) : undefined;
      const res = await amfApi.callMcp(actor, {
        jsonrpc: '2.0',
        id: Math.floor(Math.random() * 9000) + 100,
        method: nextMethod,
        params: parsedParams,
      });
      setResponseText(JSON.stringify(res, null, 2));
    } catch (err) {
      setResponseText(JSON.stringify({ error: err instanceof Error ? err.message : 'Request error' }, null, 2));
    } finally {
      setSending(false);
    }
  }

  async function handleRegisterAgent(e: React.FormEvent) {
    e.preventDefault();
    try {
      await amfApi.registerAgent(actor, {
        name: agentName,
        provider: agentProvider,
        capabilities: ['coding', 'review', 'handoff'],
        transport: agentTransport,
        namespaceIds: [snapshot.namespace.id],
      });
      onNotice(`Registered agent "${agentName}".`);
      setAgentName('');
      setShowRegister(false);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not register agent.', 'error');
    }
  }

  async function handleToggleRevoke(agent: Agent) {
    const nextStatus = agent.status === 'revoked' ? 'active' : 'revoked';
    try {
      await amfApi.setAgentStatus(actor, agent.id, nextStatus);
      onNotice(`${agent.name} set to ${nextStatus}.`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Action denied.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">MCP Gateway &amp; Security</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Live Streamable HTTP endpoint (<span className="font-mono text-xs text-zinc-200">/mcp</span>), STDIO adapter (<span className="font-mono text-xs text-zinc-200">npm run mcp:stdio</span>), agent revocation, and PostgreSQL RLS schema.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.04] p-1 overflow-x-auto max-w-full shrink-0 touch-pan-x">
          {[
            { id: 'inspector', label: 'MCP Inspector' },
            { id: 'sync', label: 'Team Sync' },
            { id: 'agents', label: 'Agents' },
            { id: 'audit', label: 'Audit Log' },
            { id: 'schema', label: 'SQL Schema' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as 'inspector' | 'sync' | 'agents' | 'audit' | 'schema')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'inspector' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="amf-card rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-white">JSON-RPC 2.0 Request (POST /mcp)</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Authenticated as {userName(actor.userId)} · {resolveAgentName(actor.agentId)}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {mcpPresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const nextParams = JSON.stringify(preset.params, null, 2);
                    setMethod(preset.method);
                    setParamsText(nextParams);
                    void runMcpRequest(preset.method, nextParams);
                  }}
                  className="rounded-lg border border-white/[0.09] bg-[#16161A] px-2.5 py-1 font-mono text-[11px] text-zinc-300 hover:border-white/[0.25] hover:bg-[#1E1E24] hover:text-white transition-colors whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="mcp-method" className="block text-xs font-medium text-zinc-400">Method</label>
              <input id="mcp-method" value={method} onChange={(e) => setMethod(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-xs" />
            </div>
            <div>
              <label htmlFor="mcp-params" className="block text-xs font-medium text-zinc-400">Params (JSON)</label>
              <textarea id="mcp-params" rows={7} value={paramsText} onChange={(e) => setParamsText(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl p-3 font-mono text-xs" />
            </div>
            <button
              type="button"
              disabled={sending}
              onClick={() => void runMcpRequest()}
              className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {sending ? 'Sending…' : 'Send MCP Call'}
            </button>
          </div>

          <div className="amf-card rounded-2xl p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-white">Response</h2>
              {responseText && (
                <button
                  type="button"
                  onClick={() => copyWithFeedback(responseText, 'MCP JSON response')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C7BAD4] hover:text-white whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </button>
              )}
            </div>
            <pre className="flex-1 min-h-[300px] max-h-[480px] overflow-auto whitespace-pre rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-4 font-mono text-xs leading-relaxed text-zinc-200">
              {responseText || '// Click a preset or Send MCP Call to invoke the live /mcp endpoint.'}
            </pre>
          </div>
        </div>
      )}

      {subTab === 'sync' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="amf-card lg:col-span-7 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-[#C7BAD4]" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-white">Optional Supabase Team Sync</h2>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    Keep personal memories strictly on this device while syncing shared project, team, and organization namespaces through server-side <span className="font-mono text-zinc-200">/api/sync/*</span> routes.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={syncBusy !== null}
                  onClick={() => void refreshSyncStatus()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.09] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncBusy === 'status' ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-white/[0.07] bg-[#0B0B0D] px-3.5 py-3">
                  <p className="font-mono text-[10px] text-zinc-500">MODE</p>
                  <p className="mt-1 font-medium text-white">
                    {syncStatus?.configured ? 'Supabase Team Sync' : 'Device-local only'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#0B0B0D] px-3.5 py-3">
                  <p className="font-mono text-[10px] text-zinc-500">ACTIVE SCOPE</p>
                  <p className="mt-1 font-medium text-white truncate">
                    {snapshot.namespace.scopeType === 'personal' ? 'Personal (blocked)' : snapshot.namespace.scopeType}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#0B0B0D] px-3.5 py-3">
                  <p className="font-mono text-[10px] text-zinc-500">SYNC TABLE</p>
                  <p className="mt-1 font-mono text-[11px] text-zinc-200 truncate">
                    {syncStatus?.table ?? 'cairn_workspace_snapshots'}
                  </p>
                </div>
              </div>

              {snapshot.namespace.scopeType === 'personal' ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.10] bg-[#141418] p-3.5 text-xs text-zinc-300">
                  <Shield className="h-4 w-4 shrink-0 text-[#C7BAD4] mt-0.5" aria-hidden="true" />
                  <span>
                    Personal namespaces stay strictly local and are blocked from team sync (403 enforced on both client and server). Switch to a project, team, or org namespace to push or pull shared snapshots.
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!syncStatus?.configured || syncBusy !== null}
                    onClick={() => void handleSyncPush()}
                    className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    {syncBusy === 'push' ? 'Pushing…' : 'Push Namespace'}
                  </button>
                  <button
                    type="button"
                    disabled={!syncStatus?.configured || syncBusy !== null}
                    onClick={() => void handleSyncPull()}
                    className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.05] px-5 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.10] hover:text-white disabled:opacity-45 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {syncBusy === 'pull' ? 'Pulling…' : 'Pull Latest'}
                  </button>
                  {syncStatus?.lastSyncedAt && (
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      Last sync {new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              )}

              {!syncStatus?.configured && (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  No credentials are entered in the UI. To turn on team sync for your self-hosted server, set <span className="font-mono text-zinc-300">SUPABASE_URL</span> and <span className="font-mono text-zinc-300">SUPABASE_SERVICE_ROLE_KEY</span> in your server <span className="font-mono text-zinc-300">.env</span> file and restart.
                </p>
              )}
            </section>

            <section className="amf-card lg:col-span-5 rounded-2xl p-5 sm:p-6 space-y-3 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Server .env Snippet</h3>
                <button
                  type="button"
                  onClick={() =>
                    copyWithFeedback(
                      'SUPABASE_URL=https://YOUR_PROJECT.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY\nCAIRN_SYNC_TABLE=cairn_workspace_snapshots',
                      'Supabase .env snippet',
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C7BAD4] hover:text-white whitespace-nowrap shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </button>
              </div>
              <pre className="overflow-x-auto whitespace-pre rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300">{`SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
CAIRN_SYNC_TABLE=cairn_workspace_snapshots`}</pre>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Keep keys strictly inside your server environment — never commit <span className="font-mono text-zinc-300">.env</span> to GitHub.
              </p>
            </section>
          </div>

          <section className="amf-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Geniffy CLI Bridge (geniffy-cli v0.2.1)</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Wire Geniffy across Cursor, OpenCode, Windsurf, and Gemini CLI with <span className="font-mono text-zinc-200">npx geniffy-cli setup</span>, or mirror secret-redacted shared memories via <span className="font-mono text-zinc-200">/api/geniffy/*</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyWithFeedback('npx geniffy-cli setup', 'Geniffy setup command')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy npx geniffy-cli setup
                </button>
                <button
                  type="button"
                  disabled={geniffyBusy}
                  onClick={async () => {
                    setGeniffyBusy(true);
                    try {
                      const res = await fetch('/api/geniffy/setup-preview');
                      const data = (await res.json()) as { preview?: string; message?: string };
                      setGeniffyPreview(data.preview || data.message || 'Geniffy CLI preview unavailable in static mode.');
                    } catch {
                      setGeniffyPreview('Run "npx geniffy-cli setup --dry-run" locally when using static hosting.');
                    } finally {
                      setGeniffyBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  {geniffyBusy ? 'Checking…' : 'Preview AI Clients'}
                </button>
                <button
                  type="button"
                  disabled={geniffyBusy || snapshot.namespace.scopeType === 'personal'}
                  onClick={async () => {
                    setGeniffyBusy(true);
                    try {
                      const res = await fetch(`/api/geniffy/sync/${encodeURIComponent(snapshot.namespace.id)}`, {
                        method: 'POST',
                        headers: { 'X-AMF-User-Id': actor.userId, 'X-AMF-Agent-Id': actor.agentId },
                      });
                      const data = (await res.json()) as { pushed?: number; skippedPrivate?: number; message?: string };
                      if (!res.ok) throw new Error(data.message || 'Geniffy sync failed');
                      onNotice(`Synced ${data.pushed ?? 0} shared memories to Geniffy (${data.skippedPrivate ?? 0} private skipped).`);
                    } catch (err) {
                      onNotice(err instanceof Error ? err.message : 'Run locally with GENIFFY_API_KEY or geniffy login.', 'error');
                    } finally {
                      setGeniffyBusy(false);
                    }
                  }}
                  className="amf-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
                >
                  Sync to Geniffy
                </button>
              </div>
            </div>
            {geniffyPreview && (
              <pre className="overflow-x-auto whitespace-pre rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                {geniffyPreview}
              </pre>
            )}
          </section>

          <section className="amf-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">migrations/002_team_sync_snapshots.sql</h3>
                <p className="text-xs text-zinc-400">Lightweight snapshot sync table with RLS denying public anonymous reads.</p>
              </div>
              <button
                type="button"
                onClick={() => copyWithFeedback(syncSql, 'team sync SQL migration')}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy SQL
              </button>
            </div>
            <pre className="max-h-[320px] overflow-auto whitespace-pre rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-4 font-mono text-xs leading-relaxed text-zinc-200">
              {syncSql || 'Loading sync migration SQL…'}
            </pre>
          </section>
        </div>
      )}

      {subTab === 'agents' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowRegister((v) => !v)}
              className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Register Agent
            </button>
          </div>

          {showRegister && (
            <form onSubmit={handleRegisterAgent} className="amf-card rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="ag-name" className="block text-xs font-medium text-zinc-400">Agent Name</label>
                <input id="ag-name" required value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder="e.g. Gemini Reviewer" className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ag-prov" className="block text-xs font-medium text-zinc-400">Provider</label>
                <input id="ag-prov" required value={agentProvider} onChange={(e) => setAgentProvider(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ag-trans" className="block text-xs font-medium text-zinc-400">Transport</label>
                <select id="ag-trans" value={agentTransport} onChange={(e) => setAgentTransport(e.target.value as 'stdio' | 'streamable_http')} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  <option value="streamable_http">Streamable HTTP</option>
                  <option value="stdio">STDIO</option>
                </select>
              </div>
              <button type="submit" className="rounded-full border border-white/[0.14] bg-white/[0.08] px-4 py-2 text-sm font-medium text-white hover:bg-white/[0.14] transition-colors whitespace-nowrap">
                Save Agent
              </button>
            </form>
          )}

          <div className="amf-card rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] bg-white/[0.02] text-xs font-medium text-zinc-500">
                  <th className="px-5 py-2.5">Agent</th>
                  <th className="px-5 py-2.5">Owner</th>
                  <th className="px-5 py-2.5">Transport</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {agents.map((ag) => (
                  <tr key={ag.id} className="hover:bg-white/[0.025] transition-colors">
                    <td className="px-5 py-3">
                      <div className="font-medium text-white">{ag.name}</div>
                      <div className="text-xs text-zinc-500">{ag.provider} · {ag.capabilities.join(', ')}</div>
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-400 whitespace-nowrap">{userName(ag.ownerUserId)}</td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-400 whitespace-nowrap">{ag.transport}</td>
                    <td className="px-5 py-3 text-xs font-medium whitespace-nowrap">
                      <span className={ag.status === 'active' ? 'text-emerald-400' : 'text-red-400'}>{ag.status}</span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleRevoke(ag)}
                        className="rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors"
                      >
                        {ag.status === 'revoked' ? 'Reactivate' : 'Revoke'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="amf-card rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-white/[0.02] text-xs font-medium text-zinc-500">
                <th className="px-5 py-2.5">Operation</th>
                <th className="px-5 py-2.5">Entity</th>
                <th className="px-5 py-2.5">Actor</th>
                <th className="px-5 py-2.5">Details</th>
                <th className="px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {snapshot.auditEvents.map((ev) => (
                <tr key={ev.id} className="hover:bg-white/[0.025] transition-colors">
                  <td className="px-5 py-3 font-mono text-xs text-zinc-100 whitespace-nowrap">{ev.operation}</td>
                  <td className="px-5 py-3 font-mono text-xs text-zinc-500 whitespace-nowrap">{ev.entityType}</td>
                  <td className="px-5 py-3 text-xs text-zinc-400 whitespace-nowrap">
                    {userName(ev.actorUserId)} · {resolveAgentName(ev.actorAgentId)}
                  </td>
                  <td className="px-5 py-3 text-xs text-zinc-300">{ev.details}</td>
                  <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 whitespace-nowrap tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'schema' && (
        <section className="amf-card rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">migrations/001_initial_schema.sql</h2>
              <p className="text-xs text-zinc-400">Supabase PostgreSQL schema with all 27 tables, full-text GIN index, and Row-Level Security policies.</p>
            </div>
            <button
              type="button"
              onClick={() => copyWithFeedback(schemaSql, 'PostgreSQL migration SQL')}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy SQL
            </button>
          </div>
          <pre className="max-h-[540px] overflow-auto whitespace-pre rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-4 font-mono text-xs leading-relaxed text-zinc-200">
            {schemaSql || 'Loading migration SQL…'}
          </pre>
        </section>
      )}
    </div>
  );
}
