begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.study_accounts(owner_id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare b uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
begin
 update public.study_accounts set display_name='Tester';
 if (select count(*) from public.study_accounts)<>1 then raise exception 'account leak'; end if;
 insert into public.study_banks(bank_id,source_key,title) values(b,'fixture','Demo');
 insert into public.study_results(result_id,bank_id,completed_at,mode,total,correct,attempts)
 values(r,b,now(),'practice',1,1,'[{"correct":true}]');
 if not exists(select from public.study_results where result_id=r) then raise exception 'missing result'; end if;
 begin
 insert into public.study_results(result_id,bank_id,completed_at,mode,total,correct) values(r,b,now(),'test',1,1);
 raise exception 'duplicate';
 exception when unique_violation then null; end;
 begin
 insert into public.study_results(result_id,bank_id,completed_at,mode,total,correct) values(gen_random_uuid(),b,now(),'test',1,2);
 raise exception 'invalid score';
 exception when check_violation then null; end;
end $$;
set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$ begin
 if exists(select from public.study_banks) or exists(select from public.study_results) then raise exception 'leak'; end if;
 begin
 insert into public.study_banks(owner_id,bank_id,source_key,title)
 values('11111111-1111-4111-8111-111111111111',gen_random_uuid(),'fake','Demo');
 raise exception 'spoofed owner';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
 begin
 perform 1 from public.study_results;
 raise exception 'anonymous read';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'passed' as foundation;
rollback;
