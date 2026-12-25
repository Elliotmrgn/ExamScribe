-- One synthetic bank. Verify incremental downloads with gaps and interleaved updates.
begin;
insert into auth.users(id) values ('44444444-4444-4444-8444-444444444444');
insert into public.study_accounts(owner_id) values ('44444444-4444-4444-8444-444444444444');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
do $$
declare b uuid:=gen_random_uuid(); h bigint; pos bigint:=0; last_seen bigint; n integer;
        seen integer:=0; pages integer:=0; ids text[]:='{}'; batch_ids text[];
begin
 insert into public.study_banks(bank_id,source_key,title) values(b,'load-test','Synthetic');
 insert into public.study_revisions(bank_id,question_id,revision,content)
 select b,i::text,0,jsonb_build_object('text',repeat(md5(i::text),25),'choices',jsonb_build_array('A','B'))
 from generate_series(1,1172) as i;
 insert into public.study_bookmarks(bank_id,question_id,marked) values(b,'1',true);
 select cursor_value into strict h from public.study_sync_heads;
 loop
  select count(*),max(change_id),array_agg(document->>'question_id') filter(where entity='revisions')
    into n,last_seen,batch_ids from public.pull_study_changes(pos,h,100);
  exit when n=0;
  if last_seen<=pos or last_seen>h or n>100 then raise exception 'invalid page'; end if;
  pos:=last_seen; seen:=seen+n; pages:=pages+1; ids:=ids||batch_ids;
  if pages=1 then
    update public.study_bookmarks set marked=false,version=2 where bank_id=b;
  end if;
 end loop;
 if seen<>1173 or pages<>12 or (select count(distinct i) from unnest(ids) i)<>1172 then
  raise exception 'incomplete bank'; end if;
 if (select count(*) from public.pull_study_changes(h,h+1)
     where entity='bookmarks' and document->>'marked'='false')<>1 then
   raise exception 'missed concurrent update'; end if;
 -- Force a byte-limited page, even when the row limit has ample capacity.
 insert into public.study_revisions(bank_id,question_id,revision,content)
 select b,'large-'||i::text,0,jsonb_build_object('text',repeat('a',450000),'choices','[]'::jsonb)
 from generate_series(1,6) as i;
 if (select count(*) from public.pull_study_changes(h+1,h+7))<>4
 or (select count(*) from public.pull_study_changes(h+5,h+7))<>2 then
   raise exception 'byte pagination'; end if;
end $$;
reset role;
select 'passed' as bulk_download;
rollback;
