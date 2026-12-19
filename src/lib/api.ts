import type {
  ActorIdentity,
  Agent,
  AmfDatabase,
  ApprovalRequest,
  ArtifactLink,
  AuditEvent,
  ContextPacket,
  DiscoveryPreview,
  ExtractionCandidate,
  FileLockLease,
  FileRecord,
  FileVersionRecord,
  HandoffRecord,
  MemoryKind,
  MemoryLayer,
  MemoryRecord,
  Namespace,
  NamespaceMember,
  AgentPermission,
  Organization,
  RankedMemory,
  StagedChange,
  TaskEventRecord,
  TaskRecord,
  Team,
  TrustLevel,
  User,
  VisibilityScope,
  WorkflowRecord,
} from '../engine/types';
import { PROMPT_TEMPLATES, type PromptTemplate } from '../engine/prompts';
import { createSeedDatabase } from '../engine/seed';
import { AmfError, AmfService } from '../engine/service';
import { handleMcpRequest, MCP_TOOLS, type JsonRpcRequest } from '../mcp/handler';

export interface AccessibleNamespace extends Namespace {
  actorRole: string;
  canWrite: boolean;
  canApprove: boolean;
  memoryCount: number;
  fileCount: number;
}

export interface BootstrapData {
  actor: ActorIdentity;
  users: User[];
  organizations: Organization[];
  teams: Team[];
  agents: Agent[];
  allNamespacesSummary: Array<{ id: string; name: string; scopeType: string }>;
  accessibleNamespaces: AccessibleNamespace[];
  promptTemplates: PromptTemplate[];
  mcpTools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
}

export interface WorkspaceSnapshot {
  namespace: Namespace;
  membership: NamespaceMember;
  agentPermission: AgentPermission;
  memories: MemoryRecord[];
  handoffs: HandoffRecord[];
  files: FileRecord[];
  fileVersions: FileVersionRecord[];
  fileLocks: FileLockLease[];
  stagedChanges: StagedChange[];
  artifactLinks: ArtifactLink[];
  workflows: WorkflowRecord[];
  tasks: TaskRecord[];
  taskEvents: TaskEventRecord[];
  approvals: ApprovalRequest[];
  auditEvents: AuditEvent[];
}

export interface SearchResponse {
  results: RankedMemory[];
  excluded: RankedMemory[];
  usedTokens: number;
  totalCandidateTokens: number;
  discoveries: DiscoveryPreview[];
}

export interface ExtractionResponse {
  candidates: ExtractionCandidate[];
  discardedCount: number;
  totalRedactions: number;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const LOCAL_STORAGE_KEY = 'amf_device_store_v1';

function loadBrowserDb(): AmfDatabase {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AmfDatabase;
        if (parsed && Array.isArray(parsed.namespaces) && Array.isArray(parsed.memories)) {
          return parsed;
        }
      }
    }
  } catch {
    // Fallback cleanly to deterministic seed data when localStorage is unavailable
  }
  const seeded = createSeedDatabase();
  saveBrowserDb(seeded);
  return seeded;
}

function saveBrowserDb(db: AmfDatabase): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(db));
    }
  } catch {
    // Non-fatal if storage quota is full or disabled
  }
}

const localService = new AmfService(loadBrowserDb(), saveBrowserDb);

async function execLocal<T>(fn: () => T): Promise<T> {
  try {
    return fn();
  } catch (err) {
    if (err instanceof AmfError) {
      throw new ApiError(err.statusCode, err.code, err.message);
    }
    throw err;
  }
}

/**
 * Device-local API implementation:
 * Every visitor's workspace lives exclusively in their own browser's localStorage
 * so a public GitHub repo / static deploy never shares or leaks data between users.
 * The real Express server (`/mcp` + `/api/*`) and STDIO MCP server (`npm run mcp:stdio`)
 * share the exact same `AmfService` and `handleMcpRequest` engine.
 */
export const amfApi = {
  bootstrap: (actor: ActorIdentity) =>
    execLocal<BootstrapData>(() => {
      const currentDb = localService.getDatabase();
      return {
        actor,
        users: currentDb.users,
        organizations: currentDb.organizations,
        teams: currentDb.teams,
        agents: currentDb.agents,
        allNamespacesSummary: currentDb.namespaces.map((n) => ({
          id: n.id,
          name: n.name,
          scopeType: n.scopeType,
        })),
        accessibleNamespaces: localService.listNamespaces(actor),
        promptTemplates: PROMPT_TEMPLATES,
        mcpTools: MCP_TOOLS,
      };
    }),

  snapshot: (actor: ActorIdentity, nsId: string) =>
    execLocal<WorkspaceSnapshot>(() => localService.getWorkspaceSnapshot(actor, nsId) as WorkspaceSnapshot),

  search: (actor: ActorIdentity, nsId: string, q: string, layer: string, budget: number, includeSuperseded: boolean) =>
    execLocal<SearchResponse>(() =>
      localService.searchMemories(actor, nsId, q, {
        layer: layer as MemoryLayer | 'all',
        tokenBudget: budget,
        includeSuperseded,
      }),
    ),

  assembleContext: (actor: ActorIdentity, payload: { namespaceId: string; taskQuery: string; tokenBudget: number; outputContract?: string }) =>
    execLocal<ContextPacket>(() =>
      localService.getContextPacket(actor, payload.namespaceId, payload.taskQuery, payload.tokenBudget, {
        outputContract: payload.outputContract,
      }),
    ),

  saveMemory: (
    actor: ActorIdentity,
    payload: {
      namespaceId: string;
      memoryLayer: MemoryLayer;
      kind: MemoryKind;
      title: string;
      content: string;
      visibility: VisibilityScope;
      trustLevel: TrustLevel;
      tags?: string[];
      sourceRef?: string;
      importance?: number;
      confidence?: number;
    },
  ) => execLocal(() => localService.saveMemory(actor, payload)),

  updateMemory: (
    actor: ActorIdentity,
    memoryId: string,
    payload: {
      expectedVersion: number;
      title?: string;
      content?: string;
      trustLevel?: TrustLevel;
      supersede?: boolean;
    },
  ) => execLocal<MemoryRecord>(() => localService.updateMemory(actor, memoryId, payload)),

  deleteMemory: (actor: ActorIdentity, memoryId: string) =>
    execLocal<{ deletedId: string }>(() => localService.deleteMemory(actor, memoryId)),

  promoteMemory: (
    actor: ActorIdentity,
    memoryId: string,
    payload: { targetNamespaceId: string; targetVisibility: VisibilityScope },
  ) =>
    execLocal<ApprovalRequest | MemoryRecord>(() =>
      localService.proposeMemoryPromotion(actor, memoryId, payload.targetNamespaceId, payload.targetVisibility),
    ),

  createHandoff: (
    actor: ActorIdentity,
    payload: {
      namespaceId: string;
      targetAgentLabel: string;
      summary: string;
      decisions: string[];
      filesChanged: string[];
      testResults: { passed: number; failed: number; notes: string };
      blockers: string[];
      nextSteps: string[];
      visibility: VisibilityScope;
    },
  ) => execLocal<HandoffRecord>(() => localService.createHandoff(actor, payload)),

  extract: (actor: ActorIdentity, namespaceId: string, transcript: string) =>
    execLocal<ExtractionResponse>(() => localService.extractFromTranscript(actor, namespaceId, transcript)),

  acquireLease: (actor: ActorIdentity, fileId: string, durationMinutes = 30) =>
    execLocal<FileLockLease>(() => localService.acquireFileLease(actor, fileId, durationMinutes)),

  releaseLease: (actor: ActorIdentity, fileId: string) =>
    execLocal<{ released: boolean }>(() => localService.releaseFileLease(actor, fileId)),

  stageChange: (
    actor: ActorIdentity,
    fileId: string,
    payload: {
      baseVersion: string;
      lineStart: number;
      lineEnd: number;
      summary: string;
      proposedContent: string;
    },
  ) => execLocal<StagedChange>(() => localService.stageFileChange(actor, { fileId, ...payload })),

  commitStaged: (actor: ActorIdentity, stagedId: string) =>
    execLocal<{ file: FileRecord; staged: StagedChange }>(() => localService.commitStagedChange(actor, stagedId)),

  createWorkflow: (actor: ActorIdentity, payload: { namespaceId: string; title: string; objective: string; idempotencyKey?: string }) =>
    execLocal<{ workflow: WorkflowRecord; deduplicated: boolean }>(() => localService.createWorkflow(actor, payload)),

  createTask: (
    actor: ActorIdentity,
    payload: {
      workflowId: string;
      namespaceId: string;
      title: string;
      description: string;
      dependsOnTaskIds?: string[];
      inputFileIds?: string[];
      requiresApproval?: boolean;
    },
  ) => execLocal<{ task: TaskRecord; deduplicated: boolean }>(() => localService.createTask(actor, payload)),

  updateTask: (actor: ActorIdentity, taskId: string, payload: { status: TaskRecord['status']; note?: string }) =>
    execLocal<TaskRecord>(() => localService.updateTaskStatus(actor, taskId, payload.status, payload.note)),

  reviewApproval: (actor: ActorIdentity, approvalId: string, decision: 'approved' | 'rejected') =>
    execLocal<ApprovalRequest>(() => localService.reviewApproval(actor, approvalId, decision)),

  registerAgent: (
    actor: ActorIdentity,
    payload: {
      name: string;
      provider: string;
      capabilities: string[];
      transport: 'stdio' | 'streamable_http';
      namespaceIds: string[];
    },
  ) => execLocal<Agent>(() => localService.registerAgent(actor, payload)),

  setAgentStatus: (actor: ActorIdentity, agentId: string, status: Agent['status']) =>
    execLocal<Agent>(() => localService.setAgentStatus(actor, agentId, status)),

  callMcp: (actor: ActorIdentity, payload: { jsonrpc: '2.0'; id: number; method: string; params?: Record<string, unknown> }) =>
    execLocal<Record<string, unknown>>(() =>
      handleMcpRequest(localService, actor, payload as JsonRpcRequest) as unknown as Record<string, unknown>,
    ),

  getSchemaSql: async (): Promise<string> => {
    try {
      const res = await fetch('/api/schema');
      if (res.ok) {
        return await res.text();
      }
    } catch {
      // Static deploy without Express server
    }
    return '-- Full 27-table PostgreSQL + RLS migration is included in this repository at:\n--   migrations/001_initial_schema.sql\n-- Paste that file into Supabase SQL Editor if you later upgrade from device-local storage to cloud Postgres.';
  },

  exportLocalJson: (): string => JSON.stringify(localService.getDatabase(), null, 2),

  importLocalJson: (jsonText: string): void => {
    const parsed = JSON.parse(jsonText) as AmfDatabase;
    const requiredArrays: Array<keyof AmfDatabase> = [
      'users',
      'organizations',
      'memberships',
      'teams',
      'namespaces',
      'namespaceMembers',
      'agents',
      'agentPermissions',
      'memories',
      'handoffs',
      'fileSources',
      'files',
      'fileVersions',
      'fileLocks',
      'stagedChanges',
      'artifactLinks',
      'workflows',
      'tasks',
      'taskEvents',
      'approvalRequests',
      'auditEvents',
    ];
    if (!parsed || typeof parsed !== 'object' || !requiredArrays.every((k) => Array.isArray(parsed[k]))) {
      throw new Error('Invalid Cairn backup JSON: missing required workspace collections.');
    }
    localService.replaceDatabase(parsed);
  },

  getSyncStatus: async (): Promise<{
    configured: boolean;
    provider: 'supabase';
    mode: 'device_local' | 'supabase_team';
    projectHost: string | null;
    table: string;
    lastSyncedAt: string | null;
    lastSyncedNamespaceId: string | null;
  }> => {
    try {
      const res = await fetch('/api/sync/status');
      if (res.ok) return (await res.json()) as {
        configured: boolean;
        provider: 'supabase';
        mode: 'device_local' | 'supabase_team';
        projectHost: string | null;
        table: string;
        lastSyncedAt: string | null;
        lastSyncedNamespaceId: string | null;
      };
    } catch {
      // Static deploy without Express server
    }
    return {
      configured: false,
      provider: 'supabase',
      mode: 'device_local',
      projectHost: null,
      table: 'cairn_workspace_snapshots',
      lastSyncedAt: null,
      lastSyncedNamespaceId: null,
    };
  },

  getSyncSchemaSql: async (): Promise<string> => {
    try {
      const res = await fetch('/api/schema/sync');
      if (res.ok) return await res.text();
    } catch {
      // Static deploy fallback
    }
    return '-- Optional team snapshot sync table is included at:\n--   migrations/002_team_sync_snapshots.sql\n-- Run it in Supabase SQL Editor, then set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.';
  },

  pushTeamSync: async (actor: ActorIdentity, namespaceId: string) => {
    const snap = localService.getWorkspaceSnapshot(actor, namespaceId);
    if (!snap.namespace) {
      throw new ApiError(404, 'NOT_FOUND', `Namespace "${namespaceId}" not found.`);
    }
    if (snap.namespace.scopeType === 'personal') {
      throw new ApiError(403, 'PERSONAL_NAMESPACE_LOCAL_ONLY', 'Personal namespaces stay strictly device-local and are never pushed to team sync.');
    }
    const payload = {
      memories: snap.memories,
      handoffs: snap.handoffs,
      files: snap.files,
      fileVersions: snap.fileVersions,
      fileLocks: snap.fileLocks,
      stagedChanges: snap.stagedChanges,
      artifactLinks: snap.artifactLinks,
      workflows: snap.workflows,
      tasks: snap.tasks,
      taskEvents: snap.taskEvents,
      approvals: snap.approvals,
      auditEvents: snap.auditEvents,
    };
    const res = await fetch('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Cairn-User-Id': actor.userId,
        'X-Cairn-Agent-Id': actor.agentId,
      },
      body: JSON.stringify({
        namespaceId: snap.namespace.id,
        scopeType: snap.namespace.scopeType,
        namespaceName: snap.namespace.name,
        payload,
      }),
    });
    const data = await res.json().catch(() => ({})) as { message?: string; snapshot?: { updatedAt: string }; status?: unknown };
    if (!res.ok) {
      throw new ApiError(res.status, 'SYNC_PUSH_FAILED', data.message || `Sync push failed (${res.status}).`);
    }
    return data;
  },

  pullTeamSync: async (actor: ActorIdentity, namespaceId: string) => {
    const res = await fetch(`/api/sync/pull/${encodeURIComponent(namespaceId)}`, {
      headers: {
        'X-Cairn-User-Id': actor.userId,
        'X-Cairn-Agent-Id': actor.agentId,
      },
    });
    const data = await res.json().catch(() => ({})) as {
      message?: string;
      snapshot?: { namespaceId: string; updatedAt: string; payload: Partial<WorkspaceSnapshot> } | null;
    };
    if (!res.ok) {
      throw new ApiError(res.status, 'SYNC_PULL_FAILED', data.message || `Sync pull failed (${res.status}).`);
    }
    if (data.snapshot && data.snapshot.payload) {
      const db = localService.getDatabase();
      const nsId = data.snapshot.namespaceId;
      const p = data.snapshot.payload;
      const next: AmfDatabase = {
        ...db,
        memories: Array.isArray(p.memories) ? [...db.memories.filter((m) => m.namespaceId !== nsId), ...p.memories] : db.memories,
        handoffs: Array.isArray(p.handoffs) ? [...db.handoffs.filter((h) => h.namespaceId !== nsId), ...p.handoffs] : db.handoffs,
        workflows: Array.isArray(p.workflows) ? [...db.workflows.filter((w) => w.namespaceId !== nsId), ...p.workflows] : db.workflows,
        tasks: Array.isArray(p.tasks) ? [...db.tasks.filter((t) => t.namespaceId !== nsId), ...p.tasks] : db.tasks,
        approvalRequests: Array.isArray(p.approvals)
          ? [...db.approvalRequests.filter((a) => a.namespaceId !== nsId), ...p.approvals]
          : db.approvalRequests,
        auditEvents: Array.isArray(p.auditEvents)
          ? [...db.auditEvents.filter((e) => e.namespaceId !== nsId), ...p.auditEvents]
          : db.auditEvents,
      };
      localService.replaceDatabase(next);
    }
    return data;
  },

  resetDemo: (_actor: ActorIdentity) =>
    execLocal<{ ok: boolean }>(() => {
      localService.replaceDatabase(createSeedDatabase());
      return { ok: true };
    }),
};
