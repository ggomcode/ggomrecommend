-- =====================================================================
-- KCUE 대입통계 Supabase · 21단계: 구글 시트 '기본통계' · '진급명렬' 대체
-- ---------------------------------------------------------------------
-- [1] 학년도별 학급 수·학생 수 (기본통계 탭 대체)
--   · kcue_private.school_year_stats (대입 학년도 → 3학년 학급 수, 3학년 학생 수)
--   · 지금 Supabase 에 복사돼 있는 '기본통계' 탭 값으로 처음 한 번 채움 (이미 있으면 그대로)
--   · 읽기: kcue_school_year_stats()  — 누구나 (인원수뿐이라 개인정보 없음. 통계 게스트 화면도 씀)
--   · 쓰기: kcue_staff_school_year_stats_save(year, class_count, student_count) — 허용 목록 교사·관리자
-- [2] 진급명렬 (진급명렬 탭 대체)
--   · kcue_private.promotion_roster : 구 학사학년도·학년·반·번호·이름 → 신 학사학년도·학년·반·번호·이름 + 연락처·참고·비고
--   · 학생·학부모 연락처가 들어 있으므로 허용 목록 교사·관리자만 읽고 씀 (RPC 로만 접근)
--   · kcue_staff_promotion_list(new_year)          : 목록
--   · kcue_staff_promotion_save(new_year, rows, replace) : 여러 줄 저장 (replace=true 면 그 학년도 명렬을 통째로 바꿈)
--   · kcue_staff_promotion_delete(id)              : 한 줄 지우기
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 학년도별 학급 수·학생 수
-- ---------------------------------------------------------------------
create table if not exists kcue_private.school_year_stats (
  year          text primary key check (year ~ '^[0-9]{4}$'),
  class_count   integer check (class_count is null or class_count between 0 and 100),
  student_count integer check (student_count is null or student_count between 0 and 5000),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
alter table kcue_private.school_year_stats enable row level security;
revoke all on kcue_private.school_year_stats from public, anon, authenticated;

-- 처음 한 번: Supabase 에 복사된 '기본통계' 탭에서 채움 ('대입학년도' 줄의 열마다 '학생수'·'학급수' 줄 값)
do $$
declare
  v_batch uuid;
  r_year  jsonb;
  r_stu   jsonb;
  r_cls   jsonb;
  i       integer;
  y       text;
  v_stu   integer;
  v_cls   integer;
begin
  select sc.batch_id into v_batch from kcue_private.sheet_current sc where sc.sheet_name = '기본통계';
  if v_batch is null then return; end if;

  select r.c into r_year from kcue_private.sync_rows r
   where r.batch_id = v_batch and regexp_replace(coalesce(r.c ->> 0, ''), '\s+', '', 'g') like '%대입학년도%'
   order by r.row_no limit 1;
  select r.c into r_stu from kcue_private.sync_rows r
   where r.batch_id = v_batch and regexp_replace(coalesce(r.c ->> 0, ''), '\s+', '', 'g') like '%학생수%'
   order by r.row_no limit 1;
  select r.c into r_cls from kcue_private.sync_rows r
   where r.batch_id = v_batch and regexp_replace(coalesce(r.c ->> 0, ''), '\s+', '', 'g') like '%학급수%'
   order by r.row_no limit 1;
  if r_year is null then return; end if;

  for i in 1 .. jsonb_array_length(r_year) - 1 loop
    y := substring(btrim(coalesce(r_year ->> i, '')) from '^([0-9]{4})');
    continue when y is null;
    v_stu := case when coalesce(r_stu ->> i, '') ~ '^\s*[0-9]+(\.0+)?\s*$' then round((r_stu ->> i)::numeric)::int end;
    v_cls := case when coalesce(r_cls ->> i, '') ~ '^\s*[0-9]+(\.0+)?\s*$' then round((r_cls ->> i)::numeric)::int end;
    insert into kcue_private.school_year_stats (year, class_count, student_count)
    values (y, v_cls, v_stu)
    on conflict (year) do nothing;
  end loop;
end $$;

create or replace function public.kcue_school_year_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'year', s.year, 'class_count', s.class_count, 'student_count', s.student_count, 'updated_at', s.updated_at)
         order by s.year), '[]'::jsonb)
  from kcue_private.school_year_stats s;
$$;

create or replace function public.kcue_staff_school_year_stats_save(p_year text, p_class_count integer, p_student_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  if p_year is null or p_year !~ '^[0-9]{4}$' or p_year::int not between 2000 and 2100 then
    raise exception '학년도 형식이 올바르지 않습니다';
  end if;
  if p_class_count is not null and p_class_count not between 0 and 100 then raise exception '학급 수는 0~100 사이로 입력하세요'; end if;
  if p_student_count is not null and p_student_count not between 0 and 5000 then raise exception '학생 수는 0~5000 사이로 입력하세요'; end if;

  if p_class_count is null and p_student_count is null then
    delete from kcue_private.school_year_stats where year = p_year;
  else
    insert into kcue_private.school_year_stats (year, class_count, student_count, updated_at, updated_by)
    values (p_year, p_class_count, p_student_count, now(), v_uid)
    on conflict (year) do update set class_count = excluded.class_count, student_count = excluded.student_count,
                                     updated_at = now(), updated_by = v_uid;
  end if;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'school_year_stats_save', jsonb_build_object('year', p_year, 'class_count', p_class_count, 'student_count', p_student_count));
  return public.kcue_school_year_stats();
end;
$$;

-- ---------------------------------------------------------------------
-- 2. 진급명렬
-- ---------------------------------------------------------------------
create table if not exists kcue_private.promotion_roster (
  id             bigint generated always as identity primary key,
  old_year       integer,                 -- 구_학사학년도 (예: 2026)
  old_grade      integer check (old_grade is null or old_grade between 1 and 3),
  old_class      integer check (old_class is null or old_class between 0 and 99),
  old_no         integer check (old_no is null or old_no between 0 and 99),
  old_name       text,
  new_year       integer not null,        -- 신_학사학년도 (예: 2027)
  new_grade      integer check (new_grade is null or new_grade between 1 and 3),
  new_class      integer check (new_class is null or new_class between 0 and 99),
  new_no         integer check (new_no is null or new_no between 0 and 99),
  new_name       text,
  student_phone  text,
  parent_phone1  text,
  parent_phone2  text,
  note           text,                    -- 참고
  remark         text,                    -- 비고
  updated_at     timestamptz not null default now(),
  updated_by     uuid
);
create index if not exists idx_kcue_promotion_new on kcue_private.promotion_roster (new_year, new_grade, new_class, new_no);
create index if not exists idx_kcue_promotion_old on kcue_private.promotion_roster (old_year, old_grade, old_class, old_no);
alter table kcue_private.promotion_roster enable row level security;
revoke all on kcue_private.promotion_roster from public, anon, authenticated;

-- 글자 칸 정리: 앞뒤 공백 제거, 빈 글자는 null, 길이 제한
create or replace function kcue_private.clean_txt(p text, p_max integer)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', ' ', 'g')), p_max), '');
$$;
create or replace function kcue_private.clean_int(p text)
returns integer language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(p, '')) ~ '^[0-9]{1,4}(\.0+)?$' then round(btrim(p)::numeric)::int end;
$$;

create or replace function public.kcue_staff_promotion_list(p_new_year integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'old_year', p.old_year, 'old_grade', p.old_grade, 'old_class', p.old_class, 'old_no', p.old_no, 'old_name', p.old_name,
             'new_year', p.new_year, 'new_grade', p.new_grade, 'new_class', p.new_class, 'new_no', p.new_no, 'new_name', p.new_name,
             'student_phone', p.student_phone, 'parent_phone1', p.parent_phone1, 'parent_phone2', p.parent_phone2,
             'note', p.note, 'remark', p.remark, 'updated_at', p.updated_at)
           order by p.new_grade nulls last, p.new_class nulls last, p.new_no nulls last, p.id)
    from kcue_private.promotion_roster p
    where p.new_year = p_new_year
  ), '[]'::jsonb);
end;
$$;

-- p_rows: [{id?, old_year, old_grade, old_class, old_no, old_name, new_grade, new_class, new_no, new_name,
--           student_phone, parent_phone1, parent_phone2, note, remark}, ...]  (new_year 는 p_new_year 로 고정)
--   · id 가 있으면 그 줄을 고치고, 없으면 새 줄
--   · p_replace = true : 그 신 학년도 명렬을 지우고 p_rows 로 새로 채움 (엑셀 통째로 올리기)
create or replace function public.kcue_staff_promotion_save(p_new_year integer, p_rows jsonb, p_replace boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  e     jsonb;
  v_id  bigint;
  v_n   integer := 0;
begin
  if p_new_year is null or p_new_year not between 2000 and 2100 then raise exception '신 학사학년도가 올바르지 않습니다'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 3000 then raise exception '저장할 줄이 올바르지 않습니다'; end if;

  if coalesce(p_replace, false) then
    delete from kcue_private.promotion_roster where new_year = p_new_year;
  end if;

  for e in select * from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(e) <> 'object' then continue; end if;
    -- 이름이 하나도 없는 빈 줄은 건너뜀
    if kcue_private.clean_txt(e ->> 'old_name', 40) is null and kcue_private.clean_txt(e ->> 'new_name', 40) is null then continue; end if;
    v_id := case when coalesce(p_replace, false) then null else kcue_private.clean_int(e ->> 'id')::bigint end;

    if v_id is not null and exists (select 1 from kcue_private.promotion_roster x where x.id = v_id and x.new_year = p_new_year) then
      update kcue_private.promotion_roster set
        old_year = kcue_private.clean_int(e ->> 'old_year'), old_grade = kcue_private.clean_int(e ->> 'old_grade'),
        old_class = kcue_private.clean_int(e ->> 'old_class'), old_no = kcue_private.clean_int(e ->> 'old_no'),
        old_name = kcue_private.clean_txt(e ->> 'old_name', 40),
        new_grade = kcue_private.clean_int(e ->> 'new_grade'), new_class = kcue_private.clean_int(e ->> 'new_class'),
        new_no = kcue_private.clean_int(e ->> 'new_no'), new_name = kcue_private.clean_txt(e ->> 'new_name', 40),
        student_phone = kcue_private.clean_txt(e ->> 'student_phone', 30),
        parent_phone1 = kcue_private.clean_txt(e ->> 'parent_phone1', 30),
        parent_phone2 = kcue_private.clean_txt(e ->> 'parent_phone2', 30),
        note = kcue_private.clean_txt(e ->> 'note', 500), remark = kcue_private.clean_txt(e ->> 'remark', 500),
        updated_at = now(), updated_by = v_uid
      where id = v_id;
    else
      insert into kcue_private.promotion_roster (old_year, old_grade, old_class, old_no, old_name,
                                                 new_year, new_grade, new_class, new_no, new_name,
                                                 student_phone, parent_phone1, parent_phone2, note, remark, updated_by)
      values (kcue_private.clean_int(e ->> 'old_year'), kcue_private.clean_int(e ->> 'old_grade'),
              kcue_private.clean_int(e ->> 'old_class'), kcue_private.clean_int(e ->> 'old_no'),
              kcue_private.clean_txt(e ->> 'old_name', 40),
              p_new_year, kcue_private.clean_int(e ->> 'new_grade'), kcue_private.clean_int(e ->> 'new_class'),
              kcue_private.clean_int(e ->> 'new_no'), kcue_private.clean_txt(e ->> 'new_name', 40),
              kcue_private.clean_txt(e ->> 'student_phone', 30), kcue_private.clean_txt(e ->> 'parent_phone1', 30),
              kcue_private.clean_txt(e ->> 'parent_phone2', 30),
              kcue_private.clean_txt(e ->> 'note', 500), kcue_private.clean_txt(e ->> 'remark', 500), v_uid);
    end if;
    v_n := v_n + 1;
  end loop;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'promotion_save', jsonb_build_object('new_year', p_new_year, 'rows', v_n, 'replace', coalesce(p_replace, false)));
  return jsonb_build_object('status', 'saved', 'rows', v_n);
end;
$$;

create or replace function public.kcue_staff_promotion_delete(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  delete from kcue_private.promotion_roster where id = p_id;
  if not found then raise exception '지울 줄을 찾지 못했습니다'; end if;
  insert into kcue_private.audit_log (actor, action, detail) values (v_uid, 'promotion_delete', jsonb_build_object('id', p_id));
  return jsonb_build_object('status', 'deleted');
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.clean_txt(text, integer)                         from public, anon, authenticated;
revoke execute on function kcue_private.clean_int(text)                                  from public, anon, authenticated;
revoke execute on function public.kcue_school_year_stats()                               from public, anon, authenticated;
revoke execute on function public.kcue_staff_school_year_stats_save(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_list(integer)                     from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_save(integer, jsonb, boolean)     from public, anon, authenticated;
revoke execute on function public.kcue_staff_promotion_delete(bigint)                    from public, anon, authenticated;
grant  execute on function public.kcue_school_year_stats()                               to anon, authenticated;
grant  execute on function public.kcue_staff_school_year_stats_save(text, integer, integer) to authenticated;
grant  execute on function public.kcue_staff_promotion_list(integer)                     to authenticated;
grant  execute on function public.kcue_staff_promotion_save(integer, jsonb, boolean)     to authenticated;
grant  execute on function public.kcue_staff_promotion_delete(bigint)                    to authenticated;

commit;
