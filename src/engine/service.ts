import { makeId, shortHash } from './id';
import type {
  ActorIdentity,
  Agent,
  AmfDatabase,
  ApprovalRequest,
  AuditEvent,
  ContextPacket,
  DiscoveryPreview,
  FileRecord,
  HandoffRecord,
  MemoryKind,
  MemoryLayer,
  MemoryRecord,
  RankedMemory,
  StagedChange,
  TaskRecord,
  TrustLevel,
  VisibilityScope,
  WorkflowRecord,
} from './types';
import {
  authorizeNamespaceAccess,
  canViewMemoryRecord,
  detectPromptInjection,
  listAccessibleNamespaces,
  redactSecrets,
} from './security';
import {
  detectContradictions,
  discoverCrossTeamKnowledge,
  findDuplicateMemory,
  rankAndBudgetMemories,
} from './memory';
import { assembleTenLayerContext } from './prompts';
import { extractSalientMemories } from './extractor';

export class AmfError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function sha256Short(input: string): string {
  return shortHash(input);
}

export class AmfService {
  private db: AmfDatabase;
  private onPersist?: (db: AmfDatabase) => void;

  constructor(db: AmfDatabase, onPersist?: (db: AmfDatabase) => void) {
    this.db = db;
    this.onPersist = onPersist;
  }

  getDatabase(): AmfDatabase {
    return this.db;
  }

  replaceDatabase(nextDb: AmfDatabase): void {
    this.db = nextDb;
    this.persist();
  }

  private persist(): void {
    if (this.onPersist) {
      this.onPersist(this.db);
    }
  }

  private recordAudit(entry: Omit<AuditEvent, 'id' | 'createdAt'>): AuditEvent {
    const event: AuditEvent = {
      ...entry,
      id: makeId('aud'),
      createdAt: new Date().toISOString(),
    };
    this.db.auditEvents.unshift(event);
    if (this.db.auditEvents.length > 200) {
      this.db.auditEvents.length = 200;
    }
    return event;
  }

  private assertAuthorized(
    actor: ActorIdentity,
    namespaceId: string,
    operation: Parameters<typeof authorizeNamespaceAccess>[3],
  ) {
    const decision = authorizeNamespaceAccess(this.db, actor, namespaceId, operation);
    if (!decision.allowed) {
      this.recordAudit({
        namespaceId,
        entityType: 'authorization',
        entityId: namespaceId,
        actorUserId: actor.userId,
        actorAgentId: actor.agentId,
        operation: `denied_${operation}`,
        previousVersion: null,
        newVersion: null,
        details: decision.reason,
      });
      this.persist();
      throw new AmfError(403, 'FORBIDDEN', decision.reason);
    }
    return decision;
  }

  assertNamespaceAccess(
    actor: ActorIdentity,
    namespaceId: string,
    operation: Parameters<typeof authorizeNamespaceAccess>[3],
  ) {
    const exists = this.db.namespaces.some((ns) => ns.id === namespaceId);
    if (!exists) {
      throw new AmfError(404, 'NOT_FOUND', `Namespace "${namespaceId}" does not exist.`);
    }
    return this.assertAuthorized(actor, namespaceId, operation);
  }

  listNamespaces(actor: ActorIdentity) {
    return listAccessibleNamespaces(this.db, actor).map((ns) => {
      const auth = authorizeNamespaceAccess(this.db, actor, ns.id, 'read');
      const memoryCount = this.db.memories.filter(
        (m) => m.namespaceId === ns.id && m.status === 'active' && canViewMemoryRecord(m, actor),
      ).length;
      const fileCount = this.db.files.filter((f) => f.namespaceId === ns.id).length;
      return {
        ...ns,
        actorRole: auth.membership?.role ?? 'viewer',
        canWrite: Boolean(auth.membership?.canWrite && auth.agentPermission?.canWriteMemory),
        canApprove: Boolean(auth.membership?.canApprove),
        memoryCount,
        fileCount,
      };
    });
  }

  getWorkspaceSnapshot(actor: ActorIdentity, namespaceId: string) {
    const auth = this.assertAuthorized(actor, namespaceId, 'read');
    const nowMs = Date.now();
    // Clean expired leases automatically
    this.db.fileLocks = this.db.fileLocks.filter((l) => new Date(l.expiresAt).getTime() > nowMs);

    const memories = this.db.memories.filter(
      (m) => m.namespaceId === namespaceId && canViewMemoryRecord(m, actor),
    );
    const handoffs = this.db.handoffs.filter(
      (h) => h.namespaceId === namespaceId && (h.visibility !== 'private' || h.sourceUserId === actor.userId),
    );
    const files = this.db.files.filter((f) => f.namespaceId === namespaceId);
    const fileIds = new Set(files.map((f) => f.id));
    const fileVersions = this.db.fileVersions.filter((v) => fileIds.has(v.fileId));
    const fileLocks = this.db.fileLocks.filter((l) => fileIds.has(l.fileId));
    const stagedChanges = this.db.stagedChanges.filter((sc) => sc.namespaceId === namespaceId);
    const artifactLinks = this.db.artifactLinks.filter(
      (al) => fileIds.has(al.sourceFileId) || fileIds.has(al.outputFileId),
    );
    const workflows = this.db.workflows.filter((w) => w.namespaceId === namespaceId);
    const tasks = this.db.tasks.filter((t) => t.namespaceId === namespaceId);
    const taskIds = new Set(tasks.map((t) => t.id));
    const taskEvents = this.db.taskEvents.filter((te) => taskIds.has(te.taskId));
    const approvals = this.db.approvalRequests.filter((a) => a.namespaceId === namespaceId);
    const auditEvents = this.db.auditEvents
      .filter((e) => e.namespaceId === namespaceId || e.namespaceId === null)
      .slice(0, 40);

    return {
      namespace: auth.namespace,
      membership: auth.membership,
      agentPermission: auth.agentPermission,
      memories,
      handoffs,
      files,
      fileVersions,
      fileLocks,
      stagedChanges,
      artifactLinks,
      workflows,
      tasks,
      taskEvents,
      approvals,
      auditEvents,
    };
  }

  searchMemories(
    actor: ActorIdentity,
    namespaceId: string,
    query: string,
    options?: { layer?: MemoryLayer | 'all'; tokenBudget?: number; includeSuperseded?: boolean },
  ): {
    results: RankedMemory[];
    excluded: RankedMemory[];
    usedTokens: number;
    totalCandidateTokens: number;
    discoveries: DiscoveryPreview[];
  } {
    this.assertAuthorized(actor, namespaceId, 'read');
    const accessibleIds = new Set(listAccessibleNamespaces(this.db, actor).map((n) => n.id));
    const candidates = this.db.memories.filter(
      (m) => m.namespaceId === namespaceId && canViewMemoryRecord(m, actor),
    );

    const ranked = rankAndBudgetMemories(candidates, query, options?.tokenBudget ?? 2400, {
      layerFilter: options?.layer ?? 'all',
      includeSuperseded: options?.includeSuperseded ?? false,
    });

    const discoveries = discoverCrossTeamKnowledge(this.db, actor, query, accessibleIds);

    return {
      results: ranked.selected,
      excluded: ranked.excluded,
      usedTokens: ranked.usedTokens,
      totalCandidateTokens: ranked.totalCandidateTokens,
      discoveries,
    };
  }

  getContextPacket(
    actor: ActorIdentity,
    namespaceId: string,
    query: string,
    tokenBudget: number = 1200,
    options?: { outputContract?: string; taskId?: string },
  ): ContextPacket {
    this.assertAuthorized(actor, namespaceId, 'read');
    const packet = assembleTenLayerContext(this.db, actor, namespaceId, query, tokenBudget, options);
    this.recordAudit({
      namespaceId,
      entityType: 'context_packet',
      entityId: namespaceId,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'assemble',
      previousVersion: null,
      newVersion: null,
      details: `Assembled 10-layer context (${packet.selectedMemories.length} kept, ${packet.excludedMemories.length} excluded, ${packet.usedMemoryTokens}/${tokenBudget} memory tokens).`,
    });
    this.persist();
    return packet;
  }

  saveMemory(
    actor: ActorIdentity,
    input: {
      namespaceId: string;
      memoryLayer: MemoryLayer;
      kind: MemoryKind;
      title: string;
      content: string;
      visibility: VisibilityScope;
      trustLevel: TrustLevel;
      confidence?: number;
      importance?: number;
      tags?: string[];
      sourceRef?: string;
      linkedFileIds?: string[];
      allowConflictOverride?: boolean;
    },
  ): {
    memory: MemoryRecord;
    conflicts: ReturnType<typeof detectContradictions>;
    duplicate: MemoryRecord | null;
    redactionsApplied: number;
    injectionRiskDetected: boolean;
  } {
    this.assertAuthorized(actor, input.namespaceId, 'write');

    const rawTitle = input.title.trim();
    const rawContent = input.content.trim();
    if (rawTitle.length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Memory title must be at least 2 characters.');
    }
    if (rawContent.length < 4) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Memory content must be at least 4 characters.');
    }

    const titleClean = redactSecrets(rawTitle);
    const contentClean = redactSecrets(rawContent);
    const redactionsApplied = titleClean.redactionsApplied + contentClean.redactionsApplied;
    const injectionRiskDetected =
      detectPromptInjection(titleClean.sanitizedText) ||
      detectPromptInjection(contentClean.sanitizedText);

    const tags = (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
    const conflicts = detectContradictions(
      {
        title: titleClean.sanitizedText,
        content: contentClean.sanitizedText,
        trustLevel: input.trustLevel,
        namespaceId: input.namespaceId,
        tags,
      },
      this.db.memories,
    );
    const duplicate = findDuplicateMemory(
      {
        title: titleClean.sanitizedText,
        content: contentClean.sanitizedText,
        namespaceId: input.namespaceId,
      },
      this.db.memories,
    );

    const ns = this.db.namespaces.find((n) => n.id === input.namespaceId)!;
    const effectiveVisibility: VisibilityScope =
      ns.scopeType === 'personal' ? 'private' : injectionRiskDetected ? 'private' : input.visibility;

    const now = new Date().toISOString();
    const record: MemoryRecord = {
      id: makeId('mem'),
      namespaceId: input.namespaceId,
      memoryLayer: input.memoryLayer,
      kind: input.kind,
      title: titleClean.sanitizedText,
      content: contentClean.sanitizedText,
      sourceRef: input.sourceRef?.trim() || `${actor.agentId} direct write`,
      createdByUserId: actor.userId,
      createdByAgentId: actor.agentId,
      visibility: effectiveVisibility,
      approvalStatus: injectionRiskDetected ? 'proposed' : 'approved',
      trustLevel: injectionRiskDetected ? 'inferred' : input.trustLevel,
      confidence: Math.min(1, Math.max(0, input.confidence ?? 0.85)),
      importance: Math.min(1, Math.max(0, input.importance ?? 0.75)),
      status: 'active',
      version: 1,
      supersedesId: null,
      tags,
      linkedFileIds: input.linkedFileIds ?? [],
      redactionsApplied,
      injectionRiskDetected,
      conflictWithId: conflicts[0]?.conflictingMemoryId ?? null,
      metadata: {},
      validFrom: now,
      validUntil: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.db.memories.unshift(record);
    this.recordAudit({
      namespaceId: input.namespaceId,
      entityType: 'memory',
      entityId: record.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'create',
      previousVersion: null,
      newVersion: 1,
      details: `Saved ${record.memoryLayer}/${record.kind} memory "${record.title}"` +
        (redactionsApplied > 0 ? ` (${redactionsApplied} secret(s) redacted)` : '') +
        (injectionRiskDetected ? ' [injection text fenced]' : '') +
        (conflicts.length > 0 ? ` [${conflicts.length} conflict(s) flagged]` : ''),
    });
    this.persist();

    return { memory: record, conflicts, duplicate, redactionsApplied, injectionRiskDetected };
  }

  updateMemory(
    actor: ActorIdentity,
    memoryId: string,
    input: {
      expectedVersion: number;
      title?: string;
      content?: string;
      trustLevel?: TrustLevel;
      importance?: number;
      confidence?: number;
      supersede?: boolean;
    },
  ): MemoryRecord {
    const existing = this.db.memories.find((m) => m.id === memoryId);
    if (!existing) {
      throw new AmfError(404, 'NOT_FOUND', `Memory "${memoryId}" not found.`);
    }
    this.assertAuthorized(actor, existing.namespaceId, 'write');
    if (existing.visibility === 'private' && existing.createdByUserId !== actor.userId) {
      throw new AmfError(403, 'FORBIDDEN', 'Cannot modify another user’s private memory.');
    }

    // Optimistic concurrency check
    if (existing.version !== input.expectedVersion) {
      throw new AmfError(
        409,
        'VERSION_CONFLICT',
        `Optimistic lock failed: expected v${input.expectedVersion}, but record is at v${existing.version}.`,
      );
    }

    // Protect human-verified decision from silent downgrade by inferred claim
    if (
      existing.trustLevel === 'verified' &&
      input.trustLevel === 'inferred' &&
      !input.supersede
    ) {
      throw new AmfError(
        409,
        'VERIFIED_PROTECTED',
        'A verified human decision cannot be overwritten by an inferred claim. Save a proposal or request review.',
      );
    }

    if (existing.status === 'superseded' && input.supersede) {
      throw new AmfError(
        409,
        'ALREADY_SUPERSEDED',
        `"${existing.title}" (v${existing.version}) has already been superseded. Supersede the latest active version instead.`,
      );
    }

    const now = new Date().toISOString();
    const trimmedTitle = input.title !== undefined ? input.title.trim() : undefined;
    const trimmedContent = input.content !== undefined ? input.content.trim() : undefined;
    if (trimmedTitle !== undefined && trimmedTitle.length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Memory title must be at least 2 characters.');
    }
    if (trimmedContent !== undefined && trimmedContent.length < 4) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Memory content must be at least 4 characters.');
    }

    const titleClean = trimmedTitle !== undefined ? redactSecrets(trimmedTitle) : null;
    const contentClean = trimmedContent !== undefined ? redactSecrets(trimmedContent) : null;
    const newTitle = titleClean ? titleClean.sanitizedText : existing.title;
    const newContent = contentClean ? contentClean.sanitizedText : existing.content;
    const extraRedactions = (titleClean?.redactionsApplied ?? 0) + (contentClean?.redactionsApplied ?? 0);
    const injectionFlag = detectPromptInjection(newTitle) || detectPromptInjection(newContent);

    if (input.supersede) {
      existing.status = 'superseded';
      existing.validUntil = now;
      existing.updatedAt = now;

      const replacement: MemoryRecord = {
        ...existing,
        id: makeId('mem'),
        title: newTitle,
        content: newContent,
        visibility: injectionFlag ? 'private' : existing.visibility,
        approvalStatus: injectionFlag ? 'proposed' : existing.approvalStatus,
        trustLevel: injectionFlag ? 'inferred' : (input.trustLevel ?? existing.trustLevel),
        importance: input.importance ?? existing.importance,
        confidence: input.confidence ?? existing.confidence,
        redactionsApplied: existing.redactionsApplied + extraRedactions,
        status: 'active',
        version: existing.version + 1,
        supersedesId: existing.id,
        injectionRiskDetected: injectionFlag,
        createdByUserId: actor.userId,
        createdByAgentId: actor.agentId,
        validFrom: now,
        validUntil: null,
        createdAt: now,
        updatedAt: now,
      };
      this.db.memories.unshift(replacement);
      this.recordAudit({
        namespaceId: existing.namespaceId,
        entityType: 'memory',
        entityId: replacement.id,
        actorUserId: actor.userId,
        actorAgentId: actor.agentId,
        operation: 'supersede',
        previousVersion: existing.version,
        newVersion: replacement.version,
        details: `Superseded "${existing.title}" (v${existing.version}) with v${replacement.version}.`,
      });
      this.persist();
      return replacement;
    }

    const prevVersion = existing.version;
    existing.title = newTitle;
    existing.content = newContent;
    if (injectionFlag) {
      existing.visibility = 'private';
      existing.approvalStatus = 'proposed';
      existing.trustLevel = 'inferred';
    } else {
      existing.trustLevel = input.trustLevel ?? existing.trustLevel;
    }
    existing.importance = input.importance ?? existing.importance;
    existing.confidence = input.confidence ?? existing.confidence;
    existing.redactionsApplied += extraRedactions;
    existing.injectionRiskDetected = injectionFlag;
    existing.version += 1;
    existing.updatedAt = now;

    this.recordAudit({
      namespaceId: existing.namespaceId,
      entityType: 'memory',
      entityId: existing.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'update',
      previousVersion: prevVersion,
      newVersion: existing.version,
      details: `Updated "${existing.title}" from v${prevVersion} to v${existing.version}.`,
    });
    this.persist();
    return existing;
  }

  deleteMemory(actor: ActorIdentity, memoryId: string): { deletedId: string } {
    const idx = this.db.memories.findIndex((m) => m.id === memoryId);
    if (idx === -1) {
      throw new AmfError(404, 'NOT_FOUND', `Memory "${memoryId}" not found.`);
    }
    const record = this.db.memories[idx];
    this.assertAuthorized(actor, record.namespaceId, 'delete');
    if (record.visibility === 'private' && record.createdByUserId !== actor.userId) {
      throw new AmfError(403, 'FORBIDDEN', 'Cannot delete another user’s private memory.');
    }

    this.db.memories.splice(idx, 1);
    for (const m of this.db.memories) {
      if (m.conflictWithId === memoryId) {
        m.conflictWithId = null;
      }
    }
    this.recordAudit({
      namespaceId: record.namespaceId,
      entityType: 'memory',
      entityId: memoryId,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'delete',
      previousVersion: record.version,
      newVersion: null,
      details: `Deleted memory "${record.title}".`,
    });
    this.persist();
    return { deletedId: memoryId };
  }

  proposeMemoryPromotion(
    actor: ActorIdentity,
    memoryId: string,
    targetNamespaceId: string,
    targetVisibility: VisibilityScope,
  ): ApprovalRequest | MemoryRecord {
    const source = this.db.memories.find((m) => m.id === memoryId);
    if (!source) throw new AmfError(404, 'NOT_FOUND', 'Memory not found.');
    this.assertAuthorized(actor, source.namespaceId, 'promote');
    if (source.visibility === 'private' && source.createdByUserId !== actor.userId) {
      throw new AmfError(403, 'FORBIDDEN', 'Cannot promote another user’s private record.');
    }
    const targetNs = this.db.namespaces.find((n) => n.id === targetNamespaceId);
    if (!targetNs) throw new AmfError(404, 'NOT_FOUND', 'Target namespace not found.');

    const needsApproval =
      targetVisibility === 'organization'
        ? targetNs.policy.requireApprovalForOrgPromotion
        : targetVisibility === 'team'
          ? targetNs.policy.requireApprovalForTeamPromotion
          : false;

    if (needsApproval) {
      const req: ApprovalRequest = {
        id: makeId('appr'),
        namespaceId: source.namespaceId,
        requestType: 'memory_promotion',
        targetEntityId: source.id,
        requestedByUserId: actor.userId,
        requestedByAgentId: actor.agentId,
        summary: `Promote "${source.title}" to ${targetNs.name} (${targetVisibility}).`,
        payload: { targetNamespaceId, targetVisibility },
        status: 'pending',
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      };
      this.db.approvalRequests.unshift(req);
      this.recordAudit({
        namespaceId: source.namespaceId,
        entityType: 'approval',
        entityId: req.id,
        actorUserId: actor.userId,
        actorAgentId: actor.agentId,
        operation: 'request_promotion',
        previousVersion: source.version,
        newVersion: null,
        details: req.summary,
      });
      this.persist();
      return req;
    }

    const copied = this.executeMemoryPromotion(source, targetNamespaceId, targetVisibility, actor);
    this.persist();
    return copied;
  }

  private executeMemoryPromotion(
    source: MemoryRecord,
    targetNamespaceId: string,
    targetVisibility: VisibilityScope,
    actor: ActorIdentity,
  ): MemoryRecord {
    const now = new Date().toISOString();
    const promoted: MemoryRecord = {
      ...source,
      id: makeId('mem'),
      namespaceId: targetNamespaceId,
      visibility: targetVisibility,
      approvalStatus: 'approved',
      sourceRef: `${source.sourceRef} (promoted from ${source.namespaceId}/${source.id})`,
      version: 1,
      supersedesId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.memories.unshift(promoted);
    this.recordAudit({
      namespaceId: targetNamespaceId,
      entityType: 'memory',
      entityId: promoted.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'promoted',
      previousVersion: null,
      newVersion: 1,
      details: `Promoted "${source.title}" from ${source.namespaceId} keeping original provenance (${source.createdByUserId}/${source.createdByAgentId}).`,
    });
    return promoted;
  }

  createHandoff(
    actor: ActorIdentity,
    input: {
      namespaceId: string;
      taskId?: string | null;
      targetAgentLabel: string;
      summary: string;
      decisions: string[];
      filesChanged: string[];
      testResults: { passed: number; failed: number; notes: string };
      blockers: string[];
      nextSteps: string[];
      visibility?: VisibilityScope;
    },
  ): HandoffRecord {
    this.assertAuthorized(actor, input.namespaceId, 'write');
    const cleanSummary = input.summary.trim();
    if (cleanSummary.length < 4) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Handoff summary must be at least 4 characters.');
    }
    const ns = this.db.namespaces.find((n) => n.id === input.namespaceId);
    const effectiveVis: VisibilityScope =
      ns?.scopeType === 'personal' ? 'private' : (input.visibility ?? 'project');
    const handoff: HandoffRecord = {
      id: makeId('handoff'),
      namespaceId: input.namespaceId,
      taskId: input.taskId ?? null,
      sourceUserId: actor.userId,
      sourceAgentId: actor.agentId,
      targetAgentLabel: input.targetAgentLabel.trim() || 'Next Authorized Agent',
      targetUserId: null,
      summary: redactSecrets(cleanSummary).sanitizedText,
      decisions: input.decisions.map((d) => redactSecrets(d).sanitizedText),
      filesChanged: input.filesChanged,
      testResults: {
        passed: Math.max(0, Math.floor(Number(input.testResults.passed) || 0)),
        failed: Math.max(0, Math.floor(Number(input.testResults.failed) || 0)),
        notes: input.testResults.notes ?? '',
      },
      blockers: input.blockers.map((b) => redactSecrets(b).sanitizedText),
      nextSteps: input.nextSteps.map((s) => redactSecrets(s).sanitizedText),
      visibility: effectiveVis,
      createdAt: new Date().toISOString(),
    };
    this.db.handoffs.unshift(handoff);
    this.recordAudit({
      namespaceId: input.namespaceId,
      entityType: 'handoff',
      entityId: handoff.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'create',
      previousVersion: null,
      newVersion: 1,
      details: `Handoff to ${handoff.targetAgentLabel}: ${handoff.summary}`,
    });
    this.persist();
    return handoff;
  }

  extractFromTranscript(actor: ActorIdentity, namespaceId: string, transcript: string) {
    this.assertAuthorized(actor, namespaceId, 'read');
    const existing = this.db.memories.filter((m) => m.namespaceId === namespaceId);
    return extractSalientMemories(transcript, namespaceId, existing);
  }

  // ---- File Registry & Concurrency ----

  acquireFileLease(
    actor: ActorIdentity,
    fileId: string,
    durationMinutes: number = 30,
    taskId?: string,
  ) {
    const file = this.db.files.find((f) => f.id === fileId);
    if (!file) throw new AmfError(404, 'NOT_FOUND', `File "${fileId}" not found.`);
    this.assertAuthorized(actor, file.namespaceId, 'stage_file');

    const nowMs = Date.now();
    this.db.fileLocks = this.db.fileLocks.filter((l) => new Date(l.expiresAt).getTime() > nowMs);
    const existingLock = this.db.fileLocks.find((l) => l.fileId === fileId);
    if (existingLock && existingLock.ownerAgentId !== actor.agentId) {
      throw new AmfError(
        409,
        'FILE_LEASED',
        `File "${file.path}" is leased by ${existingLock.ownerAgentId} until ${existingLock.expiresAt}.`,
      );
    }

    const lease = {
      fileId,
      ownerAgentId: actor.agentId,
      ownerUserId: actor.userId,
      taskId: taskId ?? null,
      baseVersion: file.currentVersion,
      acquiredAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + Math.max(1, durationMinutes) * 60 * 1000).toISOString(),
    };
    this.db.fileLocks = this.db.fileLocks.filter((l) => l.fileId !== fileId);
    this.db.fileLocks.push(lease);
    file.status = 'locked';
    this.recordAudit({
      namespaceId: file.namespaceId,
      entityType: 'file_lock',
      entityId: fileId,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: existingLock ? 'renew_lease' : 'acquire_lease',
      previousVersion: null,
      newVersion: null,
      details: `Lease held on ${file.path} (${file.currentVersion}) for ${durationMinutes} min.`,
    });
    this.persist();
    return lease;
  }

  releaseFileLease(actor: ActorIdentity, fileId: string) {
    const file = this.db.files.find((f) => f.id === fileId);
    if (!file) throw new AmfError(404, 'NOT_FOUND', 'File not found.');
    this.assertAuthorized(actor, file.namespaceId, 'stage_file');
    const existing = this.db.fileLocks.find((l) => l.fileId === fileId);
    if (existing && existing.ownerAgentId !== actor.agentId && existing.ownerUserId !== actor.userId) {
      throw new AmfError(403, 'FORBIDDEN', 'Only the lease holder can release this file lease.');
    }
    this.db.fileLocks = this.db.fileLocks.filter((l) => l.fileId !== fileId);
    file.status = 'active';
    this.persist();
    return { released: true };
  }

  stageFileChange(
    actor: ActorIdentity,
    input: {
      fileId: string;
      baseVersion: string;
      lineStart: number;
      lineEnd: number;
      summary: string;
      proposedContent: string;
      taskId?: string | null;
    },
  ): StagedChange {
    const file = this.db.files.find((f) => f.id === input.fileId);
    if (!file) throw new AmfError(404, 'NOT_FOUND', `File "${input.fileId}" not found.`);
    this.assertAuthorized(actor, file.namespaceId, 'stage_file');

    if (input.lineStart < 1 || input.lineEnd < input.lineStart) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Line end must be greater than or equal to line start (starting at line 1).');
    }
    const cleanSummary = input.summary.trim();
    if (cleanSummary.length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Staged change summary must be at least 2 characters.');
    }

    const nowMs = Date.now();
    this.db.fileLocks = this.db.fileLocks.filter((l) => new Date(l.expiresAt).getTime() > nowMs);
    const foreignLock = this.db.fileLocks.find(
      (l) => l.fileId === input.fileId && l.ownerAgentId !== actor.agentId,
    );

    const versionMismatch = input.baseVersion !== file.currentVersion;
    const overlappingStage = this.db.stagedChanges.find(
      (s) =>
        s.fileId === input.fileId &&
        (s.status === 'staged' || s.status === 'awaiting_approval') &&
        input.lineStart <= s.lineEnd &&
        input.lineEnd >= s.lineStart,
    );

    const hasConflict = versionMismatch || Boolean(overlappingStage) || Boolean(foreignLock);
    const conflictDetails = versionMismatch
      ? `Version mismatch: staged against ${input.baseVersion}, authoritative file is at ${file.currentVersion}. Rebase before committing.`
      : overlappingStage
        ? `Overlapping lines (${input.lineStart}–${input.lineEnd}) with active staged change ${overlappingStage.id} (lines ${overlappingStage.lineStart}–${overlappingStage.lineEnd}).`
        : foreignLock
          ? `File is currently leased by ${foreignLock.ownerAgentId} until ${foreignLock.expiresAt}. Wait for lease release before committing.`
          : null;

    const ns = this.db.namespaces.find((n) => n.id === file.namespaceId)!;
    const staged: StagedChange = {
      id: makeId('stage'),
      fileId: file.id,
      namespaceId: file.namespaceId,
      taskId: input.taskId ?? null,
      baseVersion: input.baseVersion,
      lineStart: input.lineStart,
      lineEnd: input.lineEnd,
      summary: redactSecrets(input.summary.trim()).sanitizedText,
      proposedContent: redactSecrets(input.proposedContent).sanitizedText,
      stagedByUserId: actor.userId,
      stagedByAgentId: actor.agentId,
      status: hasConflict
        ? 'conflict'
        : ns.policy.requireApprovalForFileCommit
          ? 'awaiting_approval'
          : 'staged',
      conflictDetails,
      createdAt: new Date().toISOString(),
    };

    this.db.stagedChanges.unshift(staged);
    if (staged.status === 'awaiting_approval') {
      this.db.approvalRequests.unshift({
        id: makeId('appr'),
        namespaceId: file.namespaceId,
        requestType: 'file_commit',
        targetEntityId: staged.id,
        requestedByUserId: actor.userId,
        requestedByAgentId: actor.agentId,
        summary: `Commit staged change on ${file.path} (${input.baseVersion} · lines ${input.lineStart}–${input.lineEnd}): ${staged.summary}`,
        payload: { fileId: file.id, baseVersion: input.baseVersion },
        status: 'pending',
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      });
    }

    this.recordAudit({
      namespaceId: file.namespaceId,
      entityType: 'file_change',
      entityId: staged.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: hasConflict ? 'conflict_detected' : 'staged',
      previousVersion: null,
      newVersion: null,
      details: hasConflict ? conflictDetails! : `Staged change on ${file.path}: ${staged.summary}`,
    });
    this.persist();
    return staged;
  }

  commitStagedChange(actor: ActorIdentity, stagedChangeId: string): { file: FileRecord; staged: StagedChange } {
    const staged = this.db.stagedChanges.find((s) => s.id === stagedChangeId);
    if (!staged) throw new AmfError(404, 'NOT_FOUND', 'Staged change not found.');
    this.assertAuthorized(actor, staged.namespaceId, 'commit_file');

    if (staged.status === 'committed') {
      throw new AmfError(409, 'ALREADY_COMMITTED', `Staged change "${staged.id}" has already been committed.`);
    }
    if (staged.status === 'rejected') {
      throw new AmfError(409, 'REJECTED', `Staged change "${staged.id}" was rejected and cannot be committed.`);
    }
    if (staged.status === 'conflict') {
      throw new AmfError(
        409,
        'VERSION_CONFLICT',
        staged.conflictDetails || `Staged change "${staged.id}" is in conflict state and must be rebased first.`,
      );
    }

    const file = this.db.files.find((f) => f.id === staged.fileId);
    if (!file) throw new AmfError(404, 'NOT_FOUND', 'Authoritative file not found.');

    if (staged.baseVersion !== file.currentVersion) {
      staged.status = 'conflict';
      staged.conflictDetails = `Cannot commit: base version ${staged.baseVersion} is stale (authoritative is ${file.currentVersion}).`;
      this.persist();
      throw new AmfError(409, 'VERSION_CONFLICT', staged.conflictDetails);
    }

    const numericMatch = file.currentVersion.match(/^v(\d+)$/);
    const nextVersion = numericMatch ? `v${Number(numericMatch[1]) + 1}` : `${file.currentVersion}.1`;
    const newHash = sha256Short(`${file.id}:${nextVersion}:${staged.proposedContent}`);
    const now = new Date().toISOString();

    file.currentVersion = nextVersion;
    file.contentHash = newHash;
    file.lastModifiedByAgentId = actor.agentId;
    file.lastModifiedAt = now;
    staged.status = 'committed';

    // Keep linked pending file_commit approval in sync when committed directly
    for (const appr of this.db.approvalRequests) {
      if (appr.requestType === 'file_commit' && appr.targetEntityId === staged.id && appr.status === 'pending') {
        appr.status = 'approved';
        appr.reviewedByUserId = actor.userId;
        appr.reviewedAt = now;
      }
    }

    this.db.fileVersions.unshift({
      id: makeId('fv'),
      fileId: file.id,
      versionRef: nextVersion,
      contentHash: newHash,
      summary: staged.summary,
      lineCount: Math.max(1, staged.proposedContent.split('\n').length),
      sampleContent: staged.proposedContent.slice(0, 400),
      createdByAgentId: actor.agentId,
      createdAt: now,
    });

    this.recordAudit({
      namespaceId: file.namespaceId,
      entityType: 'file_change',
      entityId: file.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'committed',
      previousVersion: null,
      newVersion: null,
      details: `Committed ${staged.id} to ${file.path} -> ${nextVersion}.`,
    });
    this.persist();
    return { file, staged };
  }

  // ---- Workflows, Tasks & Approvals ----

  createWorkflow(
    actor: ActorIdentity,
    input: { namespaceId: string; title: string; objective: string; idempotencyKey?: string },
  ): { workflow: WorkflowRecord; deduplicated: boolean } {
    this.assertAuthorized(actor, input.namespaceId, 'execute_task');
    if (input.idempotencyKey) {
      const existing = this.db.workflows.find((w) => w.idempotencyKey === input.idempotencyKey);
      if (existing) {
        return { workflow: existing, deduplicated: true };
      }
    }
    const workflow: WorkflowRecord = {
      id: makeId('wf'),
      namespaceId: input.namespaceId,
      title: input.title.trim(),
      objective: input.objective.trim(),
      status: 'active',
      idempotencyKey: input.idempotencyKey?.trim() || null,
      createdByUserId: actor.userId,
      createdAt: new Date().toISOString(),
    };
    this.db.workflows.unshift(workflow);
    this.persist();
    return { workflow, deduplicated: false };
  }

  createTask(
    actor: ActorIdentity,
    input: {
      workflowId: string;
      namespaceId: string;
      title: string;
      description: string;
      accountableAgentId?: string | null;
      dependsOnTaskIds?: string[];
      inputFileIds?: string[];
      requiresApproval?: boolean;
      idempotencyKey?: string;
    },
  ): { task: TaskRecord; deduplicated: boolean } {
    this.assertAuthorized(actor, input.namespaceId, 'execute_task');
    if (input.title.trim().length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Task title must be at least 2 characters.');
    }
    if (input.idempotencyKey) {
      const existing = this.db.tasks.find((t) => t.idempotencyKey === input.idempotencyKey);
      if (existing) {
        return { task: existing, deduplicated: true };
      }
    }
    const deps = input.dependsOnTaskIds ?? [];
    const unresolvedDeps = deps.filter((depId) => {
      const depTask = this.db.tasks.find((t) => t.id === depId);
      return !depTask || depTask.status !== 'completed';
    });

    const inputFilePins = (input.inputFileIds ?? [])
      .map((fid) => this.db.files.find((f) => f.id === fid && f.namespaceId === input.namespaceId))
      .filter((f): f is FileRecord => Boolean(f))
      .map((f) => ({ fileId: f.id, pinnedVersion: f.currentVersion }));

    const now = new Date().toISOString();
    const task: TaskRecord = {
      id: makeId('task'),
      workflowId: input.workflowId,
      namespaceId: input.namespaceId,
      title: input.title.trim(),
      description: input.description.trim(),
      status: unresolvedDeps.length > 0 ? 'blocked' : 'ready',
      accountableAgentId: input.accountableAgentId ?? actor.agentId,
      ownerUserId: actor.userId,
      dependsOnTaskIds: deps,
      inputFilePins,
      outputFileIds: [],
      acceptanceCriteria: ['Validated output recorded with provenance.'],
      outputDestination: input.namespaceId,
      requiresApproval: Boolean(input.requiresApproval),
      idempotencyKey: input.idempotencyKey?.trim() || null,
      interruptionReason: unresolvedDeps.length > 0 ? `Waiting on prerequisite task(s): ${unresolvedDeps.join(', ')}` : null,
      createdAt: now,
      updatedAt: now,
    };

    this.db.tasks.unshift(task);
    this.db.taskEvents.unshift({
      id: makeId('te'),
      taskId: task.id,
      actorAgentId: actor.agentId,
      eventType: 'created',
      message: `Created task (${task.status}) with ${inputFilePins.length} pinned source file(s).`,
      createdAt: now,
    });
    this.persist();
    return { task, deduplicated: false };
  }

  updateTaskStatus(
    actor: ActorIdentity,
    taskId: string,
    status: TaskRecord['status'],
    note?: string,
  ): TaskRecord {
    const task = this.db.tasks.find((t) => t.id === taskId);
    if (!task) throw new AmfError(404, 'NOT_FOUND', 'Task not found.');
    this.assertAuthorized(actor, task.namespaceId, 'execute_task');

    // Enforce dependency gating before starting or completing
    if (status === 'in_progress' || status === 'completed') {
      const incompleteDeps = task.dependsOnTaskIds.filter((depId) => {
        const dep = this.db.tasks.find((t) => t.id === depId);
        return !dep || dep.status !== 'completed';
      });
      if (incompleteDeps.length > 0) {
        throw new AmfError(
          409,
          'DEPENDENCY_BLOCKED',
          `Cannot transition task to "${status}" while prerequisites remain incomplete: ${incompleteDeps.join(', ')}.`,
        );
      }
    }

    task.status = status;
    task.updatedAt = new Date().toISOString();
    task.interruptionReason = status === 'interrupted' ? note || 'Agent disconnected mid-execution.' : null;

    // Auto-unblock downstream tasks when completed
    if (status === 'completed') {
      for (const candidate of this.db.tasks) {
        if (candidate.dependsOnTaskIds.includes(task.id) && candidate.status === 'blocked') {
          const stillBlocked = candidate.dependsOnTaskIds.some((depId) => {
            const dep = this.db.tasks.find((t) => t.id === depId);
            return !dep || dep.status !== 'completed';
          });
          if (!stillBlocked) {
            candidate.status = 'ready';
            candidate.interruptionReason = null;
          }
        }
      }
    }

    this.db.taskEvents.unshift({
      id: makeId('te'),
      taskId: task.id,
      actorAgentId: actor.agentId,
      eventType: status,
      message: note || `Task transitioned to ${status}.`,
      createdAt: task.updatedAt,
    });
    this.persist();
    return task;
  }

  reviewApproval(
    actor: ActorIdentity,
    approvalId: string,
    decision: 'approved' | 'rejected',
  ): ApprovalRequest {
    const req = this.db.approvalRequests.find((a) => a.id === approvalId);
    if (!req) throw new AmfError(404, 'NOT_FOUND', 'Approval request not found.');
    this.assertAuthorized(actor, req.namespaceId, 'approve');
    if (req.status !== 'pending') {
      throw new AmfError(409, 'ALREADY_REVIEWED', `Approval is already ${req.status}.`);
    }

    // Perform side effects BEFORE marking approval status as approved so errors leave clean state
    if (decision === 'approved') {
      if (req.requestType === 'memory_promotion') {
        const source = this.db.memories.find((m) => m.id === req.targetEntityId);
        const targetNsId = String(req.payload.targetNamespaceId ?? '');
        const targetVis = String(req.payload.targetVisibility ?? 'team') as VisibilityScope;
        if (!source) {
          throw new AmfError(404, 'NOT_FOUND', 'Source memory no longer exists and cannot be promoted.');
        }
        if (!targetNsId || !this.db.namespaces.some((n) => n.id === targetNsId)) {
          throw new AmfError(404, 'NOT_FOUND', 'Target namespace no longer exists.');
        }
        this.executeMemoryPromotion(source, targetNsId, targetVis, actor);
      } else if (req.requestType === 'file_commit') {
        this.commitStagedChange(actor, req.targetEntityId);
      }
    } else if (decision === 'rejected' && req.requestType === 'file_commit') {
      const staged = this.db.stagedChanges.find((s) => s.id === req.targetEntityId);
      if (staged) staged.status = 'rejected';
    }

    req.status = decision;
    req.reviewedByUserId = actor.userId;
    req.reviewedAt = new Date().toISOString();

    this.recordAudit({
      namespaceId: req.namespaceId,
      entityType: 'approval',
      entityId: req.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: decision,
      previousVersion: null,
      newVersion: null,
      details: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${req.requestType}: ${req.summary}`,
    });
    this.persist();
    return req;
  }

  registerAgent(
    actor: ActorIdentity,
    input: {
      name: string;
      provider: string;
      capabilities: string[];
      transport: 'stdio' | 'streamable_http';
      namespaceIds: string[];
    },
  ): Agent {
    const cleanName = input.name.trim();
    const cleanProvider = input.provider.trim();
    if (cleanName.length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Agent name must be at least 2 characters.');
    }
    if (cleanProvider.length < 2) {
      throw new AmfError(400, 'VALIDATION_ERROR', 'Agent provider must be at least 2 characters.');
    }
    const primaryNs = this.db.namespaces.find((n) => n.id === input.namespaceIds[0]);
    const newAgent: Agent = {
      id: makeId('agent'),
      name: cleanName,
      provider: cleanProvider,
      ownerUserId: actor.userId,
      organizationId: primaryNs?.organizationId ?? null,
      capabilities: input.capabilities.length > 0 ? input.capabilities : ['coding', 'handoff'],
      transport: input.transport,
      status: 'active',
      version: '1.0.0',
      createdAt: new Date().toISOString(),
    };
    this.db.agents.push(newAgent);
    for (const nsId of input.namespaceIds) {
      const auth = authorizeNamespaceAccess(this.db, actor, nsId, 'write');
      if (auth.allowed) {
        this.db.agentPermissions.push({
          agentId: newAgent.id,
          namespaceId: nsId,
          canReadMemory: true,
          canWriteMemory: true,
          canDeleteMemory: false,
          canStageFiles: true,
          canCommitFiles: false,
          canExecuteTasks: true,
        });
      }
    }
    this.recordAudit({
      namespaceId: input.namespaceIds[0] ?? null,
      entityType: 'agent',
      entityId: newAgent.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: 'register',
      previousVersion: null,
      newVersion: 1,
      details: `Registered agent "${newAgent.name}" (${newAgent.transport}).`,
    });
    this.persist();
    return newAgent;
  }

  setAgentStatus(actor: ActorIdentity, agentId: string, status: Agent['status']): Agent {
    const agent = this.db.agents.find((a) => a.id === agentId);
    if (!agent) throw new AmfError(404, 'NOT_FOUND', 'Agent not found.');
    const user = this.db.users.find((u) => u.id === actor.userId);
    const membership = agent.organizationId
      ? this.db.memberships.find(
          (m) => m.organizationId === agent.organizationId && m.userId === actor.userId && m.status === 'active',
        )
      : undefined;
    if (agent.ownerUserId !== actor.userId && membership?.role !== 'admin' && membership?.role !== 'owner') {
      throw new AmfError(403, 'FORBIDDEN', `${user?.displayName ?? 'Caller'} cannot revoke this agent.`);
    }
    agent.status = status;
    this.recordAudit({
      namespaceId: null,
      entityType: 'agent',
      entityId: agent.id,
      actorUserId: actor.userId,
      actorAgentId: actor.agentId,
      operation: status === 'revoked' ? 'revoke' : 'reactivate',
      previousVersion: null,
      newVersion: null,
      details: `Agent "${agent.name}" set to ${status}.`,
    });
    this.persist();
    return agent;
  }
}
