-- =====================================================================
-- KCUE 대입통계 Supabase · 경쟁률 자료를 xlsx 로 관리 (구글 스프레드시트 동기화 대신)
-- ---------------------------------------------------------------------
-- 지금까지: 원본 시트 Apps Script '⑤ 경쟁률 자료 동기화'가 학년도별 경쟁률 스프레드시트를 comp_rows 로 복사
-- 앞으로  : 관리자 환경설정에서 학년도별 경쟁률 xlsx 를 올림 (빈 양식 / 지금 내용 받기 / 올리기 / 되돌리기)
--
--  · 자료 자리는 그대로 (comp_batches / comp_rows / comp_current) → 통계 자동 매칭·보충 자료(comp_supplement)·
--    잘못된 대학 빼기(comp_exclude)가 예전과 똑같이 동작
--  · 보충 자료 행(row_no 1,000,000 이상)은 [지금 내용 받기]에 나오지 않고, 올릴 때마다 서버가 다시 붙임
--  · 올린 직전 본 하나를 남겨 [되돌리기] 가능
--  · 권한: 대입통계 허용 목록(kcue_private.staff)
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 [1]·[2] 전체 실행 (재실행 안전)
-- 선행: phase3b_region (comp 표), comp_supplement
-- [3] 은 앱에서 경쟁률 올리기를 한 번 해 본 뒤 실행 (Apps Script 경쟁률 동기화 폐지)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- [1] 누가 어떤 파일로 올렸는지
-- ---------------------------------------------------------------------
alter table kcue_private.comp_batches add column if not exists file_name   text;
alter table kcue_private.comp_batches add column if not exists uploaded_by uuid;

-- 경쟁률 자료가 바뀔 때 매칭 결과를 지우는 트리거: 앱(로그인 사용자)에서 부르면 Supabase 가
-- 'DELETE requires a WHERE clause' 로 막으므로 WHERE 를 붙임 (하는 일은 같음)
create or replace function kcue_private.clear_comp_match()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from kcue_private.comp_match_cache where true;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- [2] 관리 화면용 함수
-- ---------------------------------------------------------------------

-- 행 넣기 공통 (머리글 이름으로 열을 찾음 — 예전 동기화와 같은 규칙)
create or replace function kcue_private.comp_insert_rows(p_batch_id uuid, p_year integer, h jsonb, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  i_year int; i_univ int; i_reg int; i_track int; i_sel int; i_grp int; i_field int; i_dept int;
  i_qt int; i_q int; i_app int; i_rt int; i_r int; i_dg int;
  v_count integer;
begin
  i_year  := kcue_private.col_idx(h, array['학년도']);
  i_univ  := kcue_private.col_idx(h, array['대학명']);
  i_reg   := kcue_private.col_idx(h, array['지역']);
  i_track := kcue_private.col_idx(h, array['전형명']);
  i_sel   := kcue_private.col_idx(h, array['선발유형']);
  i_grp   := kcue_private.col_idx(h, array['통합그룹명']);
  i_field := kcue_private.col_idx(h, array['계열']);
  i_dept  := kcue_private.col_idx(h, array['모집단위']);
  i_qt    := kcue_private.col_idx(h, array['모집인원(표시용)']);
  i_q     := kcue_private.col_idx(h, array['모집인원(합산용)', '모집인원']);
  i_app   := kcue_private.col_idx(h, array['지원인원']);
  i_rt    := kcue_private.col_idx(h, array['경쟁률(표시용)']);
  i_r     := kcue_private.col_idx(h, array['경쟁률(수치)', '경쟁률']);
  i_dg    := kcue_private.col_idx(h, array['통합모집학과군']);

  -- 다른 학년도 줄이 섞이는 것 방지
  if i_year is not null and exists (
    select 1 from jsonb_array_elements(p_rows) e
    where kcue_private.cell(e -> 'c', i_year) <> ''
      and kcue_private.cell(e -> 'c', i_year) !~ ('^' || p_year::text)
  ) then
    raise exception '학년도 열에 %학년도가 아닌 줄이 있습니다', p_year;
  end if;

  insert into kcue_private.comp_rows (
    batch_id, row_no, year_text, univ, region, track, sel_type, group_name, field, dept,
    quota_text, quota, applicants, rate_text, rate, dept_group, nk, ub, dc, tk)
  select p_batch_id, x.r, x.yr, x.u, x.reg, x.tr, x.sel, x.grp, x.fld, x.d,
         x.qt, kcue_private.to_num(x.q), kcue_private.to_num(x.ap), x.rt, kcue_private.to_num(x.rn), x.dg,
         nullif(kcue_private.clean_text(x.u), ''),
         nullif(kcue_private.univ_base(x.u), ''),
         nullif(kcue_private.dept_core(x.d), ''),
         nullif(kcue_private.clean_text(x.tr), '')
  from (
    select (e ->> 'r')::integer as r,
           nullif(kcue_private.cell(e -> 'c', i_year), '')  as yr,
           nullif(kcue_private.cell(e -> 'c', i_univ), '')  as u,
           nullif(kcue_private.cell(e -> 'c', i_reg), '')   as reg,
           nullif(kcue_private.cell(e -> 'c', i_track), '') as tr,
           nullif(kcue_private.cell(e -> 'c', i_sel), '')   as sel,
           nullif(kcue_private.cell(e -> 'c', i_grp), '')   as grp,
           nullif(kcue_private.cell(e -> 'c', i_field), '') as fld,
           nullif(kcue_private.cell(e -> 'c', i_dept), '')  as d,
           nullif(kcue_private.cell(e -> 'c', i_qt), '')    as qt,
           kcue_private.cell(e -> 'c', i_q)                 as q,
           kcue_private.cell(e -> 'c', i_app)               as ap,
           nullif(kcue_private.cell(e -> 'c', i_rt), '')    as rt,
           kcue_private.cell(e -> 'c', i_r)                 as rn,
           nullif(kcue_private.cell(e -> 'c', i_dg), '')    as dg
    from jsonb_array_elements(p_rows) e
  ) x
  on conflict (batch_id, row_no) do update set
    year_text = excluded.year_text, univ = excluded.univ, region = excluded.region, track = excluded.track,
    sel_type = excluded.sel_type, group_name = excluded.group_name, field = excluded.field, dept = excluded.dept,
    quota_text = excluded.quota_text, quota = excluded.quota, applicants = excluded.applicants,
    rate_text = excluded.rate_text, rate = excluded.rate, dept_group = excluded.dept_group,
    nk = excluded.nk, ub = excluded.ub, dc = excluded.dc, tk = excluded.tk;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 목록: 학년도별 현재 자료
create or replace function public.kcue_staff_comp_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'year', cc.year,
             'rows', (select count(*) from kcue_private.comp_rows r where r.batch_id = cc.batch_id and r.row_no < 1000000),
             'supplement_rows', (select count(*) from kcue_private.comp_rows r where r.batch_id = cc.batch_id and r.row_no >= 1000000),
             'committed_at', cc.committed_at,
             'file_name', case when b.spreadsheet_id = 'xlsx-upload' then b.file_name else '(구글 스프레드시트 동기화본)' end,
             'has_prev', exists (select 1 from kcue_private.comp_batches x
                                 where x.year = cc.year and x.status = 'committed' and x.id <> cc.batch_id))
           order by cc.year desc)
    from kcue_private.comp_current cc
    join kcue_private.comp_batches b on b.id = cc.batch_id
  ), '[]'::jsonb);
end;
$$;

-- 지금 내용 받기: 표준 머리글 순서의 행 배열 (보충 자료 행 제외), 나눠서 읽음
create or replace function public.kcue_staff_comp_rows(p_year integer, p_offset integer, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  if p_limit is null or p_limit < 1 or p_limit > 10000 or p_offset is null or p_offset < 0 then
    raise exception 'invalid range';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_array(
             coalesce(r.year_text, ''), coalesce(r.univ, ''), coalesce(r.region, ''), coalesce(r.track, ''),
             coalesce(r.sel_type, ''), coalesce(r.group_name, ''), coalesce(r.field, ''), coalesce(r.dept, ''),
             coalesce(r.quota_text, ''), r.quota, r.applicants, coalesce(r.rate_text, ''), r.rate,
             coalesce(r.dept_group, ''))
           order by r.row_no)
    from (
      select r.* from kcue_private.comp_current cc
      join kcue_private.comp_rows r on r.batch_id = cc.batch_id
      where cc.year = p_year and r.row_no < 1000000
      order by r.row_no
      offset p_offset limit p_limit
    ) r
  ), '[]'::jsonb);
end;
$$;

-- 올리기: begin
create or replace function public.kcue_staff_comp_upload_begin(
  p_year integer, p_header jsonb, p_expected_rows integer, p_file_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_id  uuid;
begin
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception '학년도가 올바르지 않습니다';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'array' or jsonb_array_length(p_header) > 200 then
    raise exception '머리글이 올바르지 않습니다';
  end if;
  if kcue_private.col_idx(p_header, array['대학명']) is null
     or kcue_private.col_idx(p_header, array['지역']) is null
     or kcue_private.col_idx(p_header, array['모집단위']) is null then
    raise exception '머리글에 대학명, 지역, 모집단위 열이 있어야 합니다';
  end if;
  if kcue_private.col_idx(p_header, array['경쟁률(수치)', '경쟁률']) is null then
    raise exception '머리글에 경쟁률(수치) 또는 경쟁률 열이 있어야 합니다';
  end if;
  if p_expected_rows is null or p_expected_rows < 1 or p_expected_rows > 100000 then
    raise exception '행 수가 올바르지 않습니다 (1~100000)';
  end if;

  delete from kcue_private.comp_batches b
  where b.year = p_year and b.status = 'staging' and b.created_at < now() - interval '1 hour';

  insert into kcue_private.comp_batches (year, spreadsheet_id, header, expected_rows, file_name, uploaded_by)
  values (p_year, 'xlsx-upload', p_header, p_expected_rows, left(coalesce(p_file_name, ''), 200), v_uid)
  returning id into v_id;
  return v_id;
end;
$$;

-- push: [{r, c:[...]}, ...] (3000줄 이내씩, r 은 파일의 줄 번호 2~999999)
create or replace function public.kcue_staff_comp_upload_push(p_batch_id uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  b     record;
begin
  select * into b from kcue_private.comp_batches x where x.id = p_batch_id;
  if b.id is null or b.status <> 'staging' or b.spreadsheet_id <> 'xlsx-upload' or b.uploaded_by is distinct from v_uid
     or b.created_at < now() - interval '1 hour' then
    raise exception 'batch is not open';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 3000
     or octet_length(p_rows::text) > 4 * 1024 * 1024 then
    raise exception 'invalid rows payload';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'r') is distinct from 'number'
       or (e ->> 'r') !~ '^[0-9]{1,6}$'
       or jsonb_typeof(e -> 'c') is distinct from 'array'
       or jsonb_array_length(e -> 'c') > 200
  ) then
    raise exception 'invalid row shape';
  end if;
  return kcue_private.comp_insert_rows(p_batch_id, b.year, b.header, p_rows);
end;
$$;

-- commit: 행 수가 맞으면 그 학년도 현재 자료 교체 (직전 본 하나는 되돌리기용으로 남김)
create or replace function public.kcue_staff_comp_upload_commit(p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  b record; v_prev uuid; v_received integer;
begin
  select * into b from kcue_private.comp_batches x where x.id = p_batch_id and x.spreadsheet_id = 'xlsx-upload';
  if b.id is null or b.uploaded_by is distinct from v_uid then
    raise exception 'batch not found';
  end if;
  perform pg_advisory_xact_lock(hashtext('kcue_comp:' || b.year::text));
  select * into b from kcue_private.comp_batches x where x.id = p_batch_id for update;
  if b.status <> 'staging' then raise exception 'batch is not open'; end if;

  select count(*) into v_received from kcue_private.comp_rows r where r.batch_id = b.id;
  if v_received <> b.expected_rows then
    raise exception '받은 행 수가 다릅니다: 예상 %, 받음 %', b.expected_rows, v_received;
  end if;

  select cc.batch_id into v_prev from kcue_private.comp_current cc where cc.year = b.year for update;
  update kcue_private.comp_batches set status = 'committed', committed_at = now() where id = b.id;

  -- 바꾸면 트리거가 보충 자료를 붙이고, 통계·매칭을 다시 계산하게 표시함
  insert into kcue_private.comp_current (year, batch_id, committed_at)
  values (b.year, b.id, now())
  on conflict (year) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 현재 + 직전만 남김
  delete from kcue_private.comp_batches x
  where x.year = b.year and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'comp_xlsx_commit', '경쟁률' || b.year::text,
          jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name));

  return jsonb_build_object('year', b.year, 'rows', v_received);
end;
$$;

create or replace function public.kcue_staff_comp_upload_cancel(p_batch_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  delete from kcue_private.comp_batches b
  where b.id = p_batch_id and b.status = 'staging' and b.spreadsheet_id = 'xlsx-upload' and b.uploaded_by = v_uid;
end;
$$;

-- 되돌리기: 직전 본으로 (지금 본은 다시 되돌릴 수 있게 남김)
create or replace function public.kcue_staff_comp_rollback(p_year integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_cur uuid; v_prev uuid;
begin
  perform pg_advisory_xact_lock(hashtext('kcue_comp:' || p_year::text));
  select cc.batch_id into v_cur from kcue_private.comp_current cc where cc.year = p_year for update;
  select x.id into v_prev from kcue_private.comp_batches x
   where x.year = p_year and x.status = 'committed' and x.id is distinct from v_cur
   order by x.committed_at desc nulls last limit 1;
  if v_prev is null then raise exception '되돌릴 직전 본이 없습니다'; end if;

  update kcue_private.comp_current set batch_id = v_prev, committed_at = now() where year = p_year;

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'comp_xlsx_rollback', '경쟁률' || p_year::text, jsonb_build_object('from', v_cur, 'to', v_prev));
  return jsonb_build_object('year', p_year, 'batch', v_prev);
end;
$$;

revoke execute on function kcue_private.comp_insert_rows(uuid, integer, jsonb, jsonb)     from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_list()                                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_rows(integer, integer, integer)        from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_upload_begin(integer, jsonb, integer, text) from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_upload_push(uuid, jsonb)               from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_upload_commit(uuid)                    from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_upload_cancel(uuid)                    from public, anon, authenticated;
revoke execute on function public.kcue_staff_comp_rollback(integer)                      from public, anon, authenticated;
grant  execute on function public.kcue_staff_comp_list()                                 to authenticated;
grant  execute on function public.kcue_staff_comp_rows(integer, integer, integer)        to authenticated;
grant  execute on function public.kcue_staff_comp_upload_begin(integer, jsonb, integer, text) to authenticated;
grant  execute on function public.kcue_staff_comp_upload_push(uuid, jsonb)               to authenticated;
grant  execute on function public.kcue_staff_comp_upload_commit(uuid)                    to authenticated;
grant  execute on function public.kcue_staff_comp_upload_cancel(uuid)                    to authenticated;
grant  execute on function public.kcue_staff_comp_rollback(integer)                      to authenticated;

commit;

-- 확인: 학년도별 현재 경쟁률 자료
-- select public.kcue_staff_comp_list();   -- (SQL Editor 는 로그인 사용자가 아니라 forbidden 이 정상)
select cc.year, b.spreadsheet_id, b.file_name, cc.committed_at,
       (select count(*) from kcue_private.comp_rows r where r.batch_id = cc.batch_id and r.row_no < 1000000) as rows,
       (select count(*) from kcue_private.comp_rows r where r.batch_id = cc.batch_id and r.row_no >= 1000000) as supplement_rows
  from kcue_private.comp_current cc join kcue_private.comp_batches b on b.id = cc.batch_id
 order by cc.year desc;


-- ---------------------------------------------------------------------
-- [3] 앱에서 경쟁률 올리기를 한 번 해 본 뒤 실행: Apps Script 경쟁률 동기화 폐지
--     (누구나 부를 수 있던 동기화 토큰용 함수를 없앰. 원본 시트 '⑤ 경쟁률 자료 동기화' 메뉴는 이후 실패함)
-- ---------------------------------------------------------------------
begin;
drop function if exists public.kcue_comp_begin(text, text, integer, jsonb, integer);
drop function if exists public.kcue_comp_push(text, uuid, jsonb);
drop function if exists public.kcue_comp_commit(text, uuid);
drop function if exists public.kcue_comp_abort(text, uuid);
drop function if exists kcue_private.check_comp_source(text, integer);
delete from kcue_private.settings where key = 'comp_spreadsheet_ids';
commit;
