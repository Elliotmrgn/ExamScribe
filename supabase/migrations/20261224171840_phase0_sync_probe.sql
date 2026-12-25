-- Development only. Provision testers explicitly by Auth user ID from the dashboard.
create table public.phase0_testers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.phase0_records (
  owner_id uuid not null default auth.uid() references public.phase0_testers(user_id) on delete cascade,
  kind text not null check (kind in ('bank','draft','result','note')),
  record_id uuid not null,
  revision integer not null check (revision > 0 and (kind <> 'result' or revision = 1)),
  operation_id uuid not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2097152),
  primary key(owner_id,kind,record_id,revision),
  unique(owner_id,operation_id)
);
alter table public.phase0_testers enable row level security;
alter table public.phase0_records enable row level security;
revoke all on public.phase0_testers, public.phase0_records from public, anon, authenticated;
grant select on public.phase0_testers to authenticated;
grant select, insert on public.phase0_records to authenticated;
create policy tester_self on public.phase0_testers for select to authenticated
  using (user_id = (select auth.uid()));
create policy read_own on public.phase0_records for select to authenticated
  using (owner_id = (select auth.uid()));
create policy append_own on public.phase0_records for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.phase0_testers where user_id = (select auth.uid())));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('phase0-images','phase0-images',false,2097152,array['image/jpeg','image/png']);
create policy phase0_images on storage.objects for all to authenticated
using (bucket_id = 'phase0-images' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.phase0_testers where user_id = (select auth.uid())))
with check (bucket_id = 'phase0-images' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.phase0_testers where user_id = (select auth.uid())));
