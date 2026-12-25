-- Study documents stay close to the local backup format. Never trust client ownership fields.
alter table public.study_banks
  add column metadata jsonb not null default '{}' check (jsonb_typeof(metadata)='object' and octet_length(metadata::text)<=262144),
  add column archived boolean not null default false,
  add column version bigint not null default 1;
grant insert(metadata), update(metadata,title,archived,version) on public.study_banks to authenticated;

alter table public.study_results add column summary jsonb not null default '{}'
  check (jsonb_typeof(summary)='object' and octet_length(summary::text)<=262144);
grant insert(summary) on public.study_results to authenticated;

-- Revision zero is the source. Each later revision needs the preceding row.
create table public.study_revisions (
  owner_id uuid not null default auth.uid(),
  bank_id uuid not null,
  question_id text not null check (length(question_id) between 1 and 256),
  revision integer not null check (revision>=0),
  previous_revision integer generated always as (case when revision>0 then revision-1 end) stored,
  content jsonb not null check (jsonb_typeof(content)='object'
    and content ?& array['text','choices'] and jsonb_typeof(content->'text')='string'
    and jsonb_typeof(content->'choices')='array' and octet_length(content::text)<=524288),
  primary key(owner_id,bank_id,question_id,revision),
  foreign key(owner_id,bank_id) references public.study_banks on delete cascade,
  foreign key(owner_id,bank_id,question_id,previous_revision) references public.study_revisions
);
create index study_previous on public.study_revisions(owner_id,bank_id,question_id,previous_revision);

create table public.study_annotations (
  owner_id uuid not null default auth.uid(),
  bank_id uuid not null,
  question_id text not null,
  active_revision integer not null default 0,
  notes text not null default '' check (octet_length(notes)<=65536),
  collections text[] not null default '{}' check (cardinality(collections)<=256 and octet_length(collections::text)<=32768),
  excluded boolean not null default false,
  reviewed boolean not null default false,
  version bigint not null default 1,
  primary key(owner_id,bank_id,question_id),
  foreign key(owner_id,bank_id,question_id,active_revision) references public.study_revisions on delete cascade
);
create table public.study_bookmarks (
  owner_id uuid not null default auth.uid(),
  bank_id uuid not null,
  question_id text not null,
  source_revision integer not null default 0 check(source_revision=0),
  marked boolean not null,
  version bigint not null default 1,
  primary key(owner_id,bank_id,question_id),
  foreign key(owner_id,bank_id,question_id,source_revision) references public.study_revisions on delete cascade
);
create table public.study_profiles (
  owner_id uuid not null default auth.uid(),
  bank_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 256),
  settings jsonb check (jsonb_typeof(settings)='object' and octet_length(settings::text)<=65536),
  version bigint not null default 1,
  primary key(owner_id,bank_id,name),
  foreign key(owner_id,bank_id) references public.study_banks on delete cascade
);
-- A cleared or completed draft keeps its version to reject late saves.
create table public.study_drafts (
  owner_id uuid not null default auth.uid(),
  bank_id uuid not null,
  session_id uuid not null,
  state jsonb check (jsonb_typeof(state)='object' and octet_length(state::text)<=2097152
    and state ?& array['mode','deadline','items','index']
    and state->>'mode' in ('practice','test') and jsonb_typeof(state->'mode')='string'
    and jsonb_typeof(state->'deadline')='number' and (state->>'deadline')::bigint>=0
    and jsonb_typeof(state->'items')='array' and jsonb_typeof(state->'index')='number'
    and (state->>'index')::integer between 0 and jsonb_array_length(state->'items')-1),
  version bigint not null default 1,
  primary key(owner_id,bank_id),
  foreign key(owner_id,bank_id) references public.study_banks on delete cascade
);

create function public.study_check_version() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.version is distinct from old.version+1 then
    raise exception 'Stale study version' using errcode='40001';
  end if;
  return new;
end $$;
revoke all on function public.study_check_version() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['study_revisions','study_annotations','study_bookmarks','study_profiles','study_drafts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy own_rows on public.%I for all to authenticated
        using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',t);
  end loop;
  foreach t in array array['study_banks','study_annotations','study_bookmarks','study_profiles','study_drafts'] loop
    execute format('create trigger check_version before update on public.%I
      for each row execute function public.study_check_version()',t);
  end loop;
end $$;
grant insert(bank_id,question_id,revision,content) on public.study_revisions to authenticated;
grant insert(bank_id,question_id,active_revision,notes,collections,excluded,reviewed),
  update(active_revision,notes,collections,excluded,reviewed,version) on public.study_annotations to authenticated;
grant insert(bank_id,question_id,marked), update(marked,version) on public.study_bookmarks to authenticated;
grant insert(bank_id,name,settings), update(settings,version) on public.study_profiles to authenticated;
grant insert(bank_id,session_id,state), update(session_id,state,version) on public.study_drafts to authenticated;

-- Use the session UUID as the stable result ID. A retry must match the complete stored result.
create function public.finish_study_quiz(p_bank uuid, p_session uuid, p_version bigint,
  p_completed timestamptz, p_total integer, p_correct integer, p_attempts jsonb, p_summary jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare saved_mode text; item_count integer;
begin
  select d.state->>'mode',jsonb_array_length(d.state->'items') into saved_mode,item_count from public.study_drafts d
    where d.owner_id=auth.uid() and d.bank_id=p_bank and d.session_id=p_session
      and d.version=p_version and d.state is not null
    for update;
  if not found then
    if exists(select 1 from public.study_results r where r.owner_id=auth.uid()
       and r.result_id=p_session and r.bank_id=p_bank and r.completed_at=p_completed
       and r.total=p_total and r.correct=p_correct and r.attempts=p_attempts and r.summary=p_summary)
    then return p_session; end if;
    raise exception 'Quiz changed or already completed' using errcode='40001';
  end if;
  if p_attempts is null or item_count<>p_total then raise exception 'Missing attempts'; end if;
  insert into public.study_results(result_id,bank_id,completed_at,mode,total,correct,attempts,summary)
  values(p_session,p_bank,p_completed,saved_mode,p_total,p_correct,p_attempts,p_summary);
  update public.study_drafts set state=null, version=version+1 where owner_id=auth.uid() and bank_id=p_bank;
  return p_session;
end $$;
revoke all on function public.finish_study_quiz(uuid,uuid,bigint,timestamptz,integer,integer,jsonb,jsonb) from public,anon;
grant execute on function public.finish_study_quiz(uuid,uuid,bigint,timestamptz,integer,integer,jsonb,jsonb) to authenticated;
