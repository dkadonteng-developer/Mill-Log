-- Equipment Handover v1. Run once in an organization-owned Supabase project.
-- This is intentionally separate from the obsolete milling daily log schema.
begin;
create table public.handover_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('staff','admin')),
  sections text[] not null default '{}' check (sections <@ array['milling','packing']::text[]),
  active boolean not null default true
);
create table public.equipment_handovers (
  id text primary key check (id ~ '^[A-Za-z0-9-]{1,100}$'),
  category text not null check (category in ('milling','packing')),
  payload jsonb not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  revision bigint not null default 1,
  constraint handover_payload_valid check (
    jsonb_typeof(payload) = 'object'
    and payload ?& array['id','category','noteNo','date','shift','items','verifier','verificationSignature']
    and (payload->>'id' = id) is true
    and (payload->>'category' = category) is true
    and (payload->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') is true
    and (length(trim(payload->>'shift')) between 1 and 60) is true
    and jsonb_typeof(payload->'items') = 'array'
    and case when jsonb_typeof(payload->'items')='array'
      then jsonb_array_length(payload->'items') between 1 and 200 else false end
    and octet_length(payload::text) <= 2000000
  )
);
create index equipment_handovers_section_idx on public.equipment_handovers(category,updated_at desc);
-- Revision audit is deliberately not exposed to browser clients.
create schema if not exists handover_private;
revoke all on schema handover_private from public, anon, authenticated;
create table handover_private.revisions (
  audit_id bigint generated always as identity primary key,
  handover_id text not null,
  actor uuid,
  operation text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  previous_record jsonb,
  current_record jsonb
);
revoke all on handover_private.revisions from public, anon, authenticated;
create function handover_private.stamp_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  new.revision := old.revision + 1;
  return new;
end;
$$;
create trigger stamp_handover_revision before update on public.equipment_handovers
for each row execute function handover_private.stamp_revision();
create function handover_private.audit_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into handover_private.revisions(handover_id,actor,operation,current_record)
    values(new.id,auth.uid(),tg_op,to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into handover_private.revisions(handover_id,actor,operation,previous_record,current_record)
    values(new.id,auth.uid(),tg_op,to_jsonb(old),to_jsonb(new));
  else
    insert into handover_private.revisions(handover_id,actor,operation,previous_record)
    values(old.id,auth.uid(),tg_op,to_jsonb(old));
  end if;
  return null;
end;
$$;
revoke all on function handover_private.audit_revision() from public, anon, authenticated;
create trigger audit_handover_revision after insert or update or delete on public.equipment_handovers
for each row execute function handover_private.audit_revision();
alter table public.handover_members enable row level security;
alter table public.equipment_handovers enable row level security;
revoke all on public.handover_members,public.equipment_handovers from public,anon,authenticated;
grant select on public.handover_members to authenticated;
grant select on public.equipment_handovers to authenticated;
grant insert(id,category,payload,deleted_at) on public.equipment_handovers to authenticated;
grant update(payload,deleted_at) on public.equipment_handovers to authenticated;
grant delete on public.equipment_handovers to authenticated;
create policy "Read own membership" on public.handover_members for select to authenticated
using(user_id=(select auth.uid()));
create policy "Read allowed section records" on public.equipment_handovers for select to authenticated
using(exists(select 1 from public.handover_members m where m.user_id=(select auth.uid()) and m.active
  and (m.role='admin' or (category=any(m.sections) and deleted_at is null))));
create policy "Create allowed section records" on public.equipment_handovers for insert to authenticated
with check(created_by=(select auth.uid()) and updated_by=(select auth.uid())
  and exists(select 1 from public.handover_members m where m.user_id=(select auth.uid()) and m.active
  and (m.role='admin' or (category=any(m.sections) and deleted_at is null))));
create policy "Update allowed section records" on public.equipment_handovers for update to authenticated
using(exists(select 1 from public.handover_members m where m.user_id=(select auth.uid()) and m.active
  and (m.role='admin' or (category=any(m.sections) and deleted_at is null))))
with check(exists(select 1 from public.handover_members m where m.user_id=(select auth.uid()) and m.active
  and (m.role='admin' or (category=any(m.sections) and deleted_at is null))));
create policy "Admins purge trashed records" on public.equipment_handovers for delete to authenticated
using(deleted_at is not null and exists(select 1 from public.handover_members m
  where m.user_id=(select auth.uid()) and m.active and m.role='admin'));
commit;
-- After creating staff accounts in Auth:
-- insert into public.handover_members(user_id,role,sections)
-- select id,'admin',array['milling','packing'] from auth.users where email='ADMIN_EMAIL';
-- For section staff use role 'staff' and array['milling'] or array['packing'].
-- Do not place actual user emails/IDs/passwords in the public repository.
