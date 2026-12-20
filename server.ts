import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { loadDatabase, resetDatabase, saveDatabase } from './src/engine/store';
import { AmfError, AmfService } from './src/engine/service';
import { PROMPT_TEMPLATES } from './src/engine/prompts';
import { handleMcpRequest, MCP_TOOLS, type JsonRpcRequest } from './src/mcp/handler';
import { getTeamSyncStatus, pullTeamSnapshot, pushTeamSnapshot } from './src/engine/supabaseSync';
import {
  getGeniffyStatus,
  previewGeniffySetup,
  pushSharedMemoriesToGeniffy,
  searchGeniffyMemories,
} from './src/engine/geniffyBridge';
import type { ActorIdentity } from './src/engine/types';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// CORS restricted to configured origin when provided (never wildcard on authenticated routes)
const allowedOrigin = (process.env.CAIRN_ALLOWED_ORIGIN || process.env.AMF_ALLOWED_ORIGIN)?.trim();
if (allowedOrigin) {
  app.use((req, res, next) => {
    if (req.headers.origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cairn-User-Id, X-Cairn-Agent-Id, X-AMF-User-Id, X-AMF-Agent-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
}

const db = loadDatabase();
const service = new AmfService(db, saveDatabase);

function resolveActor(req: Request): ActorIdentity {
  const userIdHeader = req.header('x-cairn-user-id') || req.header('x-amf-user-id');
  const agentIdHeader = req.header('x-cairn-agent-id') || req.header('x-amf-agent-id');
  const userId = userIdHeader && userIdHeader.trim() ? userIdHeader.trim() : 'user_elena';
  const agentId = agentIdHeader && agentIdHeader.trim() ? agentIdHeader.trim() : 'agent_astra';
  return { userId, agentId };
}

function handleError(res: Response, err: unknown) {
  if (err instanceof AmfError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid request payload', details: err.flatten() });
    return;
  }
  res.status(500).json({ error: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Unexpected server error' });
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'cairn', tools: MCP_TOOLS.length, sync: getTeamSyncStatus() });
});

// Bootstrap directory (users, teams, orgs, agents, prompt templates)
app.get('/api/bootstrap', (req, res) => {
  try {
    const actor = resolveActor(req);
    const currentDb = service.getDatabase();
    res.json({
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
      accessibleNamespaces: service.listNamespaces(actor),
      promptTemplates: PROMPT_TEMPLATES,
      mcpTools: MCP_TOOLS,
    });
  } catch (err) {
    handleError(res, err);
  }
});

// Authorized workspace snapshot
app.get('/api/namespaces/:namespaceId/snapshot', (req, res) => {
  try {
    const actor = resolveActor(req);
    const snapshot = service.getWorkspaceSnapshot(actor, req.params.namespaceId);
    res.json(snapshot);
  } catch (err) {
    handleError(res, err);
  }
});

// Ranked search + cross-team discovery previews
app.get('/api/namespaces/:namespaceId/search', (req, res) => {
  try {
    const actor = resolveActor(req);
    const query = String(req.query.q ?? '');
    const layer = String(req.query.layer ?? 'all') as 'all' | 'semantic' | 'episodic' | 'procedural' | 'working';
    const tokenBudget = Number(req.query.budget ?? 2400);
    const includeSuperseded = req.query.includeSuperseded === 'true';
    const results = service.searchMemories(actor, req.params.namespaceId, query, {
      layer,
      tokenBudget: Number.isFinite(tokenBudget) ? Math.max(100, Math.min(16000, tokenBudget)) : 2400,
      includeSuperseded,
    });
    res.json(results);
  } catch (err) {
    handleError(res, err);
  }
});

// 10-layer context packet assembly
app.post('/api/context', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        taskQuery: z.string().default(''),
        tokenBudget: z.number().min(100).max(16000).default(1200),
        outputContract: z.string().optional(),
        taskId: z.string().optional(),
      })
      .parse(req.body);
    const packet = service.getContextPacket(actor, body.namespaceId, body.taskQuery, body.tokenBudget, {
      outputContract: body.outputContract,
      taskId: body.taskId,
    });
    res.json(packet);
  } catch (err) {
    handleError(res, err);
  }
});

// Memory CRUD + promotion
app.post('/api/memories', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        memoryLayer: z.enum(['semantic', 'episodic', 'procedural', 'working']),
        kind: z.enum(['fact', 'decision', 'failure', 'convention', 'procedure', 'task_state', 'preference']),
        title: z.string().min(2).max(200),
        content: z.string().min(4).max(4000),
        visibility: z.enum(['private', 'project', 'team', 'organization']).default('project'),
        trustLevel: z.enum(['verified', 'observed', 'inferred']).default('observed'),
        confidence: z.number().min(0).max(1).optional(),
        importance: z.number().min(0).max(1).optional(),
        tags: z.array(z.string()).optional(),
        sourceRef: z.string().optional(),
        linkedFileIds: z.array(z.string()).optional(),
      })
      .parse(req.body);
    res.status(201).json(service.saveMemory(actor, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/memories/:memoryId', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        expectedVersion: z.number().int().positive(),
        title: z.string().min(2).optional(),
        content: z.string().min(4).optional(),
        trustLevel: z.enum(['verified', 'observed', 'inferred']).optional(),
        importance: z.number().min(0).max(1).optional(),
        confidence: z.number().min(0).max(1).optional(),
        supersede: z.boolean().optional(),
      })
      .parse(req.body);
    res.json(service.updateMemory(actor, req.params.memoryId, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/memories/:memoryId', (req, res) => {
  try {
    const actor = resolveActor(req);
    res.json(service.deleteMemory(actor, req.params.memoryId));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/memories/:memoryId/promote', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        targetNamespaceId: z.string().min(1),
        targetVisibility: z.enum(['project', 'team', 'organization']),
      })
      .parse(req.body);
    res.status(201).json(
      service.proposeMemoryPromotion(actor, req.params.memoryId, body.targetNamespaceId, body.targetVisibility),
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Handoffs & salient extraction
app.post('/api/handoffs', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        taskId: z.string().nullable().optional(),
        targetAgentLabel: z.string().min(1),
        summary: z.string().min(4),
        decisions: z.array(z.string()).default([]),
        filesChanged: z.array(z.string()).default([]),
        testResults: z
          .object({
            passed: z.number().int().min(0),
            failed: z.number().int().min(0),
            notes: z.string().default(''),
          })
          .default({ passed: 0, failed: 0, notes: '' }),
        blockers: z.array(z.string()).default([]),
        nextSteps: z.array(z.string()).default([]),
        visibility: z.enum(['private', 'project', 'team', 'organization']).default('project'),
      })
      .parse(req.body);
    res.status(201).json(service.createHandoff(actor, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/extract', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        transcript: z.string().min(1).max(20000),
      })
      .parse(req.body);
    res.json(service.extractFromTranscript(actor, body.namespaceId, body.transcript));
  } catch (err) {
    handleError(res, err);
  }
});

// File registry leases, staging, and commits
app.post('/api/files/:fileId/lease', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z.object({ durationMinutes: z.number().min(1).max(240).default(30), taskId: z.string().optional() }).parse(req.body ?? {});
    res.json(service.acquireFileLease(actor, req.params.fileId, body.durationMinutes, body.taskId));
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/files/:fileId/lease', (req, res) => {
  try {
    const actor = resolveActor(req);
    res.json(service.releaseFileLease(actor, req.params.fileId));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/files/:fileId/stage', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        baseVersion: z.string().min(1),
        lineStart: z.number().int().positive(),
        lineEnd: z.number().int().positive(),
        summary: z.string().min(2),
        proposedContent: z.string().min(1),
        taskId: z.string().nullable().optional(),
      })
      .refine((v) => v.lineEnd >= v.lineStart, { message: 'lineEnd must be >= lineStart' })
      .parse(req.body);
    res.status(201).json(service.stageFileChange(actor, { fileId: req.params.fileId, ...body }));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/staged/:stagedId/commit', (req, res) => {
  try {
    const actor = resolveActor(req);
    res.json(service.commitStagedChange(actor, req.params.stagedId));
  } catch (err) {
    handleError(res, err);
  }
});

// Workflows, tasks, and approvals
app.post('/api/workflows', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        title: z.string().min(2),
        objective: z.string().min(2),
        idempotencyKey: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(service.createWorkflow(actor, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/tasks', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        workflowId: z.string().min(1),
        namespaceId: z.string().min(1),
        title: z.string().min(2),
        description: z.string().default(''),
        accountableAgentId: z.string().nullable().optional(),
        dependsOnTaskIds: z.array(z.string()).optional(),
        inputFileIds: z.array(z.string()).optional(),
        requiresApproval: z.boolean().optional(),
        idempotencyKey: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(service.createTask(actor, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/tasks/:taskId', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        status: z.enum(['pending', 'ready', 'in_progress', 'staged', 'awaiting_approval', 'completed', 'interrupted', 'blocked']),
        note: z.string().optional(),
      })
      .parse(req.body);
    res.json(service.updateTaskStatus(actor, req.params.taskId, body.status, body.note));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/approvals/:approvalId/review', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z.object({ decision: z.enum(['approved', 'rejected']) }).parse(req.body);
    res.json(service.reviewApproval(actor, req.params.approvalId, body.decision));
  } catch (err) {
    handleError(res, err);
  }
});

// Agents registry
app.post('/api/agents', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        name: z.string().min(2),
        provider: z.string().min(2),
        capabilities: z.array(z.string()).default(['coding']),
        transport: z.enum(['stdio', 'streamable_http']).default('streamable_http'),
        namespaceIds: z.array(z.string()).min(1),
      })
      .parse(req.body);
    res.status(201).json(service.registerAgent(actor, body));
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/agents/:agentId', (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z.object({ status: z.enum(['active', 'disconnected', 'revoked']) }).parse(req.body);
    res.json(service.setAgentStatus(actor, req.params.agentId, body.status));
  } catch (err) {
    handleError(res, err);
  }
});

// Serve PostgreSQL migration SQL strictly from /migrations
app.get('/api/schema', (_req, res) => {
  const baseDir = path.resolve(process.cwd(), 'migrations');
  const filePath = path.resolve(baseDir, '001_initial_schema.sql');
  if (!filePath.startsWith(baseDir + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Migration file not found.' });
    return;
  }
  res.type('text/plain').send(fs.readFileSync(filePath, 'utf-8'));
});

app.get('/api/schema/sync', (_req, res) => {
  const baseDir = path.resolve(process.cwd(), 'migrations');
  const filePath = path.resolve(baseDir, '002_team_sync_snapshots.sql');
  if (!filePath.startsWith(baseDir + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Team sync migration file not found.' });
    return;
  }
  res.type('text/plain').send(fs.readFileSync(filePath, 'utf-8'));
});

// Optional server-side Supabase sync for shared Team / Company namespaces
app.get('/api/sync/status', (_req, res) => {
  res.json(getTeamSyncStatus());
});

app.post('/api/sync/push', async (req, res) => {
  try {
    const actor = resolveActor(req);
    const body = z
      .object({
        namespaceId: z.string().min(1),
        scopeType: z.enum(['personal', 'organization', 'team', 'project']),
        namespaceName: z.string().min(1),
        payload: z.record(z.string(), z.unknown()),
      })
      .parse(req.body);

    if (body.scopeType === 'personal') {
      res.status(403).json({
        error: 'PERSONAL_NAMESPACE_LOCAL_ONLY',
        message: 'Personal namespaces stay strictly device-local and are never pushed to shared team sync.',
      });
      return;
    }

    // Verify caller actually has write access to this namespace in server state when present
    try {
      service.assertNamespaceAccess(actor, body.namespaceId, 'write');
    } catch (authErr) {
      if (authErr instanceof AmfError && authErr.code !== 'NOT_FOUND') {
        throw authErr;
      }
    }

    const status = getTeamSyncStatus();
    if (!status.configured) {
      res.status(503).json({
        error: 'SYNC_NOT_CONFIGURED',
        message: 'Supabase team sync is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.',
      });
      return;
    }

    const saved = await pushTeamSnapshot({
      namespaceId: body.namespaceId,
      scopeType: body.scopeType,
      namespaceName: body.namespaceName,
      payload: body.payload,
      updatedByUserId: actor.userId,
      updatedByAgentId: actor.agentId,
    });
    res.json({ ok: true, snapshot: saved, status: getTeamSyncStatus() });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/sync/pull/:namespaceId', async (req, res) => {
  try {
    const actor = resolveActor(req);
    const namespaceId = req.params.namespaceId;
    if (namespaceId.startsWith('ns_personal_')) {
      res.status(403).json({
        error: 'PERSONAL_NAMESPACE_LOCAL_ONLY',
        message: 'Personal namespaces stay strictly device-local and cannot be pulled from team sync.',
      });
      return;
    }

    try {
      service.assertNamespaceAccess(actor, namespaceId, 'read');
    } catch (authErr) {
      if (authErr instanceof AmfError && authErr.code !== 'NOT_FOUND') {
        throw authErr;
      }
    }

    const status = getTeamSyncStatus();
    if (!status.configured) {
      res.status(503).json({
        error: 'SYNC_NOT_CONFIGURED',
        message: 'Supabase team sync is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.',
      });
      return;
    }

    const remote = await pullTeamSnapshot(namespaceId);
    res.json({ ok: true, snapshot: remote, status: getTeamSyncStatus() });
  } catch (err) {
    handleError(res, err);
  }
});

// Geniffy CLI Bridge Routes
app.get('/api/geniffy/status', async (_req, res) => {
  try {
    res.json(await getGeniffyStatus());
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/geniffy/setup-preview', async (_req, res) => {
  try {
    const preview = await previewGeniffySetup();
    res.json({ ok: true, preview });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/geniffy/sync/:namespaceId', async (req, res) => {
  try {
    const actor = resolveActor(req);
    const snap = service.getWorkspaceSnapshot(actor, req.params.namespaceId);
    const result = await pushSharedMemoriesToGeniffy(snap.namespace?.name ?? req.params.namespaceId, snap.memories);
    res.json({ ok: true, ...result });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/geniffy/search', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Query parameter q is required.' });
      return;
    }
    const results = await searchGeniffyMemories(q);
    res.json({ ok: true, results });
  } catch (err) {
    handleError(res, err);
  }
});

// Reset demo workspace back to deterministic seed
app.post('/api/reset', (_req, res) => {
  const fresh = resetDatabase();
  service.replaceDatabase(fresh);
  res.json({ ok: true });
});

// Streamable HTTP MCP Endpoint (JSON-RPC 2.0)
app.post('/mcp', (req, res) => {
  const actor = resolveActor(req);
  const payload = req.body as JsonRpcRequest;
  if (!payload || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
    });
    return;
  }
  const response = handleMcpRequest(service, actor, payload);
  if (!response) {
    res.status(202).end();
    return;
  }
  res.json(response);
});

// Error fallback for API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
});

const PORT = Number(process.env.PORT) || 3000;

async function start() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cairn server running on http://localhost:${PORT}`);
  });
}

start();
