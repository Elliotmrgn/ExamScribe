-- Development only. Exercise the installed constraints and a detached plain-Postgres restore.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.phase0_testers values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');

-- Apply deployed Storage policy expressions to a disposable relation, never write storage metadata.
create temporary table image_probe(bucket_id text, name text);
alter table image_probe enable row level security;
grant select, insert, update, delete on image_probe to authenticated, anon;
do $$
declare p record;
begin
 select * into strict p from pg_policies where schemaname='storage' and tablename='objects'
 and policyname='phase0_images' and cmd='ALL' and roles='{authenticated}';
 execute format('create policy copied on image_probe for all to authenticated using (%s) with check (%s)',p.qual,p.with_check);
 if not exists(select from storage.buckets where id='phase0-images' and public=false and file_size_limit=2097152
 and allowed_mime_types @> array['image/jpeg','image/png']) then raise exception 'bucket settings'; end if;
end $$;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
insert into image_probe values ('phase0-images',auth.uid()::text||'/test.png');
do $$
declare op uuid:=gen_random_uuid(); item uuid:=gen_random_uuid();
begin
 insert into public.phase0_records values(default,'result',item,1,op,'{"total":1,"correct":1,"synthetic":true}');
 -- A retry after losing the first response must be verified by its operation and contents.
 begin
  insert into public.phase0_records values(default,'result',item,1,op,'{"total":1,"correct":1,"synthetic":true}');
  raise exception 'duplicate accepted';
 exception when unique_violation then null; end;
 if (select count(*) from public.phase0_records where operation_id=op and record_id=item
 and kind='result' and revision=1 and payload='{"total":1,"correct":1,"synthetic":true}')<>1
 then raise exception 'reconciliation failed'; end if;
 insert into public.phase0_records values(default,'draft',item,1,gen_random_uuid(),'{"order":["B","A"],"index":0}');
 insert into public.phase0_records values(default,'draft',item,2,gen_random_uuid(),'{"order":["B","A"],"index":1}');
end $$;

set local "request.jwt.claims" = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$ begin
 if exists(select from image_probe) then raise exception 'image read'; end if;
 update image_probe set name=auth.uid()::text||'/test.png';
 if found then raise exception 'image update'; end if;
 delete from image_probe;
 if found then raise exception 'image delete'; end if;
 begin
  insert into image_probe values('phase0-images','11111111-1111-4111-8111-111111111111/test.png');
  raise exception 'image write';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
set local "request.jwt.claims" = '{}';
do $$ begin if exists(select from image_probe) then raise exception 'anon leak'; end if; end $$;
reset role;

create temporary table restored (
 owner_id uuid, kind text, record_id uuid, revision int, operation_id uuid, payload jsonb,
 primary key(owner_id,kind,record_id,revision), unique(owner_id,operation_id)
);
do $$
declare backup text; subject uuid:='11111111-1111-4111-8111-111111111111';
begin
 select jsonb_agg(r)::text into backup from public.phase0_records r where owner_id=subject;
 insert into restored select * from jsonb_populate_recordset(null::restored,backup::jsonb);
 if (select count(*) from restored)<>3 or exists(
   select * from public.phase0_records where owner_id=subject except select * from restored
 ) then raise exception 'restore mismatch'; end if;
end $$;
select count(*) as restored_rows, (select count(*) from image_probe) as isolated_paths from restored;
rollback;
