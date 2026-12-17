-- Migration: create_user_agenda_state
create table if not exists public.user_agenda_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  schema_version integer not null default 1,
  tasks jsonb not null default '[]'::jsonb,
  goals jsonb not null default '[]'::jsonb,
  habits jsonb not null default '[]'::jsonb,
  checkins jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_agenda_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_user_agenda_state_updated_at on public.user_agenda_state;
create trigger trg_user_agenda_state_updated_at
  before update on public.user_agenda_state
  for each row
  execute function public.handle_agenda_updated_at();

alter table public.user_agenda_state enable row level security;

revoke all on public.user_agenda_state from anon;
grant select, insert, update, delete on public.user_agenda_state to authenticated;

create policy "Users can view own agenda state"
  on public.user_agenda_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own agenda state"
  on public.user_agenda_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own agenda state"
  on public.user_agenda_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own agenda state"
  on public.user_agenda_state
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
