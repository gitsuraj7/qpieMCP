import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Search, Share2, Trash2, X } from 'lucide-react';
import type {
  ActorIdentity,
  Agent,
  DiscoveryPreview,
  MemoryKind,
  MemoryLayer,
  MemoryRecord,
  RankedMemory,
  TrustLevel,
  User,
  VisibilityScope,
} from '../engine/types';
import { amfApi, ApiError, type AccessibleNamespace, type WorkspaceSnapshot } from '../lib/api';

interface MemoryViewProps {
  actor: ActorIdentity;
  snapshot: WorkspaceSnapshot;
  namespaces: AccessibleNamespace[];
  allNamespacesSummary: Array<{ id: string; name: string; scopeType: string }>;
  users: User[];
  agents: Agent[];
  onRefresh: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

const LAYERS: Array<{ id: MemoryLayer | 'all'; label: string }> = [
  { id: 'all', label: 'All Layers' },
  { id: 'semantic', label: 'Semantic' },
  { id: 'episodic', label: 'Episodic' },
  { id: 'procedural', label: 'Procedural' },
  { id: 'working', label: 'Working' },
];

export function MemoryView({
  actor,
  snapshot,
  allNamespacesSummary,
  users,
  agents,
  onRefresh,
  onNotice,
}: MemoryViewProps) {
  const [query, setQuery] = useState('');
  const [layer, setLayer] = useState<MemoryLayer | 'all'>('all');
  const [includeSuperseded, setIncludeSuperseded] = useState(false);
  const [results, setResults] = useState<RankedMemory[]>([]);
  const [excluded, setExcluded] = useState<RankedMemory[]>([]);
  const [discoveries, setDiscoveries] = useState<DiscoveryPreview[]>([]);
  const [usedTokens, setUsedTokens] = useState(0);
  const [loading, setLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [promoteTarget, setPromoteTarget] = useState<MemoryRecord | null>(null);
  const [supersedeTarget, setSupersedeTarget] = useState<MemoryRecord | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [memLayer, setMemLayer] = useState<MemoryLayer>('semantic');
  const [kind, setKind] = useState<MemoryKind>('decision');
  const [trustLevel, setTrustLevel] = useState<TrustLevel>('verified');
  const [visibility, setVisibility] = useState<VisibilityScope>(
    snapshot.namespace.scopeType === 'personal' ? 'private' : 'project',
  );
  const [tags, setTags] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Promote state
  const [targetNsId, setTargetNsId] = useState('ns_team_eng');
  const [targetVis, setTargetVis] = useState<VisibilityScope>('team');

  // Supersede state
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTrust, setEditTrust] = useState<TrustLevel>('verified');

  const userName = (id: string) => users.find((u) => u.id === id)?.displayName ?? id;
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  useEffect(() => {
    setVisibility(snapshot.namespace.scopeType === 'personal' ? 'private' : 'project');
    setPromoteTarget(null);
    setSupersedeTarget(null);
  }, [snapshot.namespace.id, snapshot.namespace.scopeType]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    amfApi
      .search(actor, snapshot.namespace.id, query, layer, 4000, includeSuperseded)
      .then((res) => {
        if (!active) return;
        setResults(res.results);
        setExcluded(res.excluded);
        setDiscoveries(res.discoveries);
        setUsedTokens(res.usedTokens);
      })
      .catch((err) => {
        if (!active) return;
        onNotice(err instanceof Error ? err.message : 'Search failed', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [actor, snapshot.namespace.id, snapshot.memories.length, query, layer, includeSuperseded, onNotice]);

  async function handleSaveMemory(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      const saved = await amfApi.saveMemory(actor, {
        namespaceId: snapshot.namespace.id,
        memoryLayer: memLayer,
        kind,
        title,
        content,
        visibility,
        trustLevel,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      const notes: string[] = [`Saved "${saved.memory.title}" (v1)`];
      if (saved.redactionsApplied > 0) notes.push(`${saved.redactionsApplied} secret(s) automatically redacted`);
      if (saved.injectionRiskDetected) notes.push('flagged for prompt-injection text and isolated as private untrusted data');
      if (saved.conflicts.length > 0) notes.push(`${saved.conflicts.length} contradiction(s) detected`);
      onNotice(notes.join(' · '));
      setTitle('');
      setContent('');
      setTags('');
      setShowCreate(false);
      onRefresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to save memory.');
    }
  }

  async function handleSupersede(e: React.FormEvent) {
    e.preventDefault();
    if (!supersedeTarget) return;
    try {
      await amfApi.updateMemory(actor, supersedeTarget.id, {
        expectedVersion: supersedeTarget.version,
        title: editTitle,
        content: editContent,
        trustLevel: editTrust,
        supersede: true,
      });
      onNotice(`Superseded "${supersedeTarget.title}" (v${supersedeTarget.version}) with v${supersedeTarget.version + 1}.`);
      setSupersedeTarget(null);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to supersede memory.', 'error');
    }
  }

  async function handlePromote(e: React.FormEvent) {
    e.preventDefault();
    if (!promoteTarget) return;
    try {
      const res = await amfApi.promoteMemory(actor, promoteTarget.id, {
        targetNamespaceId: targetNsId,
        targetVisibility: targetVis,
      });
      if ('requestType' in res) {
        onNotice(`Promotion queued for approval (${res.id}).`);
      } else {
        onNotice(`Promoted "${promoteTarget.title}" preserving original provenance.`);
      }
      setPromoteTarget(null);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Promotion failed.', 'error');
    }
  }

  async function handleDelete(memory: MemoryRecord) {
    try {
      await amfApi.deleteMemory(actor, memory.id);
      onNotice(`Deleted "${memory.title}".`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Delete denied.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">Memory Fabric</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Four-layer ranked records (S = 0.50R + 0.20I + 0.15C + 0.15T) with provenance, secret redaction, and conflict checks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setShowCreate(true);
          }}
          className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Save Memory
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.04] p-1 overflow-x-auto touch-pan-x max-w-full">
          {LAYERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLayer(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                layer === tab.id
                  ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[180px] sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memories…"
              aria-label="Search memories"
              className="amf-input w-full rounded-full py-2 pl-10 pr-4 text-sm"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors">
            <input
              type="checkbox"
              checked={includeSuperseded}
              onChange={(e) => setIncludeSuperseded(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-white/[0.05] accent-[#C7BAD4]"
            />
            Show superseded
          </label>
        </div>
      </div>

      {/* Results summary line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 tabular-nums">
        <span>
          {loading ? 'Searching…' : `${results.length} matched · ${excluded.length} excluded by relevance or budget`}
        </span>
        <span className="font-mono text-zinc-400">~{usedTokens} memory tokens</span>
      </div>

      {/* Memory Cards List */}
      <div className="amf-card divide-y divide-white/[0.05] rounded-2xl overflow-hidden">
        {results.length === 0 && !loading ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-white">No matching memories found</p>
            <p className="mt-1 text-xs text-zinc-500">
              Try a broader query, include superseded records, or save a new structured memory.
            </p>
          </div>
        ) : (
          results.map(({ memory, score, breakdown, estimatedTokens, reason }) => (
            <article key={memory.id} className="p-4 sm:p-5 hover:bg-white/[0.025] transition-colors">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                    <span className="font-medium text-[#C7BAD4]">{memory.memoryLayer}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-400">{memory.kind}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        memory.trustLevel === 'verified'
                          ? 'text-emerald-400 font-medium'
                          : memory.trustLevel === 'inferred'
                            ? 'text-amber-400 font-medium'
                            : 'text-zinc-400'
                      }
                    >
                      {memory.trustLevel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{memory.visibility}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-zinc-400">v{memory.version}</span>
                    {memory.status !== 'active' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-amber-400">{memory.status}</span>
                      </>
                    )}
                    {memory.redactionsApplied > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-400 font-medium tabular-nums">
                          {memory.redactionsApplied} secret(s) redacted
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="text-base font-semibold text-white">{memory.title}</h3>
                  <p className="text-sm leading-relaxed text-zinc-300">{memory.content}</p>

                  {memory.injectionRiskDetected && (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Flagged instruction-like text — fenced inside L7 as untrusted contextual data.
                    </div>
                  )}

                  {memory.conflictWithId && (
                    <p className="text-xs font-medium text-amber-400">
                      Conflict flagged against {memory.conflictWithId} — review version history before superseding.
                    </p>
                  )}

                  <div className="pt-1 text-xs text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>Source: {userName(memory.createdByUserId)} / {agentName(memory.createdByAgentId)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{memory.sourceRef}</span>
                    {memory.supersedesId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-zinc-400">supersedes {memory.supersedesId}</span>
                      </>
                    )}
                  </div>

                  <div className="text-xs text-zinc-400">
                    <span className="font-medium text-zinc-200">Why included:</span> {reason}
                  </div>
                </div>

                <div className="flex lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0">
                  <div className="text-left lg:text-right">
                    <div className="font-mono text-xl font-semibold text-white tabular-nums">
                      {score.toFixed(2)}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      R {breakdown.relevance.toFixed(2)} · I {breakdown.importance.toFixed(2)} · C {breakdown.confidence.toFixed(2)} · T {breakdown.recency.toFixed(2)}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-600 tabular-nums">
                      ~{estimatedTokens} tokens
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSupersedeTarget(memory);
                        setEditTitle(memory.title);
                        setEditContent(memory.content);
                        setEditTrust(memory.trustLevel);
                      }}
                      className="rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      Supersede
                    </button>
                    <button
                      type="button"
                      aria-label={`Promote '${memory.title}'`}
                      onClick={() => {
                        const candidates = allNamespacesSummary.filter((ns) => ns.id !== snapshot.namespace.id);
                        const preferredId =
                          snapshot.namespace.scopeType === 'project' ? 'ns_team_eng' : 'ns_org_northwind';
                        const validTarget =
                          candidates.find((c) => c.id === preferredId) ?? candidates[0];
                        setPromoteTarget(memory);
                        setTargetNsId(validTarget?.id ?? '');
                        setTargetVis(
                          validTarget?.scopeType === 'organization'
                            ? 'organization'
                            : validTarget?.scopeType === 'team'
                              ? 'team'
                              : 'project',
                        );
                      }}
                      className="rounded-lg border border-white/[0.10] bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/[0.09] hover:text-white transition-colors shrink-0"
                      title="Promote memory"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete '${memory.title}'`}
                      onClick={() => handleDelete(memory)}
                      className="rounded-lg border border-red-400/20 bg-red-500/10 p-1.5 text-red-400 hover:bg-red-500/20 transition-colors shrink-0"
                      title="Delete memory"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Cross-Employee Discovery Previews */}
      {discoveries.length > 0 && (
        <section className="rounded-2xl border border-white/[0.12] bg-[#16161B] p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F2F2F3]">
              Cross-Team Knowledge Discovery (Metadata Preview Only)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Relevant shared knowledge exists in sibling organization namespaces you cannot currently read. Full contents remain restricted.
            </p>
          </div>
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#121216]/80">
            {discoveries.map((d) => (
              <div key={d.memoryId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{d.title}</p>
                  <p className="text-xs text-zinc-500">
                    {d.sourceTeamName} · {d.sourceNamespaceName} · {d.memoryLayer} · {d.trustLevel}
                  </p>
                </div>
                <span className="text-xs font-medium text-[#C7BAD4] whitespace-nowrap shrink-0">
                  Preview only · Request access
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Save Memory Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="save-memory-title" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.10] bg-[#121216] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3.5">
              <h2 id="save-memory-title" className="text-base font-semibold text-white">Save Structured Memory</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close modal" className="text-zinc-500 hover:text-white transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMemory} className="mt-4 space-y-4">
              {formError && (
                <div className="rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {formError}
                </div>
              )}
              <div>
                <label htmlFor="mem-title" className="block text-xs font-medium text-zinc-400">Title</label>
                <input
                  id="mem-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Payment webhook verification uses raw body HMAC"
                  className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="mem-content" className="block text-xs font-medium text-zinc-400">Content</label>
                <textarea
                  id="mem-content"
                  required
                  rows={4}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Secrets (API keys, passwords, Bearer tokens) are automatically redacted on save."
                  className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mem-layer" className="block text-xs font-medium text-zinc-400">Memory Layer</label>
                  <select id="mem-layer" value={memLayer} onChange={(e) => setMemLayer(e.target.value as MemoryLayer)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                    <option value="semantic">Semantic (facts &amp; decisions)</option>
                    <option value="episodic">Episodic (failures &amp; events)</option>
                    <option value="procedural">Procedural (workflows)</option>
                    <option value="working">Working (active task state)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="mem-kind" className="block text-xs font-medium text-zinc-400">Kind</label>
                  <select id="mem-kind" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                    <option value="decision">Decision</option>
                    <option value="failure">Failure memory</option>
                    <option value="fact">Fact</option>
                    <option value="convention">Convention</option>
                    <option value="procedure">Procedure</option>
                    <option value="task_state">Task state</option>
                    <option value="preference">Preference</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mem-trust" className="block text-xs font-medium text-zinc-400">Trust Classification</label>
                  <select id="mem-trust" value={trustLevel} onChange={(e) => setTrustLevel(e.target.value as TrustLevel)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                    <option value="verified">Verified</option>
                    <option value="observed">Observed</option>
                    <option value="inferred">Inferred</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="mem-visibility" className="block text-xs font-medium text-zinc-400">Visibility Scope</label>
                  <select id="mem-visibility" value={visibility} onChange={(e) => setVisibility(e.target.value as VisibilityScope)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                    <option value="private">Private (owner only)</option>
                    {snapshot.namespace.scopeType !== 'personal' && (
                      <>
                        <option value="project">Project-shared</option>
                        <option value="team">Team-shared</option>
                        <option value="organization">Organization-shared</option>
                      </>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="mem-tags" className="block text-xs font-medium text-zinc-400">Tags (comma-separated)</label>
                <input
                  id="mem-tags"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="auth, supabase, security"
                  className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm font-medium text-zinc-300 hover:bg-white/[0.08] hover:text-white whitespace-nowrap">
                  Cancel
                </button>
                <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supersede Modal */}
      {supersedeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.10] bg-[#121216] p-5 sm:p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-white">
              Supersede Record (v{supersedeTarget.version} → v{supersedeTarget.version + 1})
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Preserves the previous version as superseded history using optimistic locking.
            </p>
            <form onSubmit={handleSupersede} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-title" className="block text-xs font-medium text-zinc-400">New Title</label>
                <input id="edit-title" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="edit-content" className="block text-xs font-medium text-zinc-400">New Content</label>
                <textarea id="edit-content" required rows={4} value={editContent} onChange={(e) => setEditContent(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="edit-trust" className="block text-xs font-medium text-zinc-400">Trust Level</label>
                <select id="edit-trust" value={editTrust} onChange={(e) => setEditTrust(e.target.value as TrustLevel)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  <option value="verified">Verified</option>
                  <option value="observed">Observed</option>
                  <option value="inferred">Inferred</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSupersedeTarget(null)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm text-zinc-300 hover:bg-white/[0.08] whitespace-nowrap">Cancel</button>
                <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">Create New Version</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Promote Modal */}
      {promoteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.10] bg-[#121216] p-5 sm:p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-white">Promote Memory Across Scopes</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Retains original provenance and routes through approval policies if required.
            </p>
            <form onSubmit={handlePromote} className="mt-4 space-y-4">
              <div>
                <label htmlFor="promo-ns" className="block text-xs font-medium text-zinc-400">Target Namespace</label>
                <select id="promo-ns" value={targetNsId} onChange={(e) => setTargetNsId(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  {allNamespacesSummary
                    .filter((ns) => ns.id !== snapshot.namespace.id)
                    .map((ns) => (
                      <option key={ns.id} value={ns.id}>{ns.name} ({ns.scopeType})</option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="promo-vis" className="block text-xs font-medium text-zinc-400">Target Visibility</label>
                <select id="promo-vis" value={targetVis} onChange={(e) => setTargetVis(e.target.value as VisibilityScope)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  <option value="project">Project-shared</option>
                  <option value="team">Team-shared</option>
                  <option value="organization">Organization-shared</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPromoteTarget(null)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm text-zinc-300 hover:bg-white/[0.08] whitespace-nowrap">Cancel</button>
                <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">Request Promotion</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
