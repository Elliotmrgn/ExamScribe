-- A bank version covers all of its questions, edits and annotations in this client.
create function public.save_study_library(p_bank uuid,p_version bigint,p_title text,
 p_metadata jsonb,p_questions jsonb,p_archived boolean)
returns bigint language plpgsql security invoker set search_path='' as $$
declare
 current_bank public.study_banks;
 q jsonb;
 item jsonb;
 n integer;
begin
 select * into strict current_bank from public.study_banks
 where owner_id=auth.uid() and bank_id=p_bank for update;
 if current_bank.metadata->>'operation'=p_metadata->>'operation' then
   return current_bank.version;
 end if;
 if current_bank.version is distinct from p_version then
   raise exception 'Library changed on another device' using errcode='40001';
 end if;
 if not p_archived and (jsonb_typeof(p_questions) is distinct from 'array'
   or jsonb_array_length(p_questions)=0) then raise exception 'Empty library entry'; end if;
 update public.study_banks set metadata=p_metadata,version=version+1,title=p_title,archived=p_archived
 where owner_id=auth.uid() and bank_id=p_bank;
 if p_archived then return p_version+1; end if;
 for q in select value from jsonb_array_elements(p_questions) loop
   n:=0;
   for item in select value from jsonb_array_elements(q->'versions') loop
     if exists(select 1 from public.study_revisions where owner_id=auth.uid() and bank_id=p_bank
         and question_id=q->>'id' and revision=n) then
       if not exists(select 1 from public.study_revisions where owner_id=auth.uid() and bank_id=p_bank
         and question_id=q->>'id' and revision=n and content=item) then
         raise exception 'Revision conflict';
       end if;
     else
       insert into public.study_revisions(bank_id,question_id,revision,content)
       values(p_bank,q->>'id',n,item);
     end if;
     n:=n+1;
   end loop;
   if n=0 or exists(select 1 from public.study_revisions where owner_id=auth.uid()
       and bank_id=p_bank and question_id=q->>'id' and revision>=n) then
     raise exception 'Incomplete revisions';
   end if;
   insert into public.study_annotations as a(bank_id,question_id,active_revision,notes,collections,excluded,reviewed)
    values(p_bank,q->>'id',(q->>'active')::integer,q->>'notes',
      array(select jsonb_array_elements_text(q->'collections')),(q->>'excluded')::boolean,(q->>'reviewed')::boolean)
   on conflict(owner_id,bank_id,question_id) do update set
    active_revision=excluded.active_revision,notes=excluded.notes,collections=excluded.collections,
    excluded=excluded.excluded,reviewed=excluded.reviewed,version=a.version+1
   where (a.active_revision,a.notes,a.collections,a.excluded,a.reviewed) is distinct from
    (excluded.active_revision,excluded.notes,excluded.collections,excluded.excluded,excluded.reviewed);
 end loop;
 return p_version+1;
end $$;
revoke all on function public.save_study_library(uuid,bigint,text,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.save_study_library(uuid,bigint,text,jsonb,jsonb,boolean) to authenticated;
