begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
insert into public.study_accounts(owner_id) values ('11111111-1111-4111-8111-111111111111');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
do $$
declare b uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
begin
 insert into public.study_banks(bank_id,source_key,title) values(b,'sample','Sample');
 insert into public.study_drafts(bank_id,session_id,state) values(b,sid,
 '{"mode":"test","deadline":12345,"index":0,"items":[{"flag":true,"answers":["B"]}]}');
 update public.study_drafts set version=2,state=jsonb_set(state,'{items,0,answers}','["A"]') where bank_id=b and version=1;
 update public.study_drafts set version=2,state=null where bank_id=b and version=1;
 if found or not exists(select from public.study_drafts where bank_id=b and version=2 and state#>>'{items,0,answers,0}'='A')
 then raise exception 'Stale draft accepted';end if;
 update public.study_drafts set version=3,state=null where bank_id=b and version=2;
 if not found then raise exception 'Unable to clear completed draft';end if;
end $$;
rollback;
