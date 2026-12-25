-- Only run in examscribe-dev. No identities or data survive rollback.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.phase0_testers values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare rec uuid := gen_random_uuid(); op uuid := gen_random_uuid();
begin
 insert into public.phase0_records values(default,'draft',rec,1,op,'{"index":0}');
 if not exists(select from public.phase0_records where record_id=rec) then raise exception 'owner read'; end if;
 begin
  insert into public.phase0_records values(default,'draft',rec,2,op,'{}');
  raise exception 'duplicate operation';
 exception when unique_violation then null; end;
 insert into public.phase0_records values(default,'draft',rec,2,gen_random_uuid(),'{"index":1}');
 begin
  insert into public.phase0_records values(default,'draft',rec,2,gen_random_uuid(),'{}');
  raise exception 'conflicting revision';
 exception when unique_violation then null; end;
 begin
  update public.phase0_records set payload='{}' where record_id=rec;
  raise exception 'mutable';
 exception when insufficient_privilege then null; end;
end $$;
set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$ begin
 if exists(select from public.phase0_records) then raise exception 'read leak'; end if;
 begin
  insert into public.phase0_records values('11111111-1111-4111-8111-111111111111','bank',gen_random_uuid(),1,gen_random_uuid(),'{}');
  raise exception 'insert leak';
 exception when insufficient_privilege then null; end;
end $$;
set local "request.jwt.claims" = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
do $$ begin
 begin
  insert into public.phase0_records values(default,'result',gen_random_uuid(),1,gen_random_uuid(),'{}');
  raise exception 'unenrolled write';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
set local "request.jwt.claims" = '{}';
do $$ begin
 begin
  perform 1 from public.phase0_records;
  raise exception 'anonymous access';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select count(*)=2 as revisions_intact from public.phase0_records where owner_id='11111111-1111-4111-8111-111111111111';
rollback;
