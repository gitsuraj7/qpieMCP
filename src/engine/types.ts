export type NamespaceScopeType = 'personal' | 'organization' | 'team' | 'project';
export type VisibilityScope = 'private' | 'project' | 'team' | 'organization';
export type MemoryLayer = 'semantic' | 'episodic' | 'procedural' | 'working';
export type MemoryKind =
  | 'fact'
  | 'decision'
  | 'failure'
  | 'convention'
  | 'procedure'
  | 'task_state'
  | 'preference';
export type TrustLevel = 'verified' | 'observed' | 'inferred';
export type MemoryStatus = 'active' | 'proposed' | 'superseded' | 'archived';
export type ApprovalStatus = 'proposed' | 'approved' | 'rejected';
export type AgentStatus = 'active' | 'disconnected' | 'revoked';
export type FileProvider =
  | 'github'
  | 'google_drive'
  | 'onedrive'
  | 'sharepoint'
  | 'local_workspace';
export type TaskStatus =
  | 'pending'
  | 'ready'
  | 'in_progress'
  | 'staged'
  | 'awaiting_approval'
  | 'completed'
  | 'interrupted'
  | 'blocked';
export type ApprovalRequestType =
  | 'memory_promotion'
  | 'file_commit'
  | 'conflict_resolution'
  | 'access_request';

export interface User {
  id: string;
  email: string;
  displayName: string;
  roleTitle: string;
  createdAt: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  policies: string[];
  createdAt: string;
}

export interface Membership {
  id: string;
  organizationId: string;
  userId: string;
  role: 'owner' | 'admin' | 'lead' | 'member' | 'viewer';
  status: 'active' | 'suspended' | 'revoked';
}

export interface Team {
  id: string;
  organizationId: string;
  name: string;
  description: string;
}

export interface NamespacePolicy {
  autoShareProjectFacts: boolean;
  requireApprovalForTeamPromotion: boolean;
  requireApprovalForOrgPromotion: boolean;
  requireApprovalForFileCommit: boolean;
}

export interface Namespace {
  id: string;
  scopeType: NamespaceScopeType;
  name: string;
  description: string;
  ownerUserId: string | null;
  organizationId: string | null;
  teamId: string | null;
  parentNamespaceId: string | null;
  charter: string;
  stack: string[];
  conventions: string[];
  policy: NamespacePolicy;
  createdAt: string;
}

export interface NamespaceMember {
  namespaceId: string;
  userId: string;
  role: 'owner' | 'admin' | 'editor' | 'reviewer' | 'viewer';
  canRead: boolean;
  canWrite: boolean;
  canPromote: boolean;
  canApprove: boolean;
}

export interface Agent {
  id: string;
  name: string;
  provider: string;
  ownerUserId: string;
  organizationId: string | null;
  capabilities: string[];
  transport: 'stdio' | 'streamable_http';
  status: AgentStatus;
  version: string;
  createdAt: string;
}

export interface AgentPermission {
  agentId: string;
  namespaceId: string;
  canReadMemory: boolean;
  canWriteMemory: boolean;
  canDeleteMemory: boolean;
  canStageFiles: boolean;
  canCommitFiles: boolean;
  canExecuteTasks: boolean;
}

export interface ActorIdentity {
  userId: string;
  agentId: string;
}

export interface ConflictSummary {
  conflictingMemoryId: string;
  conflictingTitle: string;
  reason: string;
  severity: 'high' | 'medium';
  resolutionHint: string;
}

export interface MemoryRecord {
  id: string;
  namespaceId: string;
  memoryLayer: MemoryLayer;
  kind: MemoryKind;
  title: string;
  content: string;
  sourceRef: string;
  createdByUserId: string;
  createdByAgentId: string;
  visibility: VisibilityScope;
  approvalStatus: ApprovalStatus;
  trustLevel: TrustLevel;
  confidence: number;
  importance: number;
  status: MemoryStatus;
  version: number;
  supersedesId: string | null;
  tags: string[];
  linkedFileIds: string[];
  redactionsApplied: number;
  injectionRiskDetected: boolean;
  conflictWithId: string | null;
  metadata: Record<string, string | number | boolean>;
  validFrom: string;
  validUntil: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RankedMemory {
  memory: MemoryRecord;
  score: number;
  breakdown: {
    relevance: number;
    importance: number;
    confidence: number;
    recency: number;
  };
  estimatedTokens: number;
  included: boolean;
  reason: string;
}

export interface HandoffRecord {
  id: string;
  namespaceId: string;
  taskId: string | null;
  sourceUserId: string;
  sourceAgentId: string;
  targetAgentLabel: string;
  targetUserId: string | null;
  summary: string;
  decisions: string[];
  filesChanged: string[];
  testResults: {
    passed: number;
    failed: number;
    notes: string;
  };
  blockers: string[];
  nextSteps: string[];
  visibility: VisibilityScope;
  createdAt: string;
}

export interface FileSource {
  id: string;
  namespaceId: string;
  provider: FileProvider;
  displayName: string;
  rootUri: string;
}

export interface FileVersionRecord {
  id: string;
  fileId: string;
  versionRef: string;
  contentHash: string;
  summary: string;
  lineCount: number;
  sampleContent: string;
  createdByAgentId: string;
  createdAt: string;
}

export interface FileLockLease {
  fileId: string;
  ownerAgentId: string;
  ownerUserId: string;
  taskId: string | null;
  baseVersion: string;
  acquiredAt: string;
  expiresAt: string;
}

export interface FileRecord {
  id: string;
  namespaceId: string;
  sourceId: string;
  provider: FileProvider;
  providerFileId: string;
  path: string;
  title: string;
  mimeType: string;
  currentVersion: string;
  contentHash: string;
  accessScope: VisibilityScope;
  status: 'active' | 'locked' | 'archived';
  lastModifiedByAgentId: string;
  lastModifiedAt: string;
}

export interface StagedChange {
  id: string;
  fileId: string;
  namespaceId: string;
  taskId: string | null;
  baseVersion: string;
  lineStart: number;
  lineEnd: number;
  summary: string;
  proposedContent: string;
  stagedByUserId: string;
  stagedByAgentId: string;
  status: 'staged' | 'conflict' | 'awaiting_approval' | 'committed' | 'rejected';
  conflictDetails: string | null;
  createdAt: string;
}

export interface ArtifactLink {
  id: string;
  sourceFileId: string;
  outputFileId: string;
  relationType: 'derived_from' | 'generated_by' | 'validated_by' | 'depends_on';
  taskId: string | null;
  createdAt: string;
}

export interface WorkflowRecord {
  id: string;
  namespaceId: string;
  title: string;
  objective: string;
  status: 'draft' | 'active' | 'blocked' | 'completed' | 'cancelled';
  idempotencyKey: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface TaskRecord {
  id: string;
  workflowId: string;
  namespaceId: string;
  title: string;
  description: string;
  status: TaskStatus;
  accountableAgentId: string | null;
  ownerUserId: string;
  dependsOnTaskIds: string[];
  inputFilePins: Array<{ fileId: string; pinnedVersion: string }>;
  outputFileIds: string[];
  acceptanceCriteria: string[];
  outputDestination: string;
  requiresApproval: boolean;
  idempotencyKey: string | null;
  interruptionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskEventRecord {
  id: string;
  taskId: string;
  actorAgentId: string | null;
  eventType: string;
  message: string;
  createdAt: string;
}

export interface ApprovalRequest {
  id: string;
  namespaceId: string;
  requestType: ApprovalRequestType;
  targetEntityId: string;
  requestedByUserId: string;
  requestedByAgentId: string;
  summary: string;
  payload: Record<string, string | number | boolean | null>;
  status: 'pending' | 'approved' | 'rejected';
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  namespaceId: string | null;
  entityType: string;
  entityId: string;
  actorUserId: string;
  actorAgentId: string;
  operation: string;
  previousVersion: number | null;
  newVersion: number | null;
  details: string;
  createdAt: string;
}

export interface DiscoveryPreview {
  memoryId: string;
  title: string;
  sourceNamespaceName: string;
  sourceTeamName: string;
  memoryLayer: MemoryLayer;
  trustLevel: TrustLevel;
  updatedAt: string;
  access: 'preview_only';
  actionRequired: string;
}

export interface PromptLayer {
  code: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'L8' | 'L9';
  name: string;
  authority: 'highest' | 'policy' | 'identity' | 'workspace' | 'artifact' | 'orchestration' | 'role' | 'untrusted_data' | 'task' | 'contract';
  content: string;
  estimatedTokens: number;
}

export interface ContextPacket {
  namespaceId: string;
  namespaceName: string;
  query: string;
  tokenBudget: number;
  usedMemoryTokens: number;
  totalCandidateTokens: number;
  layers: PromptLayer[];
  selectedMemories: RankedMemory[];
  excludedMemories: RankedMemory[];
  activeConflicts: ConflictSummary[];
  recentHandoffs: HandoffRecord[];
  assembledPrompt: string;
  generatedAt: string;
}

export interface ExtractionCandidate {
  id: string;
  title: string;
  content: string;
  memoryLayer: MemoryLayer;
  kind: MemoryKind;
  trustLevel: TrustLevel;
  recommendedScope: VisibilityScope;
  confidence: number;
  importance: number;
  tags: string[];
  redactionsApplied: number;
  injectionRiskDetected: boolean;
  reason: string;
  duplicateOfId: string | null;
  conflictWithId: string | null;
}

export interface AmfDatabase {
  users: User[];
  organizations: Organization[];
  memberships: Membership[];
  teams: Team[];
  namespaces: Namespace[];
  namespaceMembers: NamespaceMember[];
  agents: Agent[];
  agentPermissions: AgentPermission[];
  memories: MemoryRecord[];
  handoffs: HandoffRecord[];
  fileSources: FileSource[];
  files: FileRecord[];
  fileVersions: FileVersionRecord[];
  fileLocks: FileLockLease[];
  stagedChanges: StagedChange[];
  artifactLinks: ArtifactLink[];
  workflows: WorkflowRecord[];
  tasks: TaskRecord[];
  taskEvents: TaskEventRecord[];
  approvalRequests: ApprovalRequest[];
  auditEvents: AuditEvent[];
}
