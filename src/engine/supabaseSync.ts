export interface TeamSyncStatus {
  configured: boolean;
  provider: 'supabase';
  mode: 'device_local' | 'supabase_team';
  projectHost: string | null;
  table: string;
  lastSyncedAt: string | null;
  lastSyncedNamespaceId: string | null;
}

export interface RemoteTeamSnapshot {
  namespaceId: string;
  scopeType: 'organization' | 'team' | 'project';
  namespaceName: string;
  payload: Record<string, unknown>;
  updatedByUserId: string;
  updatedByAgentId: string;
  updatedAt: string;
}

const DEFAULT_TABLE = 'cairn_workspace_snapshots';

let lastSyncedAt: string | null = null;
let lastSyncedNamespaceId: string | null = null;

function readConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const tableRaw = (process.env.CAIRN_SYNC_TABLE || DEFAULT_TABLE).trim();
  const table = /^[a-z_][a-z0-9_]*$/i.test(tableRaw) ? tableRaw : DEFAULT_TABLE;
  let projectHost: string | null = null;
  if (url) {
    try {
      projectHost = new URL(url).host;
    } catch {
      projectHost = null;
    }
  }
  const configured = Boolean(url && serviceKey && projectHost);
  return { url, serviceKey, table, projectHost, configured };
}

export function getTeamSyncStatus(): TeamSyncStatus {
  const cfg = readConfig();
  return {
    configured: cfg.configured,
    provider: 'supabase',
    mode: cfg.configured ? 'supabase_team' : 'device_local',
    projectHost: cfg.configured ? cfg.projectHost : null,
    table: cfg.table,
    lastSyncedAt,
    lastSyncedNamespaceId,
  };
}

export async function pushTeamSnapshot(params: {
  namespaceId: string;
  scopeType: 'organization' | 'team' | 'project';
  namespaceName: string;
  payload: Record<string, unknown>;
  updatedByUserId: string;
  updatedByAgentId: string;
}): Promise<RemoteTeamSnapshot> {
  const cfg = readConfig();
  if (!cfg.configured) {
    throw new Error('Supabase team sync is not configured on this server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.');
  }

  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?on_conflict=namespace_id`;
  const updatedAt = new Date().toISOString();
  const row = {
    namespace_id: params.namespaceId,
    scope_type: params.scopeType,
    namespace_name: params.namespaceName,
    payload: params.payload,
    updated_by_user_id: params.updatedByUserId,
    updated_by_agent_id: params.updatedByAgentId,
    updated_at: updatedAt,
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(row),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Supabase sync push failed (${res.status}): ${detail || res.statusText}`);
  }

  lastSyncedAt = updatedAt;
  lastSyncedNamespaceId = params.namespaceId;

  return {
    namespaceId: params.namespaceId,
    scopeType: params.scopeType,
    namespaceName: params.namespaceName,
    payload: params.payload,
    updatedByUserId: params.updatedByUserId,
    updatedByAgentId: params.updatedByAgentId,
    updatedAt,
  };
}

export async function pullTeamSnapshot(namespaceId: string): Promise<RemoteTeamSnapshot | null> {
  const cfg = readConfig();
  if (!cfg.configured) {
    throw new Error('Supabase team sync is not configured on this server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.');
  }

  const endpoint =
    `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}` +
    `?namespace_id=eq.${encodeURIComponent(namespaceId)}` +
    `&select=namespace_id,scope_type,namespace_name,payload,updated_by_user_id,updated_by_agent_id,updated_at` +
    `&limit=1`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
    },
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Supabase sync pull failed (${res.status}): ${detail || res.statusText}`);
  }

  const rows = (await res.json()) as Array<{
    namespace_id: string;
    scope_type: 'organization' | 'team' | 'project';
    namespace_name: string;
    payload: Record<string, unknown>;
    updated_by_user_id: string;
    updated_by_agent_id: string;
    updated_at: string;
  }>;

  const first = rows[0];
  if (!first) return null;

  lastSyncedAt = new Date().toISOString();
  lastSyncedNamespaceId = first.namespace_id;

  return {
    namespaceId: first.namespace_id,
    scopeType: first.scope_type,
    namespaceName: first.namespace_name,
    payload: first.payload,
    updatedByUserId: first.updated_by_user_id,
    updatedByAgentId: first.updated_by_agent_id,
    updatedAt: first.updated_at,
  };
}
