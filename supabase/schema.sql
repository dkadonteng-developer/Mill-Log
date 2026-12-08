-- Run in a dedicated Supabase project's SQL editor as project owner.
begin;
create table public.mill_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('operator','admin'))
);
create table public.mill_logs (
  id text primary key check (id ~ '^log_[0-9]+_[a-z0-9]+$'),
  created_by uuid not null default auth.uid() references auth.users(id),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint valid_payload check (
    jsonb_typeof(payload) = 'object'
    and payload ?& array['id','mill','period','shift','recordedDate','supervisor','stops','totalDowntime','createdAt']
    and payload->>'id' = id
    and payload->>'mill' in ('Mill 1','Mill 2','Mill 3','Mill 4','Mill 5')
    and payload->>'period' in ('22:00 - 06:00','06:00 - 14:00','14:00 - 22:00')
    and jsonb_typeof(payload->'stops') = 'array'
    and jsonb_typeof(payload->'totalDowntime') = 'number'
    and octet_length(payload::text) <= 250000
  )
);
create index mill_logs_created_by_idx on public.mill_logs(created_by);
alter table public.mill_members enable row level security;
alter table public.mill_logs enable row level security;
revoke all on public.mill_members, public.mill_logs from anon, authenticated;
grant select on public.mill_members to authenticated;
grant select, insert, delete on public.mill_logs to authenticated;
grant update(deleted_at) on public.mill_logs to authenticated;
create policy "Members can read own role" on public.mill_members
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Operators see own active logs; admins see all" on public.mill_logs
  for select to authenticated using (
    exists (select 1 from public.mill_members m where m.user_id = (select auth.uid())
      and (m.role = 'admin' or (created_by = m.user_id and deleted_at is null)))
  );
create policy "Members can submit own logs" on public.mill_logs
  for insert to authenticated with check (
    created_by = (select auth.uid()) and exists (
      select 1 from public.mill_members m where m.user_id = (select auth.uid())
        and (m.role = 'admin' or deleted_at is null)
    )
  );
create policy "Admins can move logs to or from trash" on public.mill_logs
  for update to authenticated using (
    exists (select 1 from public.mill_members m where m.user_id = (select auth.uid()) and m.role = 'admin')
  ) with check (
    exists (select 1 from public.mill_members m where m.user_id = (select auth.uid()) and m.role = 'admin')
  );
create policy "Admins can permanently delete trashed logs" on public.mill_logs
  for delete to authenticated using (
    deleted_at is not null and exists (select 1 from public.mill_members m
      where m.user_id = (select auth.uid()) and m.role = 'admin')
  );
commit;
-- After creating a user in Authentication > Users, authorize them using:
-- insert into public.mill_members(user_id, role)
-- select id, 'admin' from auth.users where email = 'YOUR_ADMIN_EMAIL';
-- For operators use 'operator'. Never grant member writes to browser clients.
