begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
insert into public.study_accounts(owner_id) values ('11111111-1111-4111-8111-111111111111');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare
 b uuid:=gen_random_uuid();
 qs jsonb:='[{"id":"1","versions":[{"text":"q","choices":[]},{"text":"q2","choices":[]}],"active":1,"notes":"","collections":[],"excluded":false,"reviewed":false}]';
begin
 insert into public.study_banks(bank_id,source_key,title) values(b,'sample','Sample');
 for i in 1..2 loop
   if public.save_study_library(b,1,'Sample','{"operation":"1"}',qs,false)<>2 then raise exception 'retry'; end if;
 end loop;
 perform public.save_study_library(b,2,'Sample','{"operation":"2"}',jsonb_set(qs,'{0,notes}','"saved"'),false);
 if (select notes from public.study_annotations where bank_id=b)<>'saved' then raise exception 'missing annotation';end if;
 begin
   perform public.save_study_library(b,2,'Sample','{"operation":"3"}',qs,false);
   raise exception 'accepted stale write';
 exception when serialization_failure then null;end;
 perform public.save_study_library(b,3,'Sample','{"operation":"4"}','[]',true);
end $$;
rollback;
