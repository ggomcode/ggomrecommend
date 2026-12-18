-- =====================================================================
-- KCUE · 23단계: 진급 실행 (진급명렬 → 재학생 명단 enrolled_students 갱신) + 되돌리기
-- ---------------------------------------------------------------------
-- 화면(관리자 > 학생 관리 > 진급명렬)이 계획을 만들어 보내면 서버가 한 번에(트랜잭션) 반영합니다.
--   1) 졸업: 지금 3학년 재학생 → 졸업생. 학번 = 대입학년도 4자리 + 지금 학번 (예: 30101 → 202730101)
--   2) 진급: 진급명렬의 구 학년·반·번호 → 신 학년·반·번호, 학번 = 학년 + 반 2자리 + 번호 2자리 (예: 20315 → 30207)
--   3) 새 학생: 진급명렬에 구 정보가 없는 줄(신입생·전입생) → 새 재학생
--   · 학번이 바뀌면 public 스키마에서 student_code 열이 있는 모든 표(학추·농어촌·수능원서·의향조사 등)의 학번도 같이 바꿈
--     (서로 겹치지 않게 '~임시학번' 을 거쳐 두 번에 나눠 바꿈)
--   · 이름·연락처는 화면이 암호화·해시한 값으로만 받음 (평문은 서버로 오지 않음)
--   · 실행 직전 상태를 kcue_private.promotion_runs 에 저장 → 마지막 실행은 [되돌리기] 가능
--   · 대입 합불(kcue_private) 자료는 학년도별 시트 기준이라 건드리지 않음
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (재실행 안전)
-- 선행: 21단계(진급명렬)
-- =====================================================================

begin;

create table if not exists kcue_private.promotion_runs (
  id          bigint generated always as identity primary key,
  new_year    integer not null,
  grad_year   integer not null,
  actor       uuid,
  created_at  timestamptz not null default now(),
  code_map    jsonb not null,          -- [{old, new}]
  before_rows jsonb not null,          -- 바뀌기 전 enrolled_students 행들 (to_jsonb)
  inserted_ids jsonb not null default '[]'::jsonb,
  summary     jsonb,
  undone_at   timestamptz
);
alter table kcue_private.promotion_runs enable row level security;
revoke all on kcue_private.promotion_runs from public, anon, authenticated;

-- public 스키마에서 student_code 글자 열이 있는 표 (enrolled_students 제외)
create or replace function kcue_private.student_code_tables()
returns setof text language sql stable security definer set search_path = '' as $$
  select c.table_name::text
  from information_schema.columns c
  join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
  where c.table_schema = 'public' and c.column_name = 'student_code'
    and c.data_type in ('text', 'character varying')
    and t.table_type = 'BASE TABLE'
    and c.table_name <> 'enrolled_students';
$$;

-- 학번 바꾸기 (다른 표들): p_map = [{old, new}] — '~' 임시값을 거쳐 두 번에
create or replace function kcue_private.rename_student_codes(p_map jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tbl  text;
  n    integer;
  v_out jsonb := '{}'::jsonb;
begin
  drop table if exists pg_temp._promo_map;
  create temp table _promo_map on commit drop as
  select e ->> 'old' as old_code, e ->> 'new' as new_code
  from jsonb_array_elements(p_map) e
  where coalesce(e ->> 'old', '') <> '' and coalesce(e ->> 'new', '') <> '' and (e ->> 'old') <> (e ->> 'new');

  for tbl in select * from kcue_private.student_code_tables() loop
    execute format('update public.%I set student_code = ''~'' || student_code where student_code in (select old_code from pg_temp._promo_map)', tbl);
    execute format('update public.%I t set student_code = m.new_code from pg_temp._promo_map m where t.student_code = ''~'' || m.old_code', tbl);
    get diagnostics n = row_count;
    if n > 0 then v_out := v_out || jsonb_build_object(tbl, n); end if;
  end loop;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------
-- 진급 실행
-- p_plan = {
--   graduates: [{id, new_code}],
--   moves:     [{id, new_code, grade, class_no, student_no, name?, name_hash?, student_phone_hash?, parent_phone_hash?}],
--   inserts:   [{new_code, grade, class_no, student_no, name, name_hash, student_phone_hash?, parent_phone_hash?}]
-- }
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_promotion_apply(p_new_year integer, p_grad_year integer, p_plan jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := kcue_private.require_staff();
  v_ids     uuid[];
  v_map     jsonb;
  v_before  jsonb;
  v_ins     uuid[] := '{}';
  v_new_id  uuid;
  v_renamed jsonb;
  e         jsonb;
  v_run     bigint;
  n_grad    integer := 0;
  n_move    integer := 0;
begin
  if p_new_year is null or p_new_year not between 2000 and 2100 then raise exception '신 학사학년도가 올바르지 않습니다'; end if;
  if p_grad_year is null or p_grad_year not between 2000 and 2100 then raise exception '졸업 대입학년도가 올바르지 않습니다'; end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' then raise exception '진급 계획이 올바르지 않습니다'; end if;
  perform pg_advisory_xact_lock(hashtext('kcue_promotion'));

  -- 대상 행 (졸업 + 진급)
  select coalesce(array_agg((x ->> 'id')::uuid), '{}') into v_ids
  from (select jsonb_array_elements(coalesce(p_plan -> 'graduates', '[]'::jsonb)) x
        union all
        select jsonb_array_elements(coalesce(p_plan -> 'moves', '[]'::jsonb))) q;

  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.enrolled_students s where s.id = i)) then
    raise exception '학생 명단이 그사이 바뀌었습니다. 미리보기를 다시 하세요.';
  end if;

  -- 실행 전 상태 저장 (되돌리기용)
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_before
  from public.enrolled_students s where s.id = any (v_ids);

  -- 학번 바뀜 목록
  select coalesce(jsonb_agg(jsonb_build_object('old', s.student_code, 'new', x ->> 'new_code')), '[]'::jsonb) into v_map
  from (select jsonb_array_elements(coalesce(p_plan -> 'graduates', '[]'::jsonb)) x
        union all
        select jsonb_array_elements(coalesce(p_plan -> 'moves', '[]'::jsonb))) q
  join public.enrolled_students s on s.id = (q.x ->> 'id')::uuid
  where s.student_code is distinct from (q.x ->> 'new_code');

  -- 1) 대상 행을 비워 둠 (학번 '~', 학년·반·번호 비움 → 서로 자리 겹침 방지)
  update public.enrolled_students
     set student_code = '~' || coalesce(student_code, id::text), grade = null, class_no = null, student_no = null
   where id = any (v_ids);

  -- 2) 졸업
  for e in select * from jsonb_array_elements(coalesce(p_plan -> 'graduates', '[]'::jsonb)) loop
    update public.enrolled_students
       set student_code = e ->> 'new_code', is_enrolled = false, grad_year = p_grad_year,
           grade = null, class_no = null, student_no = null, seq_no = null, updated_at = now()
     where id = (e ->> 'id')::uuid;
    n_grad := n_grad + 1;
  end loop;

  -- 3) 진급 (이름·연락처는 값이 왔을 때만 바꿈)
  for e in select * from jsonb_array_elements(coalesce(p_plan -> 'moves', '[]'::jsonb)) loop
    update public.enrolled_students
       set student_code = e ->> 'new_code', is_enrolled = true, grad_year = null,
           grade = (e ->> 'grade')::int, class_no = (e ->> 'class_no')::int,
           student_no = (e ->> 'student_no')::int, seq_no = (e ->> 'student_no')::int,
           name = coalesce(nullif(e ->> 'name', ''), name),
           name_hash = coalesce(nullif(e ->> 'name_hash', ''), name_hash),
           student_phone_hash = coalesce(nullif(e ->> 'student_phone_hash', ''), student_phone_hash),
           parent_phone_hash = coalesce(nullif(e ->> 'parent_phone_hash', ''), parent_phone_hash),
           updated_at = now()
     where id = (e ->> 'id')::uuid;
    n_move := n_move + 1;
  end loop;

  -- 4) 다른 표들의 학번
  v_renamed := kcue_private.rename_student_codes(v_map);

  -- 5) 새 학생 (같은 학번이 이미 있으면 막음)
  for e in select * from jsonb_array_elements(coalesce(p_plan -> 'inserts', '[]'::jsonb)) loop
    if exists (select 1 from public.enrolled_students s where s.student_code = e ->> 'new_code') then
      raise exception '새 학생 학번 %이(가) 이미 명단에 있습니다', e ->> 'new_code';
    end if;
    insert into public.enrolled_students (student_code, name, name_hash, student_phone_hash, parent_phone_hash,
                                          is_enrolled, grade, class_no, student_no, seq_no, status)
    values (e ->> 'new_code', e ->> 'name', e ->> 'name_hash',
            nullif(e ->> 'student_phone_hash', ''), nullif(e ->> 'parent_phone_hash', ''),
            true, (e ->> 'grade')::int, (e ->> 'class_no')::int, (e ->> 'student_no')::int, (e ->> 'student_no')::int, 'approved')
    returning id into v_new_id;
    v_ins := v_ins || v_new_id;
  end loop;

  insert into kcue_private.promotion_runs (new_year, grad_year, actor, code_map, before_rows, inserted_ids, summary)
  values (p_new_year, p_grad_year, v_uid, v_map, v_before, to_jsonb(v_ins),
          jsonb_build_object('graduates', n_grad, 'moves', n_move, 'inserts', coalesce(array_length(v_ins, 1), 0), 'renamed', v_renamed))
  returning id into v_run;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'promotion_apply', jsonb_build_object('run', v_run, 'new_year', p_new_year, 'graduates', n_grad, 'moves', n_move,
                                                       'inserts', coalesce(array_length(v_ins, 1), 0), 'renamed', v_renamed));

  return jsonb_build_object('run', v_run, 'graduates', n_grad, 'moves', n_move,
                            'inserts', coalesce(array_length(v_ins, 1), 0), 'renamed', v_renamed);
end;
$$;

-- 마지막 진급 실행 정보
create or replace function public.kcue_staff_promotion_last_run()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return (select jsonb_build_object('run', r.id, 'new_year', r.new_year, 'grad_year', r.grad_year, 'created_at', r.created_at,
                                    'summary', r.summary, 'undone_at', r.undone_at)
          from kcue_private.promotion_runs r order by r.id desc limit 1);
end;
$$;

-- 되돌리기 (가장 최근 실행만)
create or replace function public.kcue_staff_promotion_undo(p_run bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  r     record;
  v_rev jsonb;
  b     jsonb;
  v_renamed jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('kcue_promotion'));
  select * into r from kcue_private.promotion_runs x where x.id = p_run;
  if r.id is null then raise exception '진급 실행 기록이 없습니다'; end if;
  if r.undone_at is not null then raise exception '이미 되돌린 실행입니다'; end if;
  if exists (select 1 from kcue_private.promotion_runs x where x.id > r.id and x.undone_at is null) then
    raise exception '더 나중에 실행한 진급이 있어 되돌릴 수 없습니다';
  end if;

  -- 새로 넣은 학생 지우기
  delete from public.enrolled_students s
   where s.id in (select (v #>> '{}')::uuid from jsonb_array_elements(r.inserted_ids) v);

  -- 대상 행을 비운 뒤 원래 값으로
  update public.enrolled_students s
     set student_code = '~' || coalesce(s.student_code, s.id::text), grade = null, class_no = null, student_no = null
   where s.id in (select (x ->> 'id')::uuid from jsonb_array_elements(r.before_rows) x);
  for b in select * from jsonb_array_elements(r.before_rows) loop
    update public.enrolled_students s
       set student_code = b ->> 'student_code', is_enrolled = (b ->> 'is_enrolled')::boolean,
           grad_year = (b ->> 'grad_year')::int, grade = (b ->> 'grade')::int, class_no = (b ->> 'class_no')::int,
           student_no = (b ->> 'student_no')::int, seq_no = (b ->> 'seq_no')::int,
           name = b ->> 'name', name_hash = b ->> 'name_hash',
           student_phone_hash = b ->> 'student_phone_hash', parent_phone_hash = b ->> 'parent_phone_hash',
           updated_at = now()
     where s.id = (b ->> 'id')::uuid;
  end loop;

  -- 다른 표들의 학번도 반대로
  select coalesce(jsonb_agg(jsonb_build_object('old', m ->> 'new', 'new', m ->> 'old')), '[]'::jsonb) into v_rev
  from jsonb_array_elements(r.code_map) m;
  v_renamed := kcue_private.rename_student_codes(v_rev);

  update kcue_private.promotion_runs set undone_at = now() where id = r.id;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'promotion_undo', jsonb_build_object('run', r.id, 'renamed', v_renamed));
  return jsonb_build_object('status', 'undone', 'run', r.id, 'renamed', v_renamed);
end;
$$;

revoke execute on function kcue_private.student_code_tables()                     from public, anon, authenticated;
revoke execute on function kcue_private.rename_student_codes(jsonb)               from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_apply(integer, integer, jsonb) from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_last_run()                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_undo(bigint)               from public, anon, authenticated;
grant  execute on function public.kcue_staff_promotion_apply(integer, integer, jsonb) to authenticated;
grant  execute on function public.kcue_staff_promotion_last_run()                 to authenticated;
grant  execute on function public.kcue_staff_promotion_undo(bigint)               to authenticated;

commit;

-- [실행 전 확인용] 학번이 함께 바뀌는 표 목록
-- select * from kcue_private.student_code_tables();
