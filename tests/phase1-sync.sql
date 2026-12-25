-- Only synthetic users. The Storage policy test copies expressions, never changes Storage metadata.
begin;
insert into auth.users(id,email_confirmed_at) values
 ('11111111-1111-4111-8111-111111111111',now()),('22222222-2222-4222-8222-222222222222',now()),
 ('33333333-3333-4333-8333-333333333333',null);
select study_private.enroll('11111111-1111-4111-8111-111111111111');
select study_private.enroll('11111111-1111-4111-8111-111111111111');
select study_private.enroll('22222222-2222-4222-8222-222222222222');
do $$ begin
 begin
  perform study_private.enroll('33333333-3333-4333-8333-333333333333');
  raise exception 'unconfirmed enrollment';
 exception when invalid_parameter_value then null; end;
end $$;
create temporary table media_fixture(bucket_id text,name text);
alter table media_fixture enable row level security;
grant all on media_fixture to authenticated, anon;
do $$
declare r text; w text;
begin
 select qual into strict r from pg_policies where schemaname='storage' and tablename='objects' and policyname='study_image_read';
 select with_check into strict w from pg_policies where schemaname='storage' and tablename='objects' and policyname='study_image_upload';
 execute format('create policy fixture_read on media_fixture for select to authenticated using (%s)',r);
 execute format('create policy fixture_write on media_fixture for insert to authenticated with check (%s)',replace(w,'objects.name','media_fixture.name'));
 if not exists(select from storage.buckets where id='study-images' and not public and file_size_limit=5242880
  and allowed_mime_types=array['image/png','image/jpeg']) then raise exception 'bucket settings'; end if;
end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare b uuid:=gen_random_uuid(); h bigint; source jsonb:='{"text":"First","choices":[]}';
begin
 begin
  perform study_private.enroll(auth.uid());
  raise exception 'client enrollment';
 exception when insufficient_privilege then null; end;
 begin
  update public.study_sync_heads set cursor_value=100;
  raise exception 'client changed head';
 exception when insufficient_privilege then null; end;
 insert into public.study_banks(bank_id,title,source_key) values(b,'Demo','source');
 insert into media_fixture values ('study-images',auth.uid()::text||'/'||b::text||'/'||gen_random_uuid()::text||'.png');
 if (select count(*) from media_fixture)<>1 then raise exception 'owner media read'; end if;
 begin
  insert into media_fixture values ('study-images',auth.uid()::text||'/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text||'.png');
  raise exception 'upload for missing bank';
 exception when insufficient_privilege then null; end;
 insert into public.study_revisions(bank_id,question_id,revision,content) values(b,'q',0,source);
 perform public.publish_study_revision(b,'q',1,source,0);
 select cursor_value into strict h from public.study_sync_heads;
 if h<>5 or (select array_agg(c.change_id order by c.change_id) from public.pull_study_changes(0,h,2) c)
   is distinct from array[2,3]::bigint[] then raise exception 'bad page'; end if;
 if (select count(*) from public.pull_study_changes(3,h))<>2 then raise exception 'bad continuation'; end if;
 begin
  perform public.publish_study_revision(b,'q',2,source,10);
  raise exception 'lost edit';
 exception when serialization_failure then null; end;
 if exists(select from public.study_revisions where revision=2) or (select cursor_value from public.study_sync_heads)<>h then
  raise exception 'failed edit left data'; end if;
 insert into public.study_bookmarks(bank_id,question_id,marked) values(b,'q',true);
 update public.study_bookmarks set marked=false,version=2 where bank_id=b;
 if exists(select from public.pull_study_changes(h,h)) or
  (select count(*) from public.pull_study_changes(h,h+2) where entity='bookmarks' and document->>'marked'='false')<>1
  then raise exception 'bookmark removal'; end if;
 update public.study_banks set archived=true,version=2 where bank_id=b;
 begin
  update public.study_bookmarks set marked=true,version=3 where bank_id=b;
  raise exception 'archived write';
 exception when foreign_key_violation then null; end;
 if not exists(select from public.pull_study_changes(h+2,h+3) where entity='banks' and document->>'archived'='true')
  then raise exception 'missing archive'; end if;
end $$;
set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$ begin
 if exists(select from public.pull_study_changes(0,100)) or exists(select from media_fixture)
  or (select cursor_value from public.study_sync_heads)<>1 then raise exception 'account leak'; end if;
end $$;
set local role anon;
do $$ begin
 begin
  perform 1 from public.pull_study_changes(0,100);
  raise exception 'anonymous access';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'passed' as enrollment_storage_sync;
rollback;
