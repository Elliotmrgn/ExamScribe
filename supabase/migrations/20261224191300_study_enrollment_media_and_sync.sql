-- Enroll only by explicit Auth UUID, outside the client API.
create schema study_private;
revoke all on schema study_private from public, anon, authenticated;
create function study_private.enroll(p_user uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
begin
  if not exists (select 1 from auth.users where id=p_user and email_confirmed_at is not null
    and deleted_at is null and not is_anonymous) then
    raise exception 'A confirmed permanent user is required' using errcode='22023';
  end if;
  insert into public.study_accounts(owner_id) values(p_user) on conflict(owner_id) do nothing;
  return p_user;
end $$;
revoke all on function study_private.enroll(uuid) from public, anon, authenticated;

-- One transaction-scoped row lock per account serializes cursor assignment through commit.
-- A global sequence could skip an older write that commits after a newer one.
create table public.study_sync_heads (
  owner_id uuid primary key references public.study_accounts(owner_id) on delete cascade,
  cursor_value bigint not null check(cursor_value between 1 and 9007199254740991)
);
alter table public.study_sync_heads enable row level security;
revoke all on public.study_sync_heads from public, anon, authenticated;
grant select on public.study_sync_heads to authenticated;
create policy read_self on public.study_sync_heads for select to authenticated
  using(owner_id=(select auth.uid()));

-- AFTER insert initializes the account counter only once its FK target exists.
create function study_private.init_head() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.study_sync_heads(owner_id,cursor_value) values(new.owner_id,1);
  return new;
end $$;
revoke all on function study_private.init_head() from public, anon, authenticated;
create trigger init_head after insert on public.study_accounts
  for each row execute function study_private.init_head();

create function study_private.stamp_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name <> 'study_banks' and tg_table_name <> 'study_results' then
    perform 1 from public.study_banks where owner_id=new.owner_id and bank_id=new.bank_id and not archived for share;
    if not found then raise exception 'Bank unavailable or archived' using errcode='23503'; end if;
  end if;
  update public.study_sync_heads set cursor_value=cursor_value+1
  where owner_id=new.owner_id returning cursor_value into new.change_id;
  if not found then raise exception 'Study membership required' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function study_private.stamp_change() from public, anon, authenticated;

-- This foundation migration precedes library imports. Never silently omit historical rows.
do $$
declare t text;
begin
  lock table public.study_accounts in access exclusive mode;
  if exists(select from public.study_accounts) then raise exception 'Existing accounts require backfill'; end if;
  foreach t in array array['study_banks','study_revisions','study_annotations','study_bookmarks',
                           'study_profiles','study_drafts','study_results'] loop
    execute format('alter table public.%I add column change_id bigint not null',t);
    execute format('create unique index %I on public.%I(owner_id,change_id)',t||'_changes',t);
    execute format('create trigger stamp_change before insert or update on public.%I
                    for each row execute function study_private.stamp_change()',t);
  end loop;
end $$;

-- Immutable image names prevent a later upload from changing an earlier quiz's exhibit.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('study-images','study-images',false,5242880,array['image/png','image/jpeg']);
create policy study_image_read on storage.objects for select to authenticated
 using(bucket_id='study-images' and (storage.foldername(name))[1]=(select auth.uid())::text
   and exists(select from public.study_accounts a where a.owner_id=(select auth.uid())));
create policy study_image_upload on storage.objects for insert to authenticated
 with check(bucket_id='study-images' and (storage.foldername(name))[1]=(select auth.uid())::text
   and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|jpeg)$'
   and exists(select from public.study_banks b where b.owner_id=(select auth.uid())
     and b.bank_id::text=(storage.foldername(name))[2] and not b.archived));

-- One atomic edit. A stale annotation version rolls back the accompanying new revision.
create function public.publish_study_revision(p_bank uuid, p_question text, p_revision integer,
  p_content jsonb, p_expected_version bigint) returns bigint
language plpgsql security invoker set search_path='' as $$
declare saved bigint;
begin
  if p_revision < 1 then raise exception 'Import the original separately' using errcode='22023'; end if;
  insert into public.study_revisions(bank_id,question_id,revision,content)
    values(p_bank,p_question,p_revision,p_content);
  if p_expected_version=0 then
    insert into public.study_annotations(bank_id,question_id,active_revision)
      values(p_bank,p_question,p_revision) returning version into saved;
  else
    update public.study_annotations set active_revision=p_revision,version=version+1
     where owner_id=auth.uid() and bank_id=p_bank and question_id=p_question and version=p_expected_version
     returning version into saved;
    if not found then raise exception 'Stale annotation' using errcode='40001'; end if;
  end if;
  return saved;
end $$;
revoke all on function public.publish_study_revision(uuid,text,integer,jsonb,bigint) from public,anon;
grant execute on function public.publish_study_revision(uuid,text,integer,jsonb,bigint) to authenticated;

-- Read only the newest state per entity. Bound the response by both rows and bytes.
create function public.pull_study_changes(p_after bigint,p_through bigint,p_limit integer default 100)
returns table(change_id bigint,entity text,document jsonb)
language plpgsql stable security invoker set search_path='' as $$
declare item record; used bigint:=0;
begin
  if p_after is null or p_through is null or p_after<0 or p_through<p_after
     or p_limit is null or p_limit not between 1 and 250 then
    raise exception 'Invalid study page' using errcode='22023';
  end if;
  for item in
    select * from (
      (select s.change_id as seq,'banks'::text as kind,to_jsonb(s) as doc from public.study_banks s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'revisions'::text as kind,to_jsonb(s) as doc from public.study_revisions s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'annotations'::text as kind,to_jsonb(s) as doc from public.study_annotations s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'bookmarks'::text as kind,to_jsonb(s) as doc from public.study_bookmarks s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'profiles'::text as kind,to_jsonb(s) as doc from public.study_profiles s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'drafts'::text as kind,to_jsonb(s) as doc from public.study_drafts s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
      union all
      (select s.change_id as seq,'results'::text as kind,to_jsonb(s) as doc from public.study_results s
       where s.owner_id=auth.uid() and s.change_id>p_after and s.change_id<=p_through
       order by s.change_id limit p_limit)
    ) page order by seq limit p_limit
  loop
    if used>0 and used+octet_length(item.doc::text)>2097152 then exit; end if;
    used:=used+octet_length(item.doc::text);
    change_id:=item.seq; entity:=item.kind; document:=item.doc;
    return next;
  end loop;
end $$;
revoke all on function public.pull_study_changes(bigint,bigint,integer) from public,anon;
grant execute on function public.pull_study_changes(bigint,bigint,integer) to authenticated;
