begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.study_accounts(owner_id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

do $$
declare
 b uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 snapshot jsonb:='{"mode":"practice","index":0,"deadline":0,"items":[{"id":"1/1","revision":0}]}';
 attempts_data jsonb:='[{"questionId":"1/1","revision":0,"correct":true}]';
begin
 insert into public.study_banks(bank_id,source_key,title) values(b,'sample','Sample');
 insert into public.study_revisions(bank_id,question_id,revision,content) values
 (b,'1/1',0,'{"text":"Original","choices":[]}'),(b,'1/1',1,'{"text":"Edit","choices":[]}');
 begin
  insert into public.study_revisions(bank_id,question_id,revision,content) values(b,'1/1',3,'{"text":"Gap","choices":[]}');
  raise exception 'revision gap';
 exception when foreign_key_violation then null; end;
 begin
  update public.study_revisions set content='{}';
  raise exception 'mutable history';
 exception when insufficient_privilege then null; end;
 insert into public.study_annotations(bank_id,question_id,notes,collections) values(b,'1/1','mine',array['weak']);
 insert into public.study_bookmarks(bank_id,question_id,marked) values(b,'1/1',true);
 insert into public.study_profiles(bank_id,name,settings) values(b,'daily','{"count":10}');
 insert into public.study_drafts(bank_id,session_id,state) values(b,sid,snapshot);
 update public.study_annotations set active_revision=1,version=2 where bank_id=b;
 begin
  update public.study_annotations set notes='late',version=2 where bank_id=b;
  raise exception 'stale note';
 exception when serialization_failure then null; end;
 if not exists(select from public.study_annotations where bank_id=b and notes='mine' and active_revision=1)
 or not exists(select from public.study_revisions where bank_id=b and revision=0 and content->>'text'='Original')
 then raise exception 'lost edit or source'; end if;
 begin
  perform public.finish_study_quiz(b,sid,1,now(),1,2,attempts_data,'{}');
  raise exception 'bad score';
 exception when check_violation then null; end;
 if not exists(select from public.study_drafts where bank_id=b and state=snapshot and version=1) then raise exception 'lost draft'; end if;
 perform public.finish_study_quiz(b,sid,1,now(),1,1,attempts_data,'{}');
 perform public.finish_study_quiz(b,sid,1,now(),1,1,attempts_data,'{}');
 begin
  perform public.finish_study_quiz(b,sid,1,now(),1,0,attempts_data,'{}');
  raise exception 'mismatched retry accepted';
 exception when serialization_failure then null; end;
 begin
  update public.study_drafts set version=2,state=snapshot where bank_id=b;
  raise exception 'stale draft revived';
 exception when serialization_failure then null; end;
 if not exists(select from public.study_drafts where bank_id=b and state is null and version=2)
 or (select count(*) from public.study_results where bank_id=b and attempts=attempts_data)<>1
 then raise exception 'finish did not reconcile'; end if;
end $$;
set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$ begin
 if exists(select from public.study_revisions) or exists(select from public.study_drafts)
 or exists(select from public.study_profiles) or exists(select from public.study_bookmarks)
 or exists(select from public.study_annotations) or exists(select from public.study_results)
 then raise exception 'cross-owner read'; end if;
end $$;
reset role;
select 'passed' as study_library;
rollback;
