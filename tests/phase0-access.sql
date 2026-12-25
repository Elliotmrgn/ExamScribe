begin;
create temporary table p0_access(owner_id uuid, id int, revision int, primary key(owner_id,id));
alter table p0_access enable row level security;
grant select,insert,update,delete on p0_access to authenticated;
grant select on p0_access to anon;
create policy own_rows on p0_access for all to authenticated
using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
insert into p0_access values(auth.uid(),1,1);
set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$
begin
 if exists(select from p0_access) then raise exception 'read leak'; end if;
 update p0_access set revision=2;
 if found then raise exception 'update leak'; end if;
 delete from p0_access;
 if found then raise exception 'delete leak'; end if;
 begin
 insert into p0_access values('11111111-1111-4111-8111-111111111111',2,1);
 raise exception 'insert leak';
 exception when insufficient_privilege then null;
 end;
 insert into p0_access values(auth.uid(),1,1);
 update p0_access set revision=2 where revision=1;
 if not found then raise exception 'owner update failed'; end if;
 update p0_access set revision=3 where revision=1;
 if found then raise exception 'stale overwrite'; end if;
 delete from p0_access where revision=2;
 if not found then raise exception 'owner delete failed'; end if;
end $$;
set local role anon;
set local "request.jwt.claims" = '{}';
do $$ begin if exists(select from p0_access) then raise exception 'anonymous leak'; end if; end $$;
reset role;
select count(*)=1 and min(revision)=1 as original_intact from p0_access;
rollback;
