import { useEffect, useState } from 'react';
import { Check, GitBranch, Lock, Unlock, X } from 'lucide-react';
import type { ActorIdentity, Agent, FileRecord, TaskRecord } from '../engine/types';
import { amfApi, type WorkspaceSnapshot } from '../lib/api';

interface OrchestrationViewProps {
  actor: ActorIdentity;
  snapshot: WorkspaceSnapshot;
  agents: Agent[];
  onRefresh: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

export function OrchestrationView({
  actor,
  snapshot,
  agents,
  onRefresh,
  onNotice,
}: OrchestrationViewProps) {
  const [stageFile, setStageFile] = useState<FileRecord | null>(null);
  const [baseVersion, setBaseVersion] = useState('');
  const [lineStart, setLineStart] = useState(20);
  const [lineEnd, setLineEnd] = useState(40);
  const [stageSummary, setStageSummary] = useState('');
  const [stageContent, setStageContent] = useState('// Updated implementation\n');

  // New task form
  const [showNewTask, setShowNewTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskWfId, setTaskWfId] = useState(snapshot.workflows[0]?.id ?? '');
  const [taskDepId, setTaskDepId] = useState('');
  const [taskFileId, setTaskFileId] = useState(snapshot.files[0]?.id ?? '');

  const agentName = (id: string | null) =>
    id ? agents.find((a) => a.id === id)?.name ?? id : 'Unassigned';
  const fileById = (id: string) => snapshot.files.find((f) => f.id === id);

  useEffect(() => {
    setTaskWfId(snapshot.workflows[0]?.id ?? '');
    setTaskFileId(snapshot.files[0]?.id ?? '');
    setTaskDepId('');
    setStageFile(null);
    setShowNewTask(false);
  }, [snapshot.namespace.id, snapshot.workflows, snapshot.files]);

  async function handleLeaseToggle(file: FileRecord) {
    const existingLock = snapshot.fileLocks.find((l) => l.fileId === file.id);
    try {
      if (existingLock) {
        await amfApi.releaseLease(actor, file.id);
        onNotice(`Released lease on ${file.title}.`);
      } else {
        await amfApi.acquireLease(actor, file.id, 30);
        onNotice(`Acquired 30-min editing lease on ${file.title} (${file.currentVersion}).`);
      }
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Lease action denied.', 'error');
    }
  }

  async function handleStageSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stageFile) return;
    if (Number(lineEnd) < Number(lineStart)) {
      onNotice('Line end must be greater than or equal to line start.', 'error');
      return;
    }
    try {
      const staged = await amfApi.stageChange(actor, stageFile.id, {
        baseVersion,
        lineStart: Number(lineStart),
        lineEnd: Number(lineEnd),
        summary: stageSummary,
        proposedContent: stageContent,
      });
      if (staged.status === 'conflict') {
        onNotice(`Conflict detected on ${stageFile.title}: ${staged.conflictDetails}`, 'error');
      } else {
        onNotice(`Staged change ${staged.id} (${staged.status}).`);
      }
      setStageFile(null);
      setStageSummary('');
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to stage change.', 'error');
    }
  }

  async function handleCommit(stagedId: string) {
    try {
      const res = await amfApi.commitStaged(actor, stagedId);
      onNotice(`Committed ${res.file.title} → ${res.file.currentVersion}.`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Commit blocked.', 'error');
    }
  }

  async function handleTaskTransition(task: TaskRecord, nextStatus: TaskRecord['status']) {
    try {
      await amfApi.updateTask(actor, task.id, { status: nextStatus });
      onNotice(`Task "${task.title}" moved to ${nextStatus}.`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Transition blocked.', 'error');
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const wfId = taskWfId || snapshot.workflows[0]?.id;
    if (!wfId) {
      onNotice('Create a workflow first before adding tasks.', 'error');
      return;
    }
    try {
      await amfApi.createTask(actor, {
        workflowId: wfId,
        namespaceId: snapshot.namespace.id,
        title: taskTitle,
        description: taskDesc,
        dependsOnTaskIds: taskDepId ? [taskDepId] : [],
        inputFileIds: taskFileId ? [taskFileId] : [],
        requiresApproval: true,
      });
      onNotice(`Created task "${taskTitle}".`);
      setTaskTitle('');
      setTaskDesc('');
      setShowNewTask(false);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not create task.', 'error');
    }
  }

  async function handleApproval(id: string, decision: 'approved' | 'rejected') {
    try {
      await amfApi.reviewApproval(actor, id, decision);
      onNotice(`${decision === 'approved' ? 'Approved' : 'Rejected'} request ${id}.`);
      onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Approval action denied.', 'error');
    }
  }

  const pendingApprovals = snapshot.approvals.filter((a) => a.status === 'pending');

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">File Registry &amp; Orchestration</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Canonical file identities stay separate from storage. Version pinning, expiring leases, staged edits, and task dependencies prevent silent overwrites.
          </p>
        </div>
        {snapshot.workflows.length > 0 && (
          <button
            type="button"
            onClick={() => setShowNewTask((v) => !v)}
            className="amf-btn-primary rounded-full px-5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0"
          >
            Add Workflow Task
          </button>
        )}
      </div>

      {/* Pending Approvals Queue */}
      {pendingApprovals.length > 0 && (
        <section className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] overflow-hidden">
          <div className="border-b border-amber-400/15 px-5 py-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-amber-300">Pending Approvals ({pendingApprovals.length})</h2>
            <span className="text-xs text-amber-300/80 whitespace-nowrap">Requires approver privilege</span>
          </div>
          <div className="divide-y divide-white/[0.05] bg-[#121216]/80">
            {pendingApprovals.map((req) => (
              <div key={req.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-zinc-500">{req.requestType} · {req.id}</p>
                  <p className="text-sm font-medium text-white">{req.summary}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApproval(req.id, 'approved')}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-600/90 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApproval(req.id, 'rejected')}
                    className="inline-flex items-center gap-1 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* File Registry Table */}
      <section className="amf-card rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">Authoritative File Manifest</h2>
          <span className="font-mono text-xs text-zinc-500 tabular-nums">{snapshot.files.length} files</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-white/[0.02] text-xs font-medium text-zinc-500">
                <th className="px-5 py-2.5">File Path</th>
                <th className="px-5 py-2.5">Provider</th>
                <th className="px-5 py-2.5">Version</th>
                <th className="px-5 py-2.5">Lease Status</th>
                <th className="px-5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {snapshot.files.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-xs text-zinc-500">
                    No files registered in this namespace.
                  </td>
                </tr>
              ) : (
                snapshot.files.map((file) => {
                  const lock = snapshot.fileLocks.find((l) => l.fileId === file.id);
                  return (
                    <tr key={file.id} className="hover:bg-white/[0.025] transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-mono text-xs font-medium text-zinc-100">{file.path}</div>
                        <div className="font-mono text-[11px] text-zinc-600">sha256 {file.contentHash.slice(0, 12)}</div>
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-400 whitespace-nowrap">{file.provider}</td>
                      <td className="px-5 py-3 font-mono text-xs font-medium text-zinc-200 tabular-nums whitespace-nowrap">
                        {file.currentVersion}
                      </td>
                      <td className="px-5 py-3 text-xs whitespace-nowrap">
                        {lock ? (
                          <span className="text-amber-300 font-medium">
                            Leased · {agentName(lock.ownerAgentId)}
                          </span>
                        ) : (
                          <span className="text-emerald-400">Available</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLeaseToggle(file)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.10] bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors"
                          >
                            {lock ? <Unlock className="h-3 w-3" aria-hidden="true" /> : <Lock className="h-3 w-3" aria-hidden="true" />}
                            {lock ? 'Release' : 'Lease'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setStageFile(file);
                              setBaseVersion(file.currentVersion);
                            }}
                            className="rounded-lg border border-white/[0.14] bg-[#1A1A20] px-2.5 py-1 text-xs font-medium text-[#F2F2F3] hover:bg-[#23232B] transition-colors"
                          >
                            Stage Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Artifact Lineage */}
      {snapshot.artifactLinks.length > 0 && (
        <section className="amf-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#C7BAD4]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Artifact Lineage</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {snapshot.artifactLinks.map((link) => {
              const src = fileById(link.sourceFileId);
              const out = fileById(link.outputFileId);
              return (
                <div key={link.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5 text-xs">
                  <span className="font-mono font-medium text-zinc-200">{src?.title ?? link.sourceFileId} ({src?.currentVersion})</span>
                  <span className="text-zinc-500">→ {link.relationType} →</span>
                  <span className="font-mono font-medium text-[#C7BAD4]">{out?.title ?? link.outputFileId} ({out?.currentVersion})</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Staged Changes & Concurrency Conflicts */}
      {snapshot.stagedChanges.length > 0 && (
        <section className="amf-card rounded-2xl overflow-hidden">
          <div className="border-b border-white/[0.06] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-white">Staged Changes &amp; Version Conflicts</h2>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {snapshot.stagedChanges.map((sc) => {
              const file = fileById(sc.fileId);
              return (
                <div key={sc.id} className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-white/[0.02] transition-colors">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      <span className="font-mono font-medium text-zinc-100">{file?.path ?? sc.fileId}</span>
                      <span>· base {sc.baseVersion}</span>
                      <span>· lines {sc.lineStart}–{sc.lineEnd}</span>
                      <span>· {agentName(sc.stagedByAgentId)}</span>
                      <span className={sc.status === 'conflict' ? 'text-red-400 font-semibold' : sc.status === 'committed' ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                        · {sc.status}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-200">{sc.summary}</p>
                    {sc.conflictDetails && (
                      <p className="text-xs font-medium text-red-400">{sc.conflictDetails}</p>
                    )}
                  </div>
                  {(sc.status === 'staged' || sc.status === 'awaiting_approval') && (
                    <button
                      type="button"
                      onClick={() => handleCommit(sc.id)}
                      className="rounded-full border border-white/[0.14] bg-white/[0.08] px-4 py-1.5 text-xs font-medium text-white hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0"
                    >
                      Commit Change
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Workflows & Tasks */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-white">Orchestration Workflows &amp; Task Dependencies</h2>

        {showNewTask && (
          <form onSubmit={handleCreateTask} className="amf-card rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="t-wf" className="block text-xs font-medium text-zinc-400">Workflow</label>
                <select id="t-wf" value={taskWfId} onChange={(e) => setTaskWfId(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  {snapshot.workflows.map((wf) => <option key={wf.id} value={wf.id}>{wf.title}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="t-dep" className="block text-xs font-medium text-zinc-400">Prerequisite Task (optional)</label>
                <select id="t-dep" value={taskDepId} onChange={(e) => setTaskDepId(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  <option value="">None (ready immediately)</option>
                  {snapshot.tasks.map((t) => <option key={t.id} value={t.id}>{t.title} ({t.status})</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="t-title" className="block text-xs font-medium text-zinc-400">Task Title</label>
                <input id="t-title" required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="e.g. Verify redirect URLs in staging" className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="t-file" className="block text-xs font-medium text-zinc-400">Pin Source File</label>
                <select id="t-file" value={taskFileId} onChange={(e) => setTaskFileId(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm">
                  <option value="">No pinned file</option>
                  {snapshot.files.map((f) => <option key={f.id} value={f.id}>{f.path} ({f.currentVersion})</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="t-desc" className="block text-xs font-medium text-zinc-400">Description</label>
              <input id="t-desc" value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewTask(false)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm text-zinc-300 hover:bg-white/[0.08] whitespace-nowrap">Cancel</button>
              <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">Create Task</button>
            </div>
          </form>
        )}

        <div className="amf-card rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
          {snapshot.tasks.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-zinc-500">
              No orchestration tasks exist in this namespace.
            </div>
          ) : (
            snapshot.tasks.map((task) => (
              <div key={task.id} className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-white/[0.025] transition-colors">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span
                      className={`font-medium ${
                        task.status === 'completed'
                          ? 'text-emerald-400'
                          : task.status === 'blocked' || task.status === 'interrupted'
                            ? 'text-red-400'
                            : 'text-[#C7BAD4]'
                      }`}
                    >
                      {task.status}
                    </span>
                    <span>·</span>
                    <span className="text-zinc-400">{agentName(task.accountableAgentId)}</span>
                    {task.inputFilePins.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-zinc-400">
                          pinned {task.inputFilePins.map((p) => `${fileById(p.fileId)?.title ?? p.fileId}@${p.pinnedVersion}`).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white">{task.title}</p>
                  <p className="text-xs text-zinc-400">{task.interruptionReason || task.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {task.status !== 'completed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTaskTransition(task, 'in_progress')}
                        className="rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors whitespace-nowrap"
                      >
                        Start
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTaskTransition(task, 'completed')}
                        className="rounded-lg bg-emerald-600/90 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        Complete
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Stage File Modal */}
      {stageFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.10] bg-[#121216] p-5 sm:p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-white">Stage Change — {stageFile.title}</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Authoritative version is <span className="font-mono font-medium text-zinc-200">{stageFile.currentVersion}</span>. Change base version to test stale-version conflict detection.
            </p>
            <form onSubmit={handleStageSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="st-ver" className="block text-xs font-medium text-zinc-400">Base Version</label>
                  <input id="st-ver" required value={baseVersion} onChange={(e) => setBaseVersion(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm" />
                </div>
                <div>
                  <label htmlFor="st-start" className="block text-xs font-medium text-zinc-400">Line Start</label>
                  <input id="st-start" type="number" min={1} value={lineStart} onChange={(e) => setLineStart(Number(e.target.value))} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums" />
                </div>
                <div>
                  <label htmlFor="st-end" className="block text-xs font-medium text-zinc-400">Line End</label>
                  <input id="st-end" type="number" min={1} value={lineEnd} onChange={(e) => setLineEnd(Number(e.target.value))} className="amf-input mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums" />
                </div>
              </div>
              <div>
                <label htmlFor="st-sum" className="block text-xs font-medium text-zinc-400">Summary</label>
                <input id="st-sum" required value={stageSummary} onChange={(e) => setStageSummary(e.target.value)} placeholder="Describe the isolated edit" className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="st-code" className="block text-xs font-medium text-zinc-400">Proposed Snippet</label>
                <textarea id="st-code" required rows={4} value={stageContent} onChange={(e) => setStageContent(e.target.value)} className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-xs" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setStageFile(null)} className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-sm text-zinc-300 hover:bg-white/[0.08] whitespace-nowrap">Cancel</button>
                <button type="submit" className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap">Stage Modification</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
