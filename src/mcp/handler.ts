import { z } from 'zod';
import type { ActorIdentity } from '../engine/types';
import { AmfError, AmfService } from '../engine/service';
import { PROMPT_TEMPLATES } from '../engine/prompts';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_TOOLS = [
  {
    name: 'namespace_list',
    description: 'List namespaces accessible to the authenticated user and connected agent.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'namespace_get_context',
    description: 'Resolve authorized namespace policy, charter, membership, and agent permissions.',
    inputSchema: {
      type: 'object',
      properties: { namespace_id: { type: 'string' } },
      required: ['namespace_id'],
    },
  },
  {
    name: 'memory_search',
    description: 'Search authorized memories using deterministic ranking S = 0.50R + 0.20I + 0.15C + 0.15T and cross-team discovery previews.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        query: { type: 'string' },
        layer: { type: 'string', enum: ['all', 'semantic', 'episodic', 'procedural', 'working'] },
        token_budget: { type: 'number' },
      },
      required: ['namespace_id', 'query'],
    },
  },
  {
    name: 'memory_get_context',
    description: 'Build a compact 10-layer (L0–L9) context packet with L7 fenced as untrusted contextual data.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        task_query: { type: 'string' },
        token_budget: { type: 'number' },
      },
      required: ['namespace_id', 'task_query'],
    },
  },
  {
    name: 'memory_save',
    description: 'Save a structured memory with secret redaction, prompt-injection tagging, and contradiction detection.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        memory_layer: { type: 'string', enum: ['semantic', 'episodic', 'procedural', 'working'] },
        kind: { type: 'string', enum: ['fact', 'decision', 'failure', 'convention', 'procedure', 'task_state', 'preference'] },
        title: { type: 'string' },
        content: { type: 'string' },
        visibility: { type: 'string', enum: ['private', 'project', 'team', 'organization'] },
        trust_level: { type: 'string', enum: ['verified', 'observed', 'inferred'] },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['namespace_id', 'memory_layer', 'kind', 'title', 'content'],
    },
  },
  {
    name: 'memory_update',
    description: 'Update or supersede a memory using optimistic version locking.',
    inputSchema: {
      type: 'object',
      properties: {
        memory_id: { type: 'string' },
        expected_version: { type: 'number' },
        title: { type: 'string' },
        content: { type: 'string' },
        supersede: { type: 'boolean' },
      },
      required: ['memory_id', 'expected_version'],
    },
  },
  {
    name: 'memory_handoff',
    description: 'Record a structured cross-agent handoff with changed files, test results, blockers, and next steps.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        target_agent: { type: 'string' },
        summary: { type: 'string' },
        decisions: { type: 'array', items: { type: 'string' } },
        files_changed: { type: 'array', items: { type: 'string' } },
        blockers: { type: 'array', items: { type: 'string' } },
        next_steps: { type: 'array', items: { type: 'string' } },
      },
      required: ['namespace_id', 'summary'],
    },
  },
  {
    name: 'memory_delete',
    description: 'Remove an obsolete memory record (requires delete privilege in the namespace).',
    inputSchema: {
      type: 'object',
      properties: { memory_id: { type: 'string' } },
      required: ['memory_id'],
    },
  },
  {
    name: 'namespace_share_memory',
    description: 'Propose or execute memory promotion across namespaces while preserving provenance.',
    inputSchema: {
      type: 'object',
      properties: {
        memory_id: { type: 'string' },
        target_namespace_id: { type: 'string' },
        target_visibility: { type: 'string', enum: ['project', 'team', 'organization'] },
      },
      required: ['memory_id', 'target_namespace_id', 'target_visibility'],
    },
  },
  {
    name: 'file_search',
    description: 'List authorized file registry records and version references in a namespace.',
    inputSchema: {
      type: 'object',
      properties: { namespace_id: { type: 'string' }, query: { type: 'string' } },
      required: ['namespace_id'],
    },
  },
  {
    name: 'file_check_version',
    description: 'Check if a pinned file version still matches the authoritative source version.',
    inputSchema: {
      type: 'object',
      properties: { file_id: { type: 'string' }, pinned_version: { type: 'string' } },
      required: ['file_id', 'pinned_version'],
    },
  },
  {
    name: 'file_stage_change',
    description: 'Stage an isolated file modification with optimistic version and line-overlap checks.',
    inputSchema: {
      type: 'object',
      properties: {
        file_id: { type: 'string' },
        base_version: { type: 'string' },
        line_start: { type: 'number' },
        line_end: { type: 'number' },
        summary: { type: 'string' },
        proposed_content: { type: 'string' },
      },
      required: ['file_id', 'base_version', 'summary', 'proposed_content'],
    },
  },
  {
    name: 'file_commit_change',
    description: 'Commit an approved staged change when base version matches authoritative version.',
    inputSchema: {
      type: 'object',
      properties: { staged_change_id: { type: 'string' } },
      required: ['staged_change_id'],
    },
  },
  {
    name: 'workflow_create',
    description: 'Create an idempotent file-aware orchestration workflow.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        title: { type: 'string' },
        objective: { type: 'string' },
        idempotency_key: { type: 'string' },
      },
      required: ['namespace_id', 'title', 'objective'],
    },
  },
  {
    name: 'task_create',
    description: 'Create an orchestration task with pinned source files and prerequisite dependencies.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: { type: 'string' },
        namespace_id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        depends_on_task_ids: { type: 'array', items: { type: 'string' } },
        input_file_ids: { type: 'array', items: { type: 'string' } },
      },
      required: ['workflow_id', 'namespace_id', 'title'],
    },
  },
  {
    name: 'task_status',
    description: 'Retrieve or update task execution status with dependency gating.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        status: { type: 'string', enum: ['ready', 'in_progress', 'staged', 'awaiting_approval', 'completed', 'interrupted'] },
        note: { type: 'string' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'approval_request',
    description: 'List pending approvals or review an approval decision inside an authorized namespace.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace_id: { type: 'string' },
        approval_id: { type: 'string' },
        decision: { type: 'string', enum: ['approved', 'rejected'] },
      },
      required: ['namespace_id'],
    },
  },
];

function wrapToolResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

export function handleMcpRequest(
  service: AmfService,
  actor: ActorIdentity,
  request: JsonRpcRequest,
): JsonRpcResponse | null {
  if (request.id === undefined || request.method.startsWith('notifications/')) {
    return null;
  }
  const id = request.id ?? null;

  try {
    if (request.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: 'cairn',
            version: '1.0.0',
          },
        },
      };
    }

    if (request.method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }

    if (request.method === 'resources/list') {
      const namespaces = service.listNamespaces(actor);
      const resources = namespaces.flatMap((ns) => [
        { uri: `memory://projects/${ns.id}/overview`, name: `${ns.name} — Overview`, mimeType: 'application/json' },
        { uri: `memory://projects/${ns.id}/decisions`, name: `${ns.name} — Decisions`, mimeType: 'application/json' },
        { uri: `memory://projects/${ns.id}/conventions`, name: `${ns.name} — Conventions`, mimeType: 'application/json' },
        { uri: `memory://projects/${ns.id}/recent-handoffs`, name: `${ns.name} — Recent Handoffs`, mimeType: 'application/json' },
        { uri: `memory://projects/${ns.id}/active-tasks`, name: `${ns.name} — Active Tasks`, mimeType: 'application/json' },
      ]);
      return { jsonrpc: '2.0', id, result: { resources } };
    }

    if (request.method === 'resources/read') {
      const uri = String(request.params?.uri ?? '');
      const match = uri.match(/^memory:\/\/projects\/([^/]+)\/(overview|decisions|conventions|recent-handoffs|active-tasks)$/);
      if (!match) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Invalid resource URI: ${uri}` } };
      }
      const [, nsId, view] = match;
      const snap = service.getWorkspaceSnapshot(actor, nsId);
      let payload: unknown = snap.namespace;
      if (view === 'overview') {
        payload = {
          namespace: snap.namespace,
          counts: {
            memories: snap.memories.length,
            handoffs: snap.handoffs.length,
            files: snap.files.length,
            tasks: snap.tasks.length,
            pendingApprovals: snap.approvals.filter((a) => a.status === 'pending').length,
          },
        };
      } else if (view === 'decisions') {
        payload = snap.memories.filter((m) => m.kind === 'decision' && m.status === 'active');
      } else if (view === 'conventions') {
        payload = snap.memories.filter((m) => m.memoryLayer === 'procedural' && m.status === 'active');
      } else if (view === 'recent-handoffs') {
        payload = snap.handoffs;
      } else if (view === 'active-tasks') {
        payload = snap.tasks.filter((t) => t.status !== 'completed');
      }
      return {
        jsonrpc: '2.0',
        id,
        result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) }] },
      };
    }

    if (request.method === 'prompts/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          prompts: PROMPT_TEMPLATES.map((p) => ({
            name: p.id,
            description: p.description,
            arguments: p.arguments.map((arg) => ({ name: arg, required: false })),
          })),
        },
      };
    }

    if (request.method === 'prompts/get') {
      const name = String(request.params?.name ?? '');
      const template = PROMPT_TEMPLATES.find((p) => p.id === name);
      if (!template) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${name}` } };
      }
      const rawArgs = (request.params?.arguments ?? {}) as Record<string, unknown>;
      let renderedText = template.body;
      const extraArgs: string[] = [];
      for (const [k, v] of Object.entries(rawArgs)) {
        const val = String(v ?? '');
        const token = `{{${k}}}`;
        if (renderedText.includes(token)) {
          renderedText = renderedText.split(token).join(val);
        } else if (val) {
          extraArgs.push(`${k}: ${val}`);
        }
      }
      if (extraArgs.length > 0) {
        renderedText = `${renderedText}\n\nProvided arguments:\n${extraArgs.join('\n')}`;
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: template.description,
          messages: [{ role: 'user', content: { type: 'text', text: renderedText } }],
        },
      };
    }

    if (request.method === 'tools/call') {
      const toolName = String(request.params?.name ?? '');
      const args = (request.params?.arguments ?? {}) as Record<string, unknown>;

      switch (toolName) {
        case 'namespace_list':
          return { jsonrpc: '2.0', id, result: wrapToolResult(service.listNamespaces(actor)) };

        case 'namespace_get_context': {
          const parsed = z.object({ namespace_id: z.string().min(1) }).parse(args);
          const snap = service.getWorkspaceSnapshot(actor, parsed.namespace_id);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult({
              namespace: snap.namespace,
              membership: snap.membership,
              agentPermission: snap.agentPermission,
            }),
          };
        }

        case 'memory_search': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              query: z.string().default(''),
              layer: z.enum(['all', 'semantic', 'episodic', 'procedural', 'working']).optional(),
              token_budget: z.number().min(100).max(16000).optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.searchMemories(actor, parsed.namespace_id, parsed.query, {
                layer: parsed.layer,
                tokenBudget: parsed.token_budget,
              }),
            ),
          };
        }

        case 'memory_get_context': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              task_query: z.string().min(1),
              token_budget: z.number().min(100).max(16000).optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.getContextPacket(actor, parsed.namespace_id, parsed.task_query, parsed.token_budget ?? 1200),
            ),
          };
        }

        case 'memory_save': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              memory_layer: z.enum(['semantic', 'episodic', 'procedural', 'working']),
              kind: z.enum(['fact', 'decision', 'failure', 'convention', 'procedure', 'task_state', 'preference']),
              title: z.string().min(2),
              content: z.string().min(4),
              visibility: z.enum(['private', 'project', 'team', 'organization']).default('project'),
              trust_level: z.enum(['verified', 'observed', 'inferred']).default('observed'),
              tags: z.array(z.string()).optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.saveMemory(actor, {
                namespaceId: parsed.namespace_id,
                memoryLayer: parsed.memory_layer,
                kind: parsed.kind,
                title: parsed.title,
                content: parsed.content,
                visibility: parsed.visibility,
                trustLevel: parsed.trust_level,
                tags: parsed.tags,
              }),
            ),
          };
        }

        case 'memory_update': {
          const parsed = z
            .object({
              memory_id: z.string().min(1),
              expected_version: z.number().int().positive(),
              title: z.string().optional(),
              content: z.string().optional(),
              supersede: z.boolean().optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.updateMemory(actor, parsed.memory_id, {
                expectedVersion: parsed.expected_version,
                title: parsed.title,
                content: parsed.content,
                supersede: parsed.supersede,
              }),
            ),
          };
        }

        case 'memory_handoff': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              target_agent: z.string().default('Next Agent'),
              summary: z.string().min(3),
              decisions: z.array(z.string()).default([]),
              files_changed: z.array(z.string()).default([]),
              blockers: z.array(z.string()).default([]),
              next_steps: z.array(z.string()).default([]),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.createHandoff(actor, {
                namespaceId: parsed.namespace_id,
                targetAgentLabel: parsed.target_agent,
                summary: parsed.summary,
                decisions: parsed.decisions,
                filesChanged: parsed.files_changed,
                testResults: { passed: 0, failed: 0, notes: 'Submitted via MCP tool' },
                blockers: parsed.blockers,
                nextSteps: parsed.next_steps,
              }),
            ),
          };
        }

        case 'memory_delete': {
          const parsed = z.object({ memory_id: z.string().min(1) }).parse(args);
          return { jsonrpc: '2.0', id, result: wrapToolResult(service.deleteMemory(actor, parsed.memory_id)) };
        }

        case 'namespace_share_memory': {
          const parsed = z
            .object({
              memory_id: z.string().min(1),
              target_namespace_id: z.string().min(1),
              target_visibility: z.enum(['project', 'team', 'organization']),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.proposeMemoryPromotion(actor, parsed.memory_id, parsed.target_namespace_id, parsed.target_visibility),
            ),
          };
        }

        case 'file_search': {
          const parsed = z.object({ namespace_id: z.string().min(1), query: z.string().optional() }).parse(args);
          const snap = service.getWorkspaceSnapshot(actor, parsed.namespace_id);
          const q = (parsed.query ?? '').toLowerCase();
          const files = snap.files.filter(
            (f) => !q || f.path.toLowerCase().includes(q) || f.title.toLowerCase().includes(q),
          );
          return { jsonrpc: '2.0', id, result: wrapToolResult({ files, locks: snap.fileLocks }) };
        }

        case 'file_check_version': {
          const parsed = z.object({ file_id: z.string().min(1), pinned_version: z.string().min(1) }).parse(args);
          const file = service.getDatabase().files.find((f) => f.id === parsed.file_id);
          if (!file) throw new AmfError(404, 'NOT_FOUND', 'File not found.');
          service.getWorkspaceSnapshot(actor, file.namespaceId);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult({
              fileId: file.id,
              path: file.path,
              pinnedVersion: parsed.pinned_version,
              authoritativeVersion: file.currentVersion,
              upToDate: parsed.pinned_version === file.currentVersion,
            }),
          };
        }

        case 'file_stage_change': {
          const parsed = z
            .object({
              file_id: z.string().min(1),
              base_version: z.string().min(1),
              line_start: z.number().int().positive().default(1),
              line_end: z.number().int().positive().default(20),
              summary: z.string().min(2),
              proposed_content: z.string().min(1),
            })
            .refine((v) => v.line_end >= v.line_start, { message: 'line_end must be >= line_start' })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.stageFileChange(actor, {
                fileId: parsed.file_id,
                baseVersion: parsed.base_version,
                lineStart: parsed.line_start,
                lineEnd: parsed.line_end,
                summary: parsed.summary,
                proposedContent: parsed.proposed_content,
              }),
            ),
          };
        }

        case 'file_commit_change': {
          const parsed = z.object({ staged_change_id: z.string().min(1) }).parse(args);
          return { jsonrpc: '2.0', id, result: wrapToolResult(service.commitStagedChange(actor, parsed.staged_change_id)) };
        }

        case 'workflow_create': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              title: z.string().min(2),
              objective: z.string().min(2),
              idempotency_key: z.string().optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.createWorkflow(actor, {
                namespaceId: parsed.namespace_id,
                title: parsed.title,
                objective: parsed.objective,
                idempotencyKey: parsed.idempotency_key,
              }),
            ),
          };
        }

        case 'task_create': {
          const parsed = z
            .object({
              workflow_id: z.string().min(1),
              namespace_id: z.string().min(1),
              title: z.string().min(2),
              description: z.string().default(''),
              depends_on_task_ids: z.array(z.string()).optional(),
              input_file_ids: z.array(z.string()).optional(),
            })
            .parse(args);
          return {
            jsonrpc: '2.0',
            id,
            result: wrapToolResult(
              service.createTask(actor, {
                workflowId: parsed.workflow_id,
                namespaceId: parsed.namespace_id,
                title: parsed.title,
                description: parsed.description,
                dependsOnTaskIds: parsed.depends_on_task_ids,
                inputFileIds: parsed.input_file_ids,
              }),
            ),
          };
        }

        case 'task_status': {
          const parsed = z
            .object({
              task_id: z.string().min(1),
              status: z.enum(['pending', 'ready', 'blocked', 'in_progress', 'staged', 'awaiting_approval', 'completed', 'interrupted']).optional(),
              note: z.string().optional(),
            })
            .parse(args);
          if (parsed.status) {
            return {
              jsonrpc: '2.0',
              id,
              result: wrapToolResult(service.updateTaskStatus(actor, parsed.task_id, parsed.status, parsed.note)),
            };
          }
          const task = service.getDatabase().tasks.find((t) => t.id === parsed.task_id);
          if (!task) throw new AmfError(404, 'NOT_FOUND', 'Task not found.');
          service.getWorkspaceSnapshot(actor, task.namespaceId);
          return { jsonrpc: '2.0', id, result: wrapToolResult(task) };
        }

        case 'approval_request': {
          const parsed = z
            .object({
              namespace_id: z.string().min(1),
              approval_id: z.string().optional(),
              decision: z.enum(['approved', 'rejected']).optional(),
            })
            .parse(args);
          if (parsed.approval_id && parsed.decision) {
            const targetApproval = service.getDatabase().approvalRequests.find((a) => a.id === parsed.approval_id);
            if (!targetApproval) {
              throw new AmfError(404, 'NOT_FOUND', 'Approval request not found.');
            }
            if (targetApproval.namespaceId !== parsed.namespace_id) {
              throw new AmfError(403, 'FORBIDDEN', 'Approval request does not belong to the specified namespace.');
            }
            return {
              jsonrpc: '2.0',
              id,
              result: wrapToolResult(service.reviewApproval(actor, parsed.approval_id, parsed.decision)),
            };
          }
          const snap = service.getWorkspaceSnapshot(actor, parsed.namespace_id);
          return { jsonrpc: '2.0', id, result: wrapToolResult(snap.approvals) };
        }

        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${toolName}` },
          };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${request.method}` },
    };
  } catch (err) {
    if (err instanceof AmfError) {
      return {
        jsonrpc: '2.0',
        id,
        result: wrapToolResult({ error: err.code, message: err.message }, true),
      };
    }
    if (err instanceof z.ZodError) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Invalid tool arguments', data: err.flatten() },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : 'Internal server error' },
    };
  }
}
