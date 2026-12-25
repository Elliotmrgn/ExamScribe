-- Developer-enrolled accounts. Auth registration alone does not grant study access.
create table public.study_accounts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  display_name text check (length(btrim(display_name)) between 1 and 80)
);
create table public.study_banks (
  owner_id uuid not null default auth.uid() references public.study_accounts(owner_id) on delete cascade,
  bank_id uuid not null,
  source_key text not null check (length(source_key) between 1 and 1024),
  title text not null check (length(btrim(title)) between 1 and 512),
  created_at timestamptz not null default now(),
  primary key(owner_id,bank_id),
  unique(owner_id,source_key)
);
-- Keep completed attempts even when a book is removed, matching local history.
create table public.study_results (
  owner_id uuid not null default auth.uid() references public.study_accounts(owner_id) on delete cascade,
  result_id uuid not null,
  bank_id uuid not null,
  completed_at timestamptz not null,
  mode text not null check (mode in ('practice','test')),
  total integer not null check (total > 0),
  correct integer not null check (correct between 0 and total),
  attempts jsonb check (jsonb_typeof(attempts)='array' and jsonb_array_length(attempts)=total
    and octet_length(attempts::text)<=2097152),
  primary key(owner_id,result_id)
);
create index study_results_history on public.study_results(owner_id,bank_id,completed_at desc);
alter table public.study_accounts enable row level security;
alter table public.study_banks enable row level security;
alter table public.study_results enable row level security;
revoke all on public.study_accounts, public.study_banks, public.study_results from public, anon, authenticated;
grant select on public.study_accounts, public.study_banks, public.study_results to authenticated;
grant update(display_name) on public.study_accounts to authenticated;
grant insert(bank_id,source_key,title) on public.study_banks to authenticated;
grant insert(result_id,bank_id,completed_at,mode,total,correct,attempts) on public.study_results to authenticated;
create policy account_self on public.study_accounts for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy bank_self on public.study_banks for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy result_self on public.study_results for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
