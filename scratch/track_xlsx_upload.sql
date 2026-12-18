-- =====================================================================
-- 학교장추천(학추)·농어촌 전형 모집요강 xlsx 업로드 + 대입학년도 구분 (구글시트 동기화 대체)
-- ---------------------------------------------------------------------
-- [하는 일]
--  · 두 표에 admission_year(대입학년도) 열 추가. 지금 들어 있는 자료는 모두 2027 대입으로 채움
--  · 학추 표에 track_category(전형유형: 교과/종합) 열 추가. recruitment_quota 는 모집정원(숫자)으로 되돌림
--  · public.track_upload_replace(kind, year, rows, file) : 그 학년도 자료만 파일 내용으로 '한 번에' 교체
--      - 같은 전형(키)은 기존 행을 수정(id 유지 → 농어촌 학생 신청의 track_id 연결 유지)
--      - 새 전형은 추가, 그 학년도에서 파일에 없는 전형은 삭제. 다른 학년도는 건드리지 않음
--      - 바꾸기 직전(그 학년도) 표를 보관 → 되돌리기 가능 (종류별 최근 30회)
--      - 하나라도 실패하면 전체 취소(트랜잭션)
--  · public.track_upload_rollback(kind, year) : 그 학년도의 마지막 업로드 직전 상태로 (반복하면 그 이전으로)
--  · public.track_upload_history(kind)        : 최근 업로드 기록
-- [권한] 로그인한 사용자만 실행 (기존 표의 접근 권한은 바꾸지 않음)
-- [실행] ggom, pogok 각 Supabase SQL Editor 에서 한 번씩. 다시 실행해도 안전(앞선 버전을 실행했어도 됨)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 대입학년도 열 (기본값: 한국시간 3월 1일 기준 지금 대입학년도 — 앱 academicYear.js 와 같은 규칙)
-- ---------------------------------------------------------------------
create or replace function public.current_admission_year()
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(2027,
    case when extract(month from (now() at time zone 'Asia/Seoul')) >= 3
         then extract(year from (now() at time zone 'Asia/Seoul'))::int + 1
         else extract(year from (now() at time zone 'Asia/Seoul'))::int end);
$$;
grant execute on function public.current_admission_year() to anon, authenticated;

alter table public.rural_tracks             add column if not exists admission_year integer;
alter table public.regional_recommendations add column if not exists admission_year integer;

-- 지금 들어 있는 자료 = 2027 대입
update public.rural_tracks             set admission_year = 2027 where admission_year is null;
update public.regional_recommendations set admission_year = 2027 where admission_year is null;

alter table public.rural_tracks             alter column admission_year set default public.current_admission_year();
alter table public.regional_recommendations alter column admission_year set default public.current_admission_year();
alter table public.rural_tracks             alter column admission_year set not null;
alter table public.regional_recommendations alter column admission_year set not null;

do $$ begin
  alter table public.rural_tracks add constraint rural_tracks_admission_year_chk check (admission_year between 2020 and 2100);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.regional_recommendations add constraint regional_recommendations_admission_year_chk check (admission_year between 2020 and 2100);
exception when duplicate_object then null; end $$;

create index if not exists idx_rural_tracks_year             on public.rural_tracks (admission_year);
create index if not exists idx_regional_recommendations_year on public.regional_recommendations (admission_year);

-- 학추: 전형유형(교과/종합) 열 분리. recruitment_quota 는 원래 뜻(모집정원)으로
--   2026-08-12 이후 구글시트 동기화가 recruitment_quota 칸에 '교과/종합'을 넣어 왔음 → 새 열로 옮기고 그 칸은 비움
--   숫자(모집정원)가 들어 있는 행은 그대로 둠
alter table public.regional_recommendations add column if not exists track_category text;
update public.regional_recommendations
   set track_category = btrim(recruitment_quota::text), recruitment_quota = null
 where coalesce(btrim(track_category), '') = ''
   and btrim(coalesce(recruitment_quota::text, '')) ~ '^(교과|종합|실기|논술|특기|기타|학생부)';

-- ---------------------------------------------------------------------
-- 2. 업로드 기록
-- ---------------------------------------------------------------------
create schema if not exists app_private;

create table if not exists app_private.track_uploads (
  id             bigserial primary key,
  kind           text        not null check (kind in ('rural', 'principal')),
  file_name      text,
  uploaded_by    uuid,
  uploaded_at    timestamptz not null default now(),
  row_count      integer     not null,
  stats          jsonb       not null default '{}'::jsonb,
  prev_rows      jsonb       not null,           -- 바꾸기 직전 그 학년도 표
  rolled_back_at timestamptz
);
alter table app_private.track_uploads add column if not exists admission_year integer;
update app_private.track_uploads set admission_year = 2027 where admission_year is null;
create index if not exists idx_track_uploads_kind on app_private.track_uploads (kind, id desc);
revoke all on table app_private.track_uploads from public, anon, authenticated;
revoke all on sequence app_private.track_uploads_id_seq from public, anon, authenticated;

-- 학추 행 정리: 예전 형식(recruitment_quota 칸에 교과/종합, track_category 없음)이면 전형유형 열로 옮김
--   예전 보관본(prev_rows)으로 되돌릴 때도 새 형식으로 들어가게 함
create or replace function app_private.track_norm_principal(p_rows jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
           case when coalesce(btrim(e ->> 'track_category'), '') = ''
                 and btrim(coalesce(e ->> 'recruitment_quota', '')) ~ '^(교과|종합|실기|논술|특기|기타|학생부)'
                then e || jsonb_build_object('track_category', btrim(e ->> 'recruitment_quota'), 'recruitment_quota', null)
                when btrim(coalesce(e ->> 'recruitment_quota', '')) = ''
                then e || jsonb_build_object('recruitment_quota', null)   -- 모집정원 빈칸 = null (SQL 이전 후 값과 같게)
                else e end
           order by o), '[]'::jsonb)
    from jsonb_array_elements(p_rows) with ordinality as x(e, o);
$$;
revoke execute on function app_private.track_norm_principal(jsonb) from public, anon, authenticated;

-- 앞선 버전(학년도 없는) 함수 제거
drop function if exists app_private.track_apply(text, jsonb, boolean);
drop function if exists app_private.track_snapshot(text);
drop function if exists public.track_upload_replace(text, jsonb, text);
drop function if exists public.track_upload_rollback(text);


-- ---------------------------------------------------------------------
-- 3. 그 학년도 표를 p_rows 로 맞춤 (내부용, id 기준)
--   p_rows 의 id 가 그 학년도 행이면 수정, 없거나 다른 id 면 추가, p_rows 에 없는 그 학년도 행은 삭제
--   p_keep_ids = true 이면 추가할 때도 p_rows 의 id 를 그대로 씀(되돌리기용)
-- ---------------------------------------------------------------------
create or replace function app_private.track_apply(p_kind text, p_year integer, p_rows jsonb, p_keep_ids boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_del integer := 0;
  v_upd integer := 0;
  v_ins integer := 0;
begin
  if p_kind = 'rural' then
    delete from public.rural_tracks t
     where t.admission_year = p_year
       and not exists (select 1 from jsonb_array_elements(p_rows) e
                        where nullif(e ->> 'id', '') is not null and (e ->> 'id')::uuid = t.id);
    get diagnostics v_del = row_count;

    update public.rural_tracks t
       set term_type = r.term_type, medical_type = coalesce(r.medical_type, '없음'), region = r.region,
           univ_name = r.univ_name, track_type = coalesce(r.track_type, ''), track_name = r.track_name,
           recruitment_quota = r.recruitment_quota, eval_method = r.eval_method,
           suneung_minimum = r.suneung_minimum, remarks = r.remarks,
           updated_at = now()
      from jsonb_populate_recordset(null::public.rural_tracks, p_rows) r
     where r.id is not null and t.id = r.id and t.admission_year = p_year
       and (t.term_type, t.medical_type, t.region, t.univ_name, t.track_type, t.track_name,
            t.recruitment_quota, t.eval_method, t.suneung_minimum, t.remarks)
           is distinct from
           (r.term_type, coalesce(r.medical_type, '없음'), r.region, r.univ_name, coalesce(r.track_type, ''), r.track_name,
            r.recruitment_quota, r.eval_method, r.suneung_minimum, r.remarks);
    get diagnostics v_upd = row_count;

    insert into public.rural_tracks (id, admission_year, term_type, medical_type, region, univ_name, track_type, track_name,
                                     recruitment_quota, eval_method, suneung_minimum, remarks)
    select case when p_keep_ids and r.id is not null
                     and not exists (select 1 from public.rural_tracks x where x.id = r.id) then r.id
                else gen_random_uuid() end,
           p_year, r.term_type, coalesce(r.medical_type, '없음'), r.region, r.univ_name, coalesce(r.track_type, ''), r.track_name,
           r.recruitment_quota, r.eval_method, r.suneung_minimum, r.remarks
      from jsonb_populate_recordset(null::public.rural_tracks, p_rows) r
     where r.id is null
        or not exists (select 1 from public.rural_tracks t where t.id = r.id and t.admission_year = p_year);
    get diagnostics v_ins = row_count;

  elsif p_kind = 'principal' then
    p_rows := app_private.track_norm_principal(p_rows);

    delete from public.regional_recommendations t
     where t.admission_year = p_year
       and not exists (select 1 from jsonb_array_elements(p_rows) e
                        where nullif(e ->> 'id', '') is not null and (e ->> 'id')::uuid = t.id);
    get diagnostics v_del = row_count;

    update public.regional_recommendations t
       set seq_no = r.seq_no, region = r.region, univ_name = r.univ_name, track_category = r.track_category,
           recruitment_quota = r.recruitment_quota,
           track_name = r.track_name, quota_limit = r.quota_limit, target_students = r.target_students,
           grad_condition = r.grad_condition, csat_min = r.csat_min, evaluation_method = r.evaluation_method,
           reflected_subjects = r.reflected_subjects, reflected_indicators = r.reflected_indicators,
           course_unit_reflection = r.course_unit_reflection, grade_ratio = r.grade_ratio,
           grad_semesters = r.grad_semesters, career_elective_method = r.career_elective_method, remarks = r.remarks
      from jsonb_populate_recordset(null::public.regional_recommendations, p_rows) r
     where r.id is not null and t.id = r.id and t.admission_year = p_year
       and (t.seq_no, t.region, t.univ_name, t.track_category, t.recruitment_quota, t.track_name, t.quota_limit, t.target_students,
            t.grad_condition, t.csat_min, t.evaluation_method, t.reflected_subjects, t.reflected_indicators,
            t.course_unit_reflection, t.grade_ratio, t.grad_semesters, t.career_elective_method, t.remarks)
           is distinct from
           (r.seq_no, r.region, r.univ_name, r.track_category, r.recruitment_quota, r.track_name, r.quota_limit, r.target_students,
            r.grad_condition, r.csat_min, r.evaluation_method, r.reflected_subjects, r.reflected_indicators,
            r.course_unit_reflection, r.grade_ratio, r.grad_semesters, r.career_elective_method, r.remarks);
    get diagnostics v_upd = row_count;

    insert into public.regional_recommendations (id, admission_year, seq_no, region, univ_name, track_category, recruitment_quota, track_name,
                                                 quota_limit, target_students, grad_condition, csat_min,
                                                 evaluation_method, reflected_subjects, reflected_indicators,
                                                 course_unit_reflection, grade_ratio, grad_semesters,
                                                 career_elective_method, remarks)
    select case when p_keep_ids and r.id is not null
                     and not exists (select 1 from public.regional_recommendations x where x.id = r.id) then r.id
                else gen_random_uuid() end,
           p_year, r.seq_no, r.region, r.univ_name, r.track_category, r.recruitment_quota, r.track_name,
           r.quota_limit, r.target_students, r.grad_condition, r.csat_min,
           r.evaluation_method, r.reflected_subjects, r.reflected_indicators,
           r.course_unit_reflection, r.grade_ratio, r.grad_semesters,
           r.career_elective_method, r.remarks
      from jsonb_populate_recordset(null::public.regional_recommendations, p_rows) r
     where r.id is null
        or not exists (select 1 from public.regional_recommendations t where t.id = r.id and t.admission_year = p_year);
    get diagnostics v_ins = row_count;
  else
    raise exception 'invalid kind';
  end if;

  return jsonb_build_object('deleted', v_del, 'updated', v_upd, 'inserted', v_ins);
end;
$$;
revoke execute on function app_private.track_apply(text, integer, jsonb, boolean) from public, anon, authenticated;


-- 그 학년도 표 전체 (보관용)
create or replace function app_private.track_snapshot(p_kind text, p_year integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'rural'     then (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]'::jsonb)
                             from public.rural_tracks t where t.admission_year = p_year)
    when 'principal' then (select coalesce(jsonb_agg(to_jsonb(t) order by t.seq_no, t.id), '[]'::jsonb)
                             from public.regional_recommendations t where t.admission_year = p_year)
  end;
$$;
revoke execute on function app_private.track_snapshot(text, integer) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. 업로드 반영
-- ---------------------------------------------------------------------
create or replace function public.track_upload_replace(p_kind text, p_year integer, p_rows jsonb, p_file_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_prev jsonb;
  v_res  jsonb;
  v_n    integer;
begin
  if v_uid is null then raise exception '로그인이 필요합니다'; end if;
  if p_kind not in ('rural', 'principal') then raise exception 'invalid kind'; end if;
  if p_year is null or p_year not between 2020 and 2100 then raise exception '대입학년도가 올바르지 않습니다'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception '올릴 전형이 없습니다';
  end if;
  v_n := jsonb_array_length(p_rows);
  if v_n > 5000 then raise exception '행이 너무 많습니다 (%)', v_n; end if;

  -- 서버에서도 필수값 검사
  if p_kind = 'rural' and exists (
       select 1 from jsonb_array_elements(p_rows) e
        where coalesce(e ->> 'term_type', '') not in ('수시', '정시')
           or btrim(coalesce(e ->> 'univ_name', '')) = '' or btrim(coalesce(e ->> 'track_name', '')) = '') then
    raise exception '구분(수시/정시)·대학·전형명이 빠진 행이 있습니다';
  end if;
  if p_kind = 'principal' and exists (
       select 1 from jsonb_array_elements(p_rows) e
        where btrim(coalesce(e ->> 'univ_name', '')) = '' or btrim(coalesce(e ->> 'track_name', '')) = ''
           or coalesce(e ->> 'seq_no', '') !~ '^[0-9]+$') then
    raise exception '대학명·전형명·순번이 빠진 행이 있습니다';
  end if;

  perform pg_advisory_xact_lock(hashtext('track_upload:' || p_kind || ':' || p_year));

  v_prev := app_private.track_snapshot(p_kind, p_year);
  v_res  := app_private.track_apply(p_kind, p_year, p_rows, false);

  insert into app_private.track_uploads (kind, admission_year, file_name, uploaded_by, row_count, stats, prev_rows)
  values (p_kind, p_year, left(p_file_name, 200), v_uid, v_n, v_res, v_prev);

  -- 종류별 최근 30회만 보관
  delete from app_private.track_uploads u
   where u.kind = p_kind
     and u.id not in (select x.id from app_private.track_uploads x where x.kind = p_kind order by x.id desc limit 30);

  return v_res || jsonb_build_object('rows', v_n, 'year', p_year, 'previous_rows', jsonb_array_length(v_prev));
end;
$$;


-- ---------------------------------------------------------------------
-- 5. 되돌리기: 그 학년도에서 아직 되돌리지 않은 가장 최근 업로드의 '직전 표'로 (id 그대로)
--    직전이 빈 표(그 학년도 첫 업로드)였다면 그 학년도 자료를 모두 지움
-- ---------------------------------------------------------------------
create or replace function public.track_upload_rollback(p_kind text, p_year integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  u     record;
  v_res jsonb;
  v_del integer := 0;
begin
  if v_uid is null then raise exception '로그인이 필요합니다'; end if;
  if p_kind not in ('rural', 'principal') then raise exception 'invalid kind'; end if;
  perform pg_advisory_xact_lock(hashtext('track_upload:' || p_kind || ':' || p_year));

  select * into u from app_private.track_uploads x
   where x.kind = p_kind and x.admission_year = p_year and x.rolled_back_at is null
   order by x.id desc limit 1;
  if u.id is null then raise exception '%학년도에 되돌릴 업로드가 없습니다', p_year; end if;

  if jsonb_array_length(u.prev_rows) = 0 then
    if p_kind = 'rural' then
      delete from public.rural_tracks where admission_year = p_year;
    else
      delete from public.regional_recommendations where admission_year = p_year;
    end if;
    get diagnostics v_del = row_count;
    v_res := jsonb_build_object('deleted', v_del, 'updated', 0, 'inserted', 0);
  else
    v_res := app_private.track_apply(p_kind, p_year, u.prev_rows, true);
  end if;
  update app_private.track_uploads set rolled_back_at = now() where id = u.id;

  return v_res || jsonb_build_object('restored_rows', jsonb_array_length(u.prev_rows), 'year', p_year,
                                     'file_name', u.file_name, 'uploaded_at', u.uploaded_at);
end;
$$;


-- 최근 업로드 기록 (보관 내용 없이)
create or replace function public.track_upload_history(p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', x.id, 'year', x.admission_year, 'file_name', x.file_name, 'uploaded_at', x.uploaded_at,
             'row_count', x.row_count, 'stats', x.stats, 'previous_rows', jsonb_array_length(x.prev_rows),
             'rolled_back_at', x.rolled_back_at)
           order by x.id desc)
      from (select * from app_private.track_uploads where kind = p_kind order by id desc limit 30) x
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.track_upload_replace(text, integer, jsonb, text) from public, anon, authenticated;
revoke execute on function public.track_upload_rollback(text, integer)             from public, anon, authenticated;
revoke execute on function public.track_upload_history(text)                       from public, anon, authenticated;
grant  execute on function public.track_upload_replace(text, integer, jsonb, text) to authenticated;
grant  execute on function public.track_upload_rollback(text, integer)             to authenticated;
grant  execute on function public.track_upload_history(text)                       to authenticated;

commit;
