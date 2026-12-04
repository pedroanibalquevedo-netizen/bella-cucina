-- BELLA CUCINA · estado compartido en la nube
-- Ejecutar después de schema.sql y security-hardening.sql en Bella-cucina.
create table if not exists public.app_state (
  id integer primary key check (id = 1),
  payload jsonb not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.app_state enable row level security;
drop policy if exists "app state admins only" on public.app_state;
create policy "app state admins only" on public.app_state
for all to authenticated
using (public.current_user_is_admin())
with check (public.current_user_is_admin());
grant select, insert, update on public.app_state to authenticated;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_state'
  ) then
    alter publication supabase_realtime add table public.app_state;
  end if;
end $$;
