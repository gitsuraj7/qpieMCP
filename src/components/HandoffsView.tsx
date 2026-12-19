import { useEffect, useState } from 'react';
import { ArrowRightLeft, Plus, Sparkles } from 'lucide-react';
import type { ActorIdentity, Agent, ExtractionCandidate, User, VisibilityScope } from '../engine/types';
import { amfApi, type WorkspaceSnapshot } from '../lib/api';

interface HandoffsViewProps {
  actor: ActorIdentity;
  snapshot: WorkspaceSnapshot;
  users: User[];
  agents: Agent[];
  onRefresh: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

const SAMPLE_TRANSCRIPT = `Hey thanks!
Sounds good.
We decided to keep existing AuthProvider and use Supabase Auth for Google login.
Attempt 2 failed because replacing AuthProvider broke CheckoutDrawer and BillingGuard.
Always run unit tests before staging commits in Commerce Platform.
Next step: verify production redirect URL with token sk-1234567890abcdef9999.`;

export function HandoffsView({
  actor,
  snapshot,
  users,
  agents,
  onRefresh,
  onNotice,
}: HandoffsViewProps) {
  const [subTab, setSubTab] = useState<'handoffs' | 'extractor'>('handoffs');
  const [showNew, setShowNew] = useState(false);

  // New handoff form
  const [targetAgent, setTargetAgent] = useState('Claude Code (Marcus)');
  const [summary, setSummary] = useState('');
  const [decisions, setDecisions] = useState('');
  const [filesChanged, setFilesChanged] = useState('src/auth/session.ts@v7');
  const [passed, setPassed] = useState(12);
  const [failed, setFailed] = useState(0);
  const [blockers, setBlockers] = useState('');
  const [nextSteps, setNextSteps] = useState('');
  const [visibility, setVisibility] = useState<VisibilityScope>(
    snapshot.namespace.scopeType === 'personal' ? 'private' : 'project',
  );

  // Extractor state
  const [transcript, setTranscript] = useState(SAMPLE_TRANSCRIPT);
  const [candidates, setCandidates] = useState<ExtractionCandidate[]>([]);
  const [discardedCount, setDiscardedCount] = useState(0);
  const [totalRedactions, setTotalRedactions] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [committedIds, setCommittedIds] = useState<Set<string>>(new Set());

  const userName = (id: string) => users.find((u) => u.id === id)?.displayName ?? id;
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  useEffect(() => {
    setVisibility(snapshot.namespace.scopeType === 'personal' ? 'private' : 'project');
    setCandidates([]);
    setCommittedIds(new Set());
    setDiscardedCount(0);
    setTotalRedactions(0);
  }, [snapshot.namespace.id, snapshot.namespace.scopeType]);

  async function handleCreateHandoff(e: React.FormEvent) {
    e.preventDefault();
    try {
      await amfApi.createHandoff(actor, {
        namespaceId: snapshot.namespace.id,
        targetAgentLabel: targetAgent,
        summary,
        decisions: decisions.split('\n').map((s) => s.trim()).filter(Boolean),
        filesChanged: filesChanged.split(',').map((s) => s.trim()).filter(Boolean),
        testResults: { passed: Number(passed), failed: Number(failed), notes: '' },
        blockers: blockers.split('\n').map((s) => s.trim()).filter(Boolean),
        nextSteps: nextSteps.split('\n').map((s) => s.trim()).filter(Boolean),
        visibility,
      });
      onNotice(`Recorded handoff to ${targetAgent}.`);
      setSummary('');
      setDecisions('');
      setBlockers('');
      setNextSteps('');
      setShowNew(false);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to save handoff.', 'error');
    }
  }

  async function handleExtract(e: React.FormEvent) {
    e.preventDefault();
    setExtracting(true);
    setCommittedIds(new Set());
    try {
      const res = await amfApi.extract(actor, snapshot.namespace.id, transcript);
      setCandidates(res.candidates);
      setDiscardedCount(res.discardedCount);
      setTotalRedactions(res.totalRedactions);
      onNotice(`Extracted ${res.candidates.length} salient candidate(s) · dropped ${res.discardedCount} noise line(s).`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Extraction failed.', 'error');
    } finally {
      setExtracting(false);
    }
  }

  async function handleCommitCandidate(cand: ExtractionCandidate) {
    try {
      await amfApi.saveMemory(actor, {
        namespaceId: snapshot.namespace.id,
        memoryLayer: cand.memoryLayer,
        kind: cand.kind,
        title: cand.title,
        content: cand.content,
        visibility: snapshot.namespace.scopeType === 'personal' ? 'private' : cand.recommendedScope,
        trustLevel: cand.trustLevel,
        tags: cand.tags,
        importance: cand.importance,
        confidence: cand.confidence,
        sourceRef: 'salient-extractor',
      });
      setCommittedIds((prev) => new Set(prev).add(cand.id));
      onNotice(`Saved "${cand.title}" to ${snapshot.namespace.name}.`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to commit candidate.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">Handoffs &amp; Salient Extraction</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Transfer task ownership across agents and employees without dumping raw conversation histories.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.04] p-1 overflow-x-auto touch-pan-x max-w-full">
            <button
              type="button"
              onClick={() => setSubTab('handoffs')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                subTab === 'handoffs'
                  ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Handoffs ({snapshot.handoffs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('extractor')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                subTab === 'extractor'
                  ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Salient Extractor
            </button>
          </div>
          {subTab === 'handoffs' && (
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Handoff
            </button>
          )}
        </div>
      </div>

      {subTab === 'handoffs' && (
        <div className="space-y-5">
          {showNew && (
            <form onSubmit={handleCreateHandoff} className="amf-card rounded-2xl p-4 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-white">Create Cross-Agent Handoff</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ho-target" className="block text-xs font-medium text-zinc-400">Target Agent / Employee</label>
                  <input id="ho-target" required value={targetAgent} onChange={(e) => setTargetAgent(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
                </div>
                <div>
                  <label htmlFor="ho-vis" className="block text-xs font-medium text-zinc-400">Visibility</label>
                  <select id="ho-vis" value={visibility} onChange={(e) => setVisibility(e.target.value as VisibilityScope)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                    <option value="private">Private</option>
                    {snapshot.namespace.scopeType !== 'personal' && (
                      <>
                        <option value="project">Project-shared</option>
                        <option value="team">Team-shared</option>
                      </>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="ho-summary" className="block text-xs font-medium text-zinc-400">Summary</label>
                <textarea id="ho-summary" required rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Completed work, key findings, and current state." className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ho-dec" className="block text-xs font-medium text-zinc-400">Decisions (one per line)</label>
                  <textarea id="ho-dec" rows={3} value={decisions} onChange={(e) => setDecisions(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
                </div>
                <div>
                  <label htmlFor="ho-block" className="block text-xs font-medium text-zinc-400">Blockers (one per line)</label>
                  <textarea id="ho-block" rows={3} value={blockers} onChange={(e) => setBlockers(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
                </div>
                <div>
                  <label htmlFor="ho-next" className="block text-xs font-medium text-zinc-400">Next Steps (one per line)</label>
                  <textarea id="ho-next" rows={3} value={nextSteps} onChange={(e) => setNextSteps(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ho-files" className="block text-xs font-medium text-zinc-400">Files Changed (comma-separated)</label>
                  <input id="ho-files" value={filesChanged} onChange={(e) => setFilesChanged(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-xs" />
                </div>
                <div>
                  <label htmlFor="ho-pass" className="block text-xs font-medium text-zinc-400">Tests Passed</label>
                  <input id="ho-pass" type="number" min={0} value={passed} onChange={(e) => setPassed(Number(e.target.value))} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-sm tabular-nums" />
                </div>
                <div>
                  <label htmlFor="ho-fail" className="block text-xs font-medium text-zinc-400">Tests Failed</label>
                  <input id="ho-fail" type="number" min={0} value={failed} onChange={(e) => setFailed(Number(e.target.value))} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-sm tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNew(false)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm text-zinc-300 hover:bg-white/[0.08] whitespace-nowrap">Cancel</button>
                <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">Save Handoff</button>
              </div>
            </form>
          )}

          {snapshot.handoffs.length === 0 ? (
            <div className="amf-card rounded-2xl px-6 py-14 text-center">
              <ArrowRightLeft className="mx-auto h-6 w-6 text-zinc-600" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-medium text-white">No handoffs recorded in this namespace</p>
              <p className="mt-1 text-xs text-zinc-500">Create a handoff so the next agent can continue without repeating investigation.</p>
            </div>
          ) : (
            snapshot.handoffs.map((h) => (
              <article key={h.id} className="amf-card rounded-2xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-500">
                      <span className="font-mono text-zinc-400">{h.id}</span> · {userName(h.sourceUserId)} ({agentName(h.sourceAgentId)}) → {h.targetAgentLabel} · {h.visibility}
                    </p>
                    <h2 className="mt-1 text-base font-semibold text-white">{h.summary}</h2>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-zinc-400 shrink-0">
                    <span className="text-emerald-400 font-medium">{h.testResults.passed} passed</span>
                    {' · '}
                    <span className={h.testResults.failed > 0 ? 'text-red-400 font-medium' : 'text-zinc-500'}>
                      {h.testResults.failed} failed
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-white/[0.06] text-sm">
                  <div>
                    <h3 className="text-xs font-medium text-zinc-500">Decisions</h3>
                    <ul className="mt-2 space-y-1 text-zinc-300">
                      {h.decisions.length > 0 ? h.decisions.map((d) => <li key={d}>• {d}</li>) : <li className="text-zinc-600">None listed</li>}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-xs font-medium text-zinc-500">Open Blockers</h3>
                    <ul className="mt-2 space-y-1 text-amber-300">
                      {h.blockers.length > 0 ? h.blockers.map((b) => <li key={b}>• {b}</li>) : <li className="text-zinc-600">None</li>}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-xs font-medium text-zinc-500">Next Steps</h3>
                    <ul className="mt-2 space-y-1 text-zinc-100">
                      {h.nextSteps.length > 0 ? h.nextSteps.map((s) => <li key={s}>• {s}</li>) : <li className="text-zinc-600">None</li>}
                    </ul>
                  </div>
                </div>

                {h.filesChanged.length > 0 && (
                  <div className="pt-2 text-xs text-zinc-500 break-words">
                    Files changed: <span className="font-mono text-zinc-200">{h.filesChanged.join(' · ')}</span>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}

      {subTab === 'extractor' && (
        <div className="space-y-5">
          <form onSubmit={handleExtract} className="amf-card rounded-2xl p-4 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Deterministic Salient Memory Extractor</h2>
              <p className="mt-1 text-xs text-zinc-400">
                Segments a session transcript, discards casual chatter, redacts secrets, flags prompt injection, checks contradictions, and recommends visibility scopes.
              </p>
            </div>
            <textarea
              rows={6}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              aria-label="Session transcript to extract"
              className="amf-input w-full rounded-xl p-3.5 font-mono text-xs leading-relaxed"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={extracting}
                className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {extracting ? 'Extracting…' : 'Extract Candidates'}
              </button>
            </div>
          </form>

          {candidates.length > 0 && (
            <section className="amf-card rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5 text-xs">
                <span className="font-semibold text-white">
                  {candidates.length} Salient Candidate(s)
                </span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {discardedCount} noise line(s) filtered · {totalRedactions} secret(s) redacted
                </span>
              </div>
              <div className="divide-y divide-white/[0.05]">
                {candidates.map((cand) => {
                  const committed = committedIds.has(cand.id);
                  return (
                    <div key={cand.id} className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 p-4 sm:p-5 hover:bg-white/[0.025] transition-colors">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                          <span className="font-medium text-[#C7BAD4]">{cand.memoryLayer}</span>
                          <span>·</span>
                          <span className="text-zinc-400">{cand.kind}</span>
                          <span>·</span>
                          <span>{cand.trustLevel}</span>
                          <span>·</span>
                          <span>scope: {cand.recommendedScope}</span>
                          {cand.redactionsApplied > 0 && (
                            <span className="text-emerald-400 font-medium">· {cand.redactionsApplied} secret redacted</span>
                          )}
                          {cand.conflictWithId && (
                            <span className="text-amber-400 font-medium">· conflict w/ {cand.conflictWithId}</span>
                          )}
                          {cand.duplicateOfId && (
                            <span className="text-zinc-400 font-medium">· possible duplicate</span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-white">{cand.title}</p>
                        <p className="text-sm text-zinc-300">{cand.content}</p>
                        <p className="text-xs text-zinc-500">{cand.reason}</p>
                      </div>
                      <button
                        type="button"
                        disabled={committed}
                        onClick={() => handleCommitCandidate(cand)}
                        className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white disabled:text-emerald-400 disabled:border-emerald-400/25 disabled:bg-emerald-500/10 transition-colors whitespace-nowrap shrink-0"
                      >
                        {committed ? 'Saved' : 'Save to Memory'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
