-- Disposable PostgreSQL sizing exercise. Synthetic data only.
begin;
create temporary table p0_questions (
  owner_id uuid, bank_id uuid, question_id text, content jsonb not null,
  primary key(owner_id, bank_id, question_id)
);
create temporary table p0_results (
  owner_id uuid, bank_id uuid, result_id uuid, completed_at timestamptz,
  attempts jsonb not null, primary key(owner_id,result_id)
);
create index on p0_results(owner_id,bank_id,completed_at);
insert into p0_questions
select md5('owner')::uuid, md5(b::text)::uuid, q::text,
  jsonb_build_object('text', (select string_agg(md5(concat(b,'/',q,'/',n)), '') from generate_series(1,25) n),
    'answer','A','choices',jsonb_build_array('A','B','C','D'))
from generate_series(1,3) b cross join generate_series(1,1041) q;
insert into p0_results
select md5('owner')::uuid, md5('1')::uuid, md5(r::text)::uuid, now(),
  jsonb_agg(jsonb_build_object('questionId',concat(1+q%12,'/',1+(r*31+q*17)%90),'revision',r%3,'chapter',1+q%12,
    'selected',array[chr(65+(r+q)%4)],'expected',array[chr(65+(r+q+q%3)%4)],'status','answered','correct',q%3=0))
from generate_series(1,100) r cross join generate_series(1,30) q group by r;
select name, pg_total_relation_size(name::regclass) as bytes_including_indexes
from (values ('p0_questions'), ('p0_results')) as sizes(name);
rollback;
