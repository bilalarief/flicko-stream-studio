-- Run this once in your Supabase project: SQL Editor -> New query -> Run

create table if not exists public.workspaces (
  id text primary key,
  token text unique not null,
  draft jsonb not null,
  published jsonb,
  hidden boolean not null default false,
  version integer not null default 1,
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

create index if not exists workspaces_token_idx on public.workspaces (token);

grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.workspaces to anon, authenticated;

alter table public.workspaces enable row level security;

drop policy if exists "flicko_demo_select" on public.workspaces;
create policy "flicko_demo_select"
  on public.workspaces for select
  to anon, authenticated
  using (true);

drop policy if exists "flicko_demo_insert" on public.workspaces;
create policy "flicko_demo_insert"
  on public.workspaces for insert
  to anon, authenticated
  with check (true);

drop policy if exists "flicko_demo_update" on public.workspaces;
create policy "flicko_demo_update"
  on public.workspaces for update
  to anon, authenticated
  using (true)
  with check (true);

-- Enable live Realtime sync for OBS Broadcast Output & Phone GPS Tracker
alter table public.workspaces replica identity full;
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'workspaces'
  ) then
    alter publication supabase_realtime add table public.workspaces;
  end if;
end $$;
