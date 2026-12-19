-- ============================================================================
-- Cairn — Optional Lightweight Team Sync Table (Supabase PostgreSQL)
-- Enables server-side push/pull sync for shared team, project, and org
-- namespaces via /api/sync/*. Personal namespaces are NEVER synced here.
-- Run this once in your Supabase SQL Editor when enabling team sync.
-- ============================================================================

create table if not exists public.cairn_workspace_snapshots (
  namespace_id text primary key,
  scope_type text not null check (scope_type in ('organization', 'team', 'project')),
  namespace_name text not null,
  payload jsonb not null,
  updated_by_user_id text not null,
  updated_by_agent_id text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_cairn_sync_scope
  on public.cairn_workspace_snapshots (scope_type, updated_at desc);

alter table public.cairn_workspace_snapshots enable row level security;

-- Lock direct anon/public reads down; server-side /api/sync/* uses the
-- service role key behind explicit Cairn namespace authorization checks.
drop policy if exists "cairn_sync_deny_public" on public.cairn_workspace_snapshots;
create policy "cairn_sync_deny_public"
  on public.cairn_workspace_snapshots
  for all
  using (false)
  with check (false);
