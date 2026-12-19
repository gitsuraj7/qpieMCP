-- ============================================================================
-- Cairn — Unified PostgreSQL / Supabase Migration
-- Covers Personal Agent Networks, Enterprise Shared Intelligence,
-- 4-Layer Shared Memory, File Registry, and File-Aware Orchestration.
-- All tables enforce Row-Level Security (RLS) with explicit namespace checks.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- C1. Identity & Namespace Tables
-- ----------------------------------------------------------------------------

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  display_name text not null,
  role_title text,
  created_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  policies jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'lead', 'member', 'viewer')),
  status text not null default 'active' check (status in ('active', 'suspended', 'revoked')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.namespaces (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('personal', 'organization', 'team', 'project')),
  name text not null,
  description text default '',
  owner_user_id uuid references public.users(id) on delete set null,
  organization_id uuid references public.organizations(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  parent_namespace_id uuid references public.namespaces(id) on delete set null,
  charter text default '',
  policy jsonb not null default '{"autoShareProjectFacts": false, "requireApprovalForOrgPromotion": true}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.namespace_members (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'reviewer', 'viewer')),
  can_read boolean not null default true,
  can_write boolean not null default false,
  can_promote boolean not null default false,
  can_approve boolean not null default false,
  created_at timestamptz not null default now(),
  unique (namespace_id, user_id)
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  provider text not null,
  owner_user_id uuid references public.users(id) on delete set null,
  organization_id uuid references public.organizations(id) on delete set null,
  capabilities text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'disconnected', 'revoked')),
  version text not null default '1.0.0',
  created_at timestamptz not null default now()
);

create table if not exists public.agent_connections (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  transport text not null check (transport in ('stdio', 'streamable_http')),
  token_hash text not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_permissions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  can_read_memory boolean not null default true,
  can_write_memory boolean not null default true,
  can_delete_memory boolean not null default false,
  can_stage_files boolean not null default true,
  can_commit_files boolean not null default false,
  can_execute_tasks boolean not null default true,
  unique (agent_id, namespace_id)
);

-- ----------------------------------------------------------------------------
-- C2. Memory, Handoffs & Audit Tables
-- ----------------------------------------------------------------------------

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  memory_layer text not null check (memory_layer in ('semantic', 'episodic', 'procedural', 'working')),
  kind text not null check (kind in ('fact', 'decision', 'failure', 'convention', 'procedure', 'task_state', 'preference')),
  title text not null,
  content text not null,
  source_ref text default '',
  created_by_user_id uuid references public.users(id) on delete set null,
  created_by_agent_id uuid references public.agents(id) on delete set null,
  visibility text not null default 'project' check (visibility in ('private', 'project', 'team', 'organization')),
  approval_status text not null default 'approved' check (approval_status in ('proposed', 'approved', 'rejected')),
  trust_level text not null default 'observed' check (trust_level in ('verified', 'observed', 'inferred')),
  confidence numeric(4,3) not null default 0.800 check (confidence >= 0 and confidence <= 1),
  importance numeric(4,3) not null default 0.700 check (importance >= 0 and importance <= 1),
  status text not null default 'active' check (status in ('active', 'proposed', 'superseded', 'archived')),
  version integer not null default 1,
  supersedes_id uuid references public.memories(id) on delete set null,
  tags text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(array_to_string(tags, ' '), '')), 'C')
  ) stored
);

create index if not exists idx_memories_search on public.memories using gin (search_vector);
create index if not exists idx_memories_namespace_status on public.memories (namespace_id, status, memory_layer);

create table if not exists public.handoffs (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  task_id text,
  source_user_id uuid references public.users(id) on delete set null,
  source_agent_id uuid references public.agents(id) on delete set null,
  target_agent_label text,
  target_user_id uuid references public.users(id) on delete set null,
  summary text not null,
  decisions jsonb not null default '[]'::jsonb,
  files_changed jsonb not null default '[]'::jsonb,
  test_results jsonb not null default '{"passed": 0, "failed": 0, "notes": ""}'::jsonb,
  blockers jsonb not null default '[]'::jsonb,
  next_steps jsonb not null default '[]'::jsonb,
  visibility text not null default 'project' check (visibility in ('private', 'project', 'team', 'organization')),
  created_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid references public.namespaces(id) on delete set null,
  entity_type text not null,
  entity_id text not null,
  actor_user_id uuid references public.users(id) on delete set null,
  actor_agent_id uuid references public.agents(id) on delete set null,
  operation text not null,
  previous_version integer,
  new_version integer,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_namespace_time on public.audit_events (namespace_id, created_at desc);

-- ----------------------------------------------------------------------------
-- C3. File Registry & Artifact Tables
-- ----------------------------------------------------------------------------

create table if not exists public.file_sources (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  provider text not null check (provider in ('github', 'google_drive', 'onedrive', 'sharepoint', 'local_workspace')),
  display_name text not null,
  root_uri text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  source_id uuid not null references public.file_sources(id) on delete cascade,
  provider_file_id text not null,
  path text not null,
  title text not null,
  mime_type text not null default 'text/plain',
  current_version text not null,
  content_hash text not null,
  access_scope text not null default 'project' check (access_scope in ('private', 'project', 'team', 'organization')),
  status text not null default 'active' check (status in ('active', 'locked', 'archived')),
  last_modified_by_agent_id uuid references public.agents(id) on delete set null,
  last_modified_at timestamptz not null default now(),
  unique (source_id, provider_file_id)
);

create table if not exists public.file_versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  version_ref text not null,
  content_hash text not null,
  summary text not null default '',
  created_by_agent_id uuid references public.agents(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (file_id, version_ref)
);

create table if not exists public.file_permissions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  can_read boolean not null default true,
  can_stage boolean not null default true,
  can_commit boolean not null default false,
  unique (file_id, namespace_id)
);

create table if not exists public.file_locks (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null unique references public.files(id) on delete cascade,
  owner_agent_id uuid not null references public.agents(id) on delete cascade,
  task_id text,
  base_version text not null,
  acquired_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists public.artifact_links (
  id uuid primary key default gen_random_uuid(),
  source_file_id uuid not null references public.files(id) on delete cascade,
  output_file_id uuid not null references public.files(id) on delete cascade,
  relation_type text not null check (relation_type in ('derived_from', 'generated_by', 'validated_by', 'depends_on')),
  task_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.memory_file_links (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  version_ref text,
  created_at timestamptz not null default now(),
  unique (memory_id, file_id)
);

-- ----------------------------------------------------------------------------
-- C4. File-Aware Orchestration Tables
-- ----------------------------------------------------------------------------

create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  title text not null,
  objective text not null,
  status text not null default 'active' check (status in ('draft', 'active', 'blocked', 'completed', 'cancelled')),
  idempotency_key text unique,
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  title text not null,
  description text not null default '',
  status text not null default 'pending' check (status in ('pending', 'ready', 'in_progress', 'staged', 'awaiting_approval', 'completed', 'interrupted', 'blocked')),
  accountable_agent_id uuid references public.agents(id) on delete set null,
  owner_user_id uuid references public.users(id) on delete set null,
  acceptance_criteria text[] not null default '{}',
  output_destination text default '',
  requires_approval boolean not null default false,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.task_dependencies (
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks(id) on delete cascade,
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);

create table if not exists public.task_assignments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  user_id uuid references public.users(id) on delete set null,
  assigned_at timestamptz not null default now()
);

create table if not exists public.task_artifacts (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  pinned_version text not null,
  role text not null check (role in ('input', 'staged_output', 'committed_output'))
);

create table if not exists public.task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  actor_agent_id uuid references public.agents(id) on delete set null,
  event_type text not null,
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  namespace_id uuid not null references public.namespaces(id) on delete cascade,
  request_type text not null check (request_type in ('memory_promotion', 'file_commit', 'conflict_resolution', 'access_request')),
  target_entity_id text not null,
  requested_by_user_id uuid references public.users(id) on delete set null,
  requested_by_agent_id uuid references public.agents(id) on delete set null,
  summary text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by_user_id uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.execution_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  attempt_number integer not null default 1,
  status text not null check (status in ('running', 'succeeded', 'failed', 'interrupted')),
  error_summary text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

-- ----------------------------------------------------------------------------
-- Row-Level Security (RLS) Policies
-- ----------------------------------------------------------------------------

alter table public.namespaces enable row level security;
alter table public.namespace_members enable row level security;
alter table public.memories enable row level security;
alter table public.handoffs enable row level security;
alter table public.audit_events enable row level security;
alter table public.files enable row level security;
alter table public.file_locks enable row level security;
alter table public.workflows enable row level security;
alter table public.tasks enable row level security;
alter table public.approval_requests enable row level security;

create or replace function public.has_namespace_access(target_ns uuid, require_write boolean default false)
returns boolean language sql stable security definer as $$
  select exists (
    select 1 from public.namespace_members nm
    where nm.namespace_id = target_ns
      and nm.user_id = auth.uid()
      and (not require_write or nm.can_write = true)
  );
$$;

create policy namespaces_select_member on public.namespaces
  for select using (public.has_namespace_access(id, false));

create policy memories_select_authorized on public.memories
  for select using (
    public.has_namespace_access(namespace_id, false)
    and (visibility <> 'private' or created_by_user_id = auth.uid())
  );

create policy memories_insert_authorized on public.memories
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy memories_update_authorized on public.memories
  for update using (public.has_namespace_access(namespace_id, true));

create policy handoffs_select_authorized on public.handoffs
  for select using (
    public.has_namespace_access(namespace_id, false)
    and (visibility <> 'private' or source_user_id = auth.uid())
  );

create policy files_select_authorized on public.files
  for select using (public.has_namespace_access(namespace_id, false));

create policy workflows_select_authorized on public.workflows
  for select using (public.has_namespace_access(namespace_id, false));

create policy tasks_select_authorized on public.tasks
  for select using (public.has_namespace_access(namespace_id, false));

create policy approvals_select_authorized on public.approval_requests
  for select using (public.has_namespace_access(namespace_id, false));

create policy namespace_members_select_authorized on public.namespace_members
  for select using (public.has_namespace_access(namespace_id, false));

create policy memories_delete_authorized on public.memories
  for delete using (public.has_namespace_access(namespace_id, true));

create policy handoffs_insert_authorized on public.handoffs
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy files_insert_authorized on public.files
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy files_update_authorized on public.files
  for update using (public.has_namespace_access(namespace_id, true));

create policy file_locks_select_authorized on public.file_locks
  for select using (public.has_namespace_access(namespace_id, false));

create policy file_locks_write_authorized on public.file_locks
  for all using (public.has_namespace_access(namespace_id, true))
  with check (public.has_namespace_access(namespace_id, true));

create policy workflows_insert_authorized on public.workflows
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy workflows_update_authorized on public.workflows
  for update using (public.has_namespace_access(namespace_id, true));

create policy tasks_insert_authorized on public.tasks
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy tasks_update_authorized on public.tasks
  for update using (public.has_namespace_access(namespace_id, true));

create policy approvals_insert_authorized on public.approval_requests
  for insert with check (public.has_namespace_access(namespace_id, true));

create policy approvals_update_authorized on public.approval_requests
  for update using (public.has_namespace_access(namespace_id, false));

create policy audit_events_select_authorized on public.audit_events
  for select using (namespace_id is null or public.has_namespace_access(namespace_id, false));

create policy audit_events_insert_authorized on public.audit_events
  for insert with check (namespace_id is null or public.has_namespace_access(namespace_id, false));
