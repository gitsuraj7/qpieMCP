import { useState } from 'react';
import { ArrowRight, CheckCircle2, Play, ShieldAlert, XCircle } from 'lucide-react';
import type { ActorIdentity, Agent, User } from '../engine/types';
import { amfApi, type WorkspaceSnapshot } from '../lib/api';

interface OverviewViewProps {
  actor: ActorIdentity;
  snapshot: WorkspaceSnapshot;
  users: User[];
  agents: Agent[];
  onNavigate: (tab: 'memories' | 'context' | 'handoffs' | 'orchestration' | 'mcp') => void;
  onRefresh: () => void;
}

interface VerificationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export function OverviewView({
  actor,
  snapshot,
  users,
  agents,
  onNavigate,
  onRefresh,
}: OverviewViewProps) {
  const [checks, setChecks] = useState<VerificationCheck[]>([]);
  const [running, setRunning] = useState(false);

  const activeMemories = snapshot.memories.filter((m) => m.status === 'active');
  const failureCount = activeMemories.filter((m) => m.kind === 'failure').length;
  const pendingApprovals = snapshot.approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = snapshot.stagedChanges.filter((s) => s.status === 'conflict').length;

  const userName = (id: string) => users.find((u) => u.id === id)?.displayName ?? id;
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  async function runLiveAcceptanceSuite() {
    setRunning(true);
    const results: VerificationCheck[] = [];

    try {
      const marcusRead = await amfApi.search(
        { userId: 'user_marcus', agentId: 'agent_claude_marcus' },
        'ns_proj_commerce',
        'Supabase AuthProvider',
        'all',
        1200,
        false,
      );
      results.push({
        name: 'Cross-agent shared memory',
        passed: marcusRead.results.length > 0,
        detail: `Marcus (Claude) retrieved ${marcusRead.results.length} shared record(s) written by Cairn Core.`,
      });

      let priyaDenied = false;
      try {
        await amfApi.snapshot({ userId: 'user_priya', agentId: 'agent_codex_priya' }, 'ns_proj_commerce');
      } catch {
        priyaDenied = true;
      }
      results.push({
        name: 'Unauthorized project isolation',
        passed: priyaDenied,
        detail: priyaDenied ? 'Priya (outside Commerce Platform) received 403 Forbidden.' : 'Isolation check unexpectedly allowed access.',
      });

      let revokedDenied = false;
      try {
        await amfApi.snapshot({ userId: 'user_elena', agentId: 'agent_legacy_revoked' }, 'ns_proj_commerce');
      } catch {
        revokedDenied = true;
      }
      results.push({
        name: 'Immediate agent revocation',
        passed: revokedDenied,
        detail: revokedDenied ? 'Revoked Legacy Sync Bot denied namespace access.' : 'Revoked agent was allowed.',
      });

      let personalDenied = false;
      try {
        await amfApi.snapshot({ userId: 'user_marcus', agentId: 'agent_claude_marcus' }, 'ns_personal_elena');
      } catch {
        personalDenied = true;
      }
      results.push({
        name: 'Personal namespace privacy',
        passed: personalDenied,
        detail: personalDenied ? 'Marcus blocked from Elena’s private personal workspace.' : 'Personal workspace leaked.',
      });

      const mcpRes = await amfApi.callMcp(actor, {
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/list',
      });
      const toolList = ((mcpRes.result as { tools?: unknown[] } | undefined)?.tools ?? []).length;
      results.push({
        name: 'MCP JSON-RPC 2.0 gateway',
        passed: toolList >= 15,
        detail: `Returned ${toolList} callable tools over JSON-RPC 2.0.`,
      });

      const discovery = await amfApi.search(
        { userId: 'user_elena', agentId: 'agent_astra' },
        'ns_proj_commerce',
        'rate limiting',
        'all',
        1200,
        false,
      );
      results.push({
        name: 'Cross-team discovery preview',
        passed: discovery.discoveries.some((d) => d.access === 'preview_only'),
        detail: `Found ${discovery.discoveries.length} preview-only match(es) in restricted sibling team namespaces.`,
      });
    } finally {
      setChecks(results);
      setRunning(false);
      onRefresh();
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-white/[0.06] pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-zinc-500">
            Active Namespace · {snapshot.namespace.scopeType} · Role: {snapshot.membership.role}
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-[28px] font-semibold tracking-tight text-white">
            {snapshot.namespace.name}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            {snapshot.namespace.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={runLiveAcceptanceSuite}
            disabled={running}
            className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {running ? 'Running Checks…' : 'Run Isolation Checks'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('context')}
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.11] bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
          >
            Assemble Context
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 4-column metric strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: 'Authorized Memories', value: activeMemories.length, sub: `${failureCount} failure records · ${snapshot.memories.filter((m) => m.status === 'superseded').length} superseded` },
          { label: 'Active Handoffs', value: snapshot.handoffs.length, sub: `${snapshot.tasks.filter((t) => t.status !== 'completed').length} open workflow tasks` },
          { label: 'Tracked Files', value: snapshot.files.length, sub: `${snapshot.fileLocks.length} active lease(s) · ${conflictCount} conflict(s)` },
          { label: 'Pending Approvals', value: pendingApprovals, sub: 'Promotions & staged commits' },
        ].map((metric) => (
          <div key={metric.label} className="amf-card rounded-2xl p-4 sm:p-5">
            <p className="text-xs font-medium text-zinc-500">{metric.label}</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">{metric.value}</p>
            <p className="mt-1.5 text-[11px] sm:text-xs text-zinc-500 tabular-nums leading-snug">{metric.sub}</p>
          </div>
        ))}
      </div>

      {/* Live verification output */}
      {checks.length > 0 && (
        <section className="amf-card rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-white">Live Verification Results</h2>
            <span className="font-mono text-xs text-emerald-400 tabular-nums">
              {checks.filter((c) => c.passed).length}/{checks.length} passed
            </span>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {checks.map((check) => (
              <div key={check.name} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 px-4 sm:px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  {check.passed ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                  )}
                  <span className="text-sm font-medium text-zinc-100">{check.name}</span>
                </div>
                <span className="text-xs text-zinc-400 break-words">{check.detail}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Charter & Effective Permissions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="amf-card lg:col-span-2 rounded-2xl p-4 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white">Namespace Charter &amp; Conventions</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{snapshot.namespace.charter}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-white/[0.06]">
            <div>
              <h3 className="text-xs font-medium text-zinc-500">Stack &amp; Infrastructure</h3>
              <p className="mt-2 text-sm text-zinc-200">
                {snapshot.namespace.stack.join(' · ') || 'Not specified'}
              </p>
            </div>
            <div>
              <h3 className="text-xs font-medium text-zinc-500">Active Policy Guardrails</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-zinc-300">
                <li>Auto-share project facts: {snapshot.namespace.policy.autoShareProjectFacts ? 'Enabled' : 'Disabled'}</li>
                <li>Team promotion approval: {snapshot.namespace.policy.requireApprovalForTeamPromotion ? 'Required' : 'Automatic'}</li>
                <li>Org promotion approval: {snapshot.namespace.policy.requireApprovalForOrgPromotion ? 'Required' : 'Automatic'}</li>
                <li>File commit approval: {snapshot.namespace.policy.requireApprovalForFileCommit ? 'Required' : 'Direct'}</li>
              </ul>
            </div>
          </div>

          {snapshot.namespace.conventions.length > 0 && (
            <div className="pt-4 border-t border-white/[0.06]">
              <h3 className="text-xs font-medium text-zinc-500">Recorded Conventions</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-zinc-300">
                {snapshot.namespace.conventions.map((conv) => (
                  <li key={conv}>• {conv}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="amf-card rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">Effective Permissions</h2>
          <p className="text-xs text-zinc-500">
            Resolved for {userName(actor.userId)} via {agentName(actor.agentId)}.
          </p>
          <dl className="divide-y divide-white/[0.05] text-sm">
            {[
              ['Read memory', snapshot.membership.canRead && snapshot.agentPermission.canReadMemory],
              ['Write memory', snapshot.membership.canWrite && snapshot.agentPermission.canWriteMemory],
              ['Delete memory', snapshot.membership.canWrite && snapshot.agentPermission.canDeleteMemory],
              ['Promote across scopes', snapshot.membership.canPromote],
              ['Stage file changes', snapshot.membership.canWrite && snapshot.agentPermission.canStageFiles],
              ['Direct file commit', snapshot.membership.canApprove || snapshot.agentPermission.canCommitFiles],
              ['Approve promotions', snapshot.membership.canApprove],
            ].map(([label, allowed]) => (
              <div key={label as string} className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">{label as string}</dt>
                <dd className={`font-mono text-xs font-medium ${allowed ? 'text-emerald-400' : 'text-zinc-600'}`}>
                  {allowed ? 'Allowed' : 'Denied'}
                </dd>
              </div>
            ))}
          </dl>
          {conflictCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('orchestration')}
              className="flex w-full items-center justify-between rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-left text-xs font-medium text-amber-300 hover:bg-amber-500/15 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                {conflictCount} file version conflict(s) flagged
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </section>
      </div>

      {/* Audit Trail */}
      <section className="amf-card rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 sm:px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">Recent Namespace Audit Trail</h2>
          <button
            type="button"
            onClick={() => onNavigate('mcp')}
            className="text-xs font-medium text-[#C7BAD4] hover:text-white whitespace-nowrap shrink-0"
          >
            View Full Log
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-white/[0.02] text-xs font-medium text-zinc-500">
                <th className="px-3.5 sm:px-5 py-2.5">Operation</th>
                <th className="px-3.5 sm:px-5 py-2.5">Actor</th>
                <th className="px-3.5 sm:px-5 py-2.5">Details</th>
                <th className="px-3.5 sm:px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {snapshot.auditEvents.slice(0, 6).map((ev) => (
                <tr key={ev.id} className="hover:bg-white/[0.025] transition-colors">
                  <td className="px-3.5 sm:px-5 py-3 font-mono text-xs text-zinc-100 whitespace-nowrap">{ev.operation}</td>
                  <td className="px-3.5 sm:px-5 py-3 text-xs text-zinc-400 whitespace-nowrap">
                    {userName(ev.actorUserId)} · {agentName(ev.actorAgentId)}
                  </td>
                  <td className="px-3.5 sm:px-5 py-3 text-xs text-zinc-300 max-w-[220px] sm:max-w-md truncate">{ev.details}</td>
                  <td className="px-3.5 sm:px-5 py-3 text-right font-mono text-xs text-zinc-500 whitespace-nowrap tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
