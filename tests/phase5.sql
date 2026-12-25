begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
insert into public.study_accounts(owner_id) values ('11111111-1111-4111-8111-111111111111');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare b uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
begin
 insert into public.study_banks(bank_id,source_key,title) values(b,'sample','Sample');
 insert into public.study_revisions(bank_id,question_id,revision,content) values(b,'1/1',0,'{"text":"Demo","choices":[]}');
 insert into public.study_results(bank_id,result_id,mode,completed_at,total,correct,summary,attempts)
 values(b,r,'practice',now(),1,1,'{"pct":100}','[{"correct":true}]');
 insert into public.study_bookmarks(bank_id,question_id,marked) values(b,'1/1',true);
 insert into public.study_profiles(bank_id,name,settings) values(b,'Demo','{"name":"Demo"}');
 update public.study_bookmarks set marked=false,version=2 where bank_id=b and version=1;
 update public.study_profiles set settings=null,version=2 where bank_id=b and version=1;
 if (select count(*) from public.study_results where result_id=r)<>1
 or not exists(select from public.study_bookmarks where bank_id=b and not marked)
 or not exists(select from public.study_profiles where bank_id=b and settings is null)
 then raise exception 'Progress mismatch';end if;
end $$;
rollback;
