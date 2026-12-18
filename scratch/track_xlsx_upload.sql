-- =====================================================================
-- 학교장추천(학추)·농어촌 전형 모집요강 xlsx 업로드 (구글시트 동기화 대체)
-- ---------------------------------------------------------------------
-- [하는 일]
--  · public.track_upload_replace(kind, rows, file)  : 파일 내용으로 표 전체를 '한 번에' 교체
--      - 같은 전형(키)은 기존 행을 수정(id 유지 → 농어촌 학생 신청의 track_id 연결 유지)
--      - 새 전형은 추가, 파일에 없는 전형은 삭제
--      - 바꾸기 직전 표 전체를 보관 → 되돌리기 가능 (종류별 최근 20회 보관)
--      - 도중에 하나라도 실패하면 전체 취소(트랜잭션) → 표가 반쯤 지워지는 일 없음
--  · public.track_upload_rollback(kind) : 마지막 업로드 직전 상태로 되돌림 (반복하면 그 이전으로)
--  · public.track_upload_history(kind)  : 최근 업로드 기록
-- [권한] 로그인한 사용자만 실행 (기존 표의 접근 권한은 바꾸지 않음)
-- [실행] ggom, pogok 각 Supabase SQL Editor 에서 한 번씩 실행. 다시 실행해도 안전.
-- =====================================================================

begin;

create schema if not exists app_private;

create table if not exists app_private.track_uploads (
  id             bigserial primary key,
  kind           text        not null check (kind in ('rural', 'principal')),
  file_name      text,
  uploaded_by    uuid,
  uploaded_at    timestamptz not null default now(),
  row_count      integer     not null,
  stats          jsonb       not null default '{}'::jsonb,
  prev_rows      jsonb       not null,           -- 바꾸기 직전 표 전체
  rolled_back_at timestamptz
);
create index if not exists idx_track_uploads_kind on app_private.track_uploads (kind, id desc);
revoke all on table app_private.track_uploads from public, anon, authenticated;
revoke all on sequence app_private.track_uploads_id_seq from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 표 내용 적용 (내부용): 키 기준이 아니라 id 기준으로 맞춤
--   p_rows 의 id 가 있으면 그 행을 수정, 없거나 표에 없는 id 면 추가, p_rows 에 없는 기존 행은 삭제
--   p_keep_ids = true 이면 추가할 때도 p_rows 의 id 를 그대로 씀(되돌리기용)
-- ---------------------------------------------------------------------
create or replace function app_private.track_apply(p_kind text, p_rows jsonb, p_keep_ids boolean)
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
     where not exists (select 1 from jsonb_array_elements(p_rows) e
                        where nullif(e ->> 'id', '') is not null and (e ->> 'id')::uuid = t.id);
    get diagnostics v_del = row_count;

    update public.rural_tracks t
       set term_type = r.term_type, medical_type = coalesce(r.medical_type, '없음'), region = r.region,
           univ_name = r.univ_name, track_type = coalesce(r.track_type, ''), track_name = r.track_name,
           recruitment_quota = r.recruitment_quota, eval_method = r.eval_method,
           suneung_minimum = r.suneung_minimum, remarks = r.remarks,
           updated_at = now()
      from jsonb_populate_recordset(null::public.rural_tracks, p_rows) r
     where r.id is not null and t.id = r.id
       and (t.term_type, t.medical_type, t.region, t.univ_name, t.track_type, t.track_name,
            t.recruitment_quota, t.eval_method, t.suneung_minimum, t.remarks)
           is distinct from
           (r.term_type, coalesce(r.medical_type, '없음'), r.region, r.univ_name, coalesce(r.track_type, ''), r.track_name,
            r.recruitment_quota, r.eval_method, r.suneung_minimum, r.remarks);
    get diagnostics v_upd = row_count;

    insert into public.rural_tracks (id, term_type, medical_type, region, univ_name, track_type, track_name,
                                     recruitment_quota, eval_method, suneung_minimum, remarks)
    select case when p_keep_ids and r.id is not null then r.id else gen_random_uuid() end,
           r.term_type, coalesce(r.medical_type, '없음'), r.region, r.univ_name, coalesce(r.track_type, ''), r.track_name,
           r.recruitment_quota, r.eval_method, r.suneung_minimum, r.remarks
      from jsonb_populate_recordset(null::public.rural_tracks, p_rows) r
     where r.id is null or not exists (select 1 from public.rural_tracks t where t.id = r.id);
    get diagnostics v_ins = row_count;

  elsif p_kind = 'principal' then
    delete from public.regional_recommendations t
     where not exists (select 1 from jsonb_array_elements(p_rows) e
                        where nullif(e ->> 'id', '') is not null and (e ->> 'id')::uuid = t.id);
    get diagnostics v_del = row_count;

    update public.regional_recommendations t
       set seq_no = r.seq_no, region = r.region, univ_name = r.univ_name, recruitment_quota = r.recruitment_quota,
           track_name = r.track_name, quota_limit = r.quota_limit, target_students = r.target_students,
           grad_condition = r.grad_condition, csat_min = r.csat_min, evaluation_method = r.evaluation_method,
           reflected_subjects = r.reflected_subjects, reflected_indicators = r.reflected_indicators,
           course_unit_reflection = r.course_unit_reflection, grade_ratio = r.grade_ratio,
           grad_semesters = r.grad_semesters, career_elective_method = r.career_elective_method, remarks = r.remarks
      from jsonb_populate_recordset(null::public.regional_recommendations, p_rows) r
     where r.id is not null and t.id = r.id
       and (t.seq_no, t.region, t.univ_name, t.recruitment_quota, t.track_name, t.quota_limit, t.target_students,
            t.grad_condition, t.csat_min, t.evaluation_method, t.reflected_subjects, t.reflected_indicators,
            t.course_unit_reflection, t.grade_ratio, t.grad_semesters, t.career_elective_method, t.remarks)
           is distinct from
           (r.seq_no, r.region, r.univ_name, r.recruitment_quota, r.track_name, r.quota_limit, r.target_students,
            r.grad_condition, r.csat_min, r.evaluation_method, r.reflected_subjects, r.reflected_indicators,
            r.course_unit_reflection, r.grade_ratio, r.grad_semesters, r.career_elective_method, r.remarks);
    get diagnostics v_upd = row_count;

    insert into public.regional_recommendations (id, seq_no, region, univ_name, recruitment_quota, track_name,
                                                 quota_limit, target_students, grad_condition, csat_min,
                                                 evaluation_method, reflected_subjects, reflected_indicators,
                                                 course_unit_reflection, grade_ratio, grad_semesters,
                                                 career_elective_method, remarks)
    select case when p_keep_ids and r.id is not null then r.id else gen_random_uuid() end,
           r.seq_no, r.region, r.univ_name, r.recruitment_quota, r.track_name,
           r.quota_limit, r.target_students, r.grad_condition, r.csat_min,
           r.evaluation_method, r.reflected_subjects, r.reflected_indicators,
           r.course_unit_reflection, r.grade_ratio, r.grad_semesters,
           r.career_elective_method, r.remarks
      from jsonb_populate_recordset(null::public.regional_recommendations, p_rows) r
     where r.id is null or not exists (select 1 from public.regional_recommendations t where t.id = r.id);
    get diagnostics v_ins = row_count;
  else
    raise exception 'invalid kind';
  end if;

  return jsonb_build_object('deleted', v_del, 'updated', v_upd, 'inserted', v_ins);
end;
$$;
revoke execute on function app_private.track_apply(text, jsonb, boolean) from public, anon, authenticated;


-- 현재 표 전체 (보관용)
create or replace function app_private.track_snapshot(p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'rural'     then (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]'::jsonb) from public.rural_tracks t)
    when 'principal' then (select coalesce(jsonb_agg(to_jsonb(t) order by t.seq_no, t.id), '[]'::jsonb) from public.regional_recommendations t)
  end;
$$;
revoke execute on function app_private.track_snapshot(text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 업로드 반영
-- ---------------------------------------------------------------------
create or replace function public.track_upload_replace(p_kind text, p_rows jsonb, p_file_name text default null)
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

  perform pg_advisory_xact_lock(hashtext('track_upload:' || p_kind));

  v_prev := app_private.track_snapshot(p_kind);
  v_res  := app_private.track_apply(p_kind, p_rows, false);

  insert into app_private.track_uploads (kind, file_name, uploaded_by, row_count, stats, prev_rows)
  values (p_kind, left(p_file_name, 200), v_uid, v_n, v_res, v_prev);

  -- 종류별 최근 20회만 보관
  delete from app_private.track_uploads u
   where u.kind = p_kind
     and u.id not in (select x.id from app_private.track_uploads x where x.kind = p_kind order by x.id desc limit 20);

  return v_res || jsonb_build_object('rows', v_n, 'previous_rows', jsonb_array_length(v_prev));
end;
$$;


-- ---------------------------------------------------------------------
-- 되돌리기: 아직 되돌리지 않은 가장 최근 업로드의 '직전 표'로 복원 (id 그대로)
-- ---------------------------------------------------------------------
create or replace function public.track_upload_rollback(p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  u     record;
  v_res jsonb;
begin
  if v_uid is null then raise exception '로그인이 필요합니다'; end if;
  if p_kind not in ('rural', 'principal') then raise exception 'invalid kind'; end if;
  perform pg_advisory_xact_lock(hashtext('track_upload:' || p_kind));

  select * into u from app_private.track_uploads x
   where x.kind = p_kind and x.rolled_back_at is null
   order by x.id desc limit 1;
  if u.id is null then raise exception '되돌릴 업로드가 없습니다'; end if;
  if jsonb_array_length(u.prev_rows) = 0 then
    raise exception '직전 상태가 빈 표라 되돌리지 않습니다 (빈 양식을 올리는 것과 같음)';
  end if;

  v_res := app_private.track_apply(p_kind, u.prev_rows, true);
  update app_private.track_uploads set rolled_back_at = now() where id = u.id;

  return v_res || jsonb_build_object('restored_rows', jsonb_array_length(u.prev_rows),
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
             'id', x.id, 'file_name', x.file_name, 'uploaded_at', x.uploaded_at, 'row_count', x.row_count,
             'stats', x.stats, 'previous_rows', jsonb_array_length(x.prev_rows), 'rolled_back_at', x.rolled_back_at)
           order by x.id desc)
      from (select * from app_private.track_uploads where kind = p_kind order by id desc limit 10) x
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.track_upload_replace(text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.track_upload_rollback(text)             from public, anon, authenticated;
revoke execute on function public.track_upload_history(text)              from public, anon, authenticated;
grant  execute on function public.track_upload_replace(text, jsonb, text) to authenticated;
grant  execute on function public.track_upload_rollback(text)             to authenticated;
grant  execute on function public.track_upload_history(text)              to authenticated;

commit;
