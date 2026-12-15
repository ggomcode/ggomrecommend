-- =====================================================================
-- KCUE 대입통계 Supabase · 4단계: 합불 입력 화면 개선
-- ---------------------------------------------------------------------
-- 전제   : phase2_results, phase2b_ui 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 변경
--   1) 교사/관리자 학생 찾기
--      · kcue_staff_classes()            : 학급(재학생 반 / 졸업생 졸업연도) 목록
--      · kcue_staff_list_students(...)   : 한 학급 학생 전원 (인원 제한 없음, 번호순)
--      · kcue_staff_find_students(text)  : 이름 검색 — 정렬 전에 100명에서 잘려 재학생이 일부만 보이던 문제 수정
--   2) '1단계가 있는 전형' 판단
--      · 같은 대학 + 같은 전형에 1단계 결과(합격/불합격)가 한 번이라도 입력된 적이 있으면 단계별 전형으로 봄
--        (지난 학년도 'YYYY수시' 시트 + 올해 앱 입력 기록)
--      · kcue_private.stage1_tracks 에 모아 두고, 지원 건 목록(app_list)에 has_stage1 로 내려줌
--      · 매칭 재계산(rebuild_if_dirty) 때 함께 새로 고침
-- 보안   : 새 테이블은 kcue_private(외부 비공개), 새 RPC 는 허용 목록 교사만 (require_staff)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 학생 찾기
-- ---------------------------------------------------------------------

create or replace function public.kcue_staff_classes()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return (
    select coalesce(jsonb_agg(x order by case when x ->> 'student_type' = '재학생' then 0 else 1 end, (x ->> 'sort_no')::int), '[]'::jsonb)
    from (
      -- 재학생: 반별
      select jsonb_build_object(
               'student_type', '재학생', 'class_no', a.class_no, 'grad_year', null,
               'sort_no', coalesce(a.class_no, 999),
               'students', count(distinct (a.student_code, a.name_hash))) as x
      from kcue_private.applications a
      where a.year = (select value from kcue_private.settings where key = 'apps:year')
        and a.student_type = '재학생'
      group by a.class_no
      union all
      -- 졸업생: 졸업연도별
      select jsonb_build_object(
               'student_type', '졸업생', 'class_no', null, 'grad_year', a.grad_year,
               'sort_no', -coalesce(a.grad_year, 0),
               'students', count(distinct (a.student_code, a.name_hash)))
      from kcue_private.applications a
      where a.year = (select value from kcue_private.settings where key = 'apps:year')
        and a.student_type = '졸업생'
      group by a.grad_year
    ) t
  );
end;
$$;

-- 한 학급 학생 전원 (재학생: p_class_no / 졸업생: p_grad_year, null 이면 졸업연도 없는 졸업생)
create or replace function public.kcue_staff_list_students(p_student_type text, p_class_no integer, p_grad_year integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  if p_student_type not in ('재학생', '졸업생') then
    raise exception 'invalid student type';
  end if;
  return (
    select coalesce(jsonb_agg(x order by (x ->> 'student_no')::int nulls last, x ->> 'student_code', x ->> 'name'), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'student_type', a.student_type, 'student_code', a.student_code, 'name', a.name,
               'name_hash', a.name_hash, 'grad_year', min(a.grad_year), 'class_no', min(a.class_no),
               'student_no', min(a.student_no),
               'apps', count(*), 'college_apps', count(*) filter (where a.is_college),
               'needs_confirm', count(*) filter (where a.match_status = 'ambiguous')) as x
      from kcue_private.applications a
      where a.year = (select value from kcue_private.settings where key = 'apps:year')
        and a.student_type = p_student_type
        and (
          (p_student_type = '재학생' and a.class_no is not distinct from p_class_no)
          or (p_student_type = '졸업생' and a.grad_year is not distinct from p_grad_year)
        )
      group by a.student_type, a.student_code, a.name, a.name_hash
    ) t
  );
end;
$$;

-- 이름·학번 검색: 정렬한 뒤에 자르도록 수정 (재학생 먼저, 반·번호순), 최대 300명
create or replace function public.kcue_staff_find_students(p_query text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform kcue_private.require_staff();
  return (
    select coalesce(jsonb_agg(t.x order by t.ord), '[]'::jsonb)
    from (
      select x, row_number() over (order by
               case when x ->> 'student_type' = '재학생' then 0 else 1 end,
               (x ->> 'class_no')::int nulls last, (x ->> 'student_no')::int nulls last, x ->> 'student_code') as ord
      from (
        select jsonb_build_object(
                 'student_type', a.student_type, 'student_code', a.student_code, 'name', a.name,
                 'name_hash', a.name_hash, 'grad_year', min(a.grad_year), 'class_no', min(a.class_no),
                 'student_no', min(a.student_no),
                 'apps', count(*), 'college_apps', count(*) filter (where a.is_college),
                 'needs_confirm', count(*) filter (where a.match_status = 'ambiguous')) as x
        from kcue_private.applications a
        where a.year = (select value from kcue_private.settings where key = 'apps:year')
          and (q = '' or a.name like '%' || q || '%' or a.student_code like q || '%')
        group by a.student_type, a.student_code, a.name, a.name_hash
      ) s
    ) t
    where t.ord <= 300
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 2. 1단계가 있는 전형 모음
-- ---------------------------------------------------------------------

create table if not exists kcue_private.stage1_tracks (
  ubase      text not null,       -- 대학 기본형 (univ_base)
  track_key  text not null,       -- 전형명 비교용 (clean_text)
  source     text not null,       -- 'sheet:2026수시' / 'app'
  primary key (ubase, track_key)
);
alter table kcue_private.stage1_tracks enable row level security;
revoke all on kcue_private.stage1_tracks from public, anon, authenticated;

create or replace function kcue_private.refresh_stage1_tracks()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  h jsonb;
  i_univ integer; i_tbig integer; i_tdet integer; i_s1 integer;
  n integer;
begin
  create temp table if not exists _s1 (ubase text, track_key text, source text) on commit drop;
  truncate _s1;

  -- (1) 'YYYY수시' 시트들 (지난 학년도 포함) 에서 1단계 값이 있는 행
  for r in
    select sc.sheet_name, b.id, b.header
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where sc.sheet_name ~ '^20[0-9]{2}수시$'
  loop
    h := r.header;
    i_univ := kcue_private.col_idx(h, array['대학명', '대학']);
    i_tbig := kcue_private.col_idx(h, array['전형명(대)']);
    i_tdet := kcue_private.col_idx(h, array['세부유형']);
    i_s1   := kcue_private.col_idx(h, array['1단계']);
    continue when i_univ is null or i_s1 is null or (i_tbig is null and i_tdet is null);

    -- 키: 'bd:'전형명(대)|세부유형 (가장 정확) / 'd:'세부유형 / 'b:'전형명(대) (전송 기록만 있는 건 비교용)
    insert into _s1 (ubase, track_key, source)
    select kcue_private.univ_base(kcue_private.cell(x.c, i_univ)), k.key, 'sheet:' || r.sheet_name
    from kcue_private.sync_rows x
    cross join lateral (select
      kcue_private.clean_text(kcue_private.cell(x.c, i_tbig)) as tb,
      kcue_private.clean_text(kcue_private.cell(x.c, i_tdet)) as td) t
    cross join lateral (values
      ('bd:' || t.tb || '|' || t.td),
      (case when t.td <> '' then 'd:' || t.td end),
      (case when t.tb <> '' then 'b:' || t.tb end)
    ) k(key)
    where x.batch_id = r.id
      and kcue_private.cell(x.c, i_s1) ~ '합'          -- 합격 / 불합격
      and kcue_private.cell(x.c, i_univ) <> ''
      and (t.tb <> '' or t.td <> '')
      and k.key is not null;
  end loop;

  -- (2) 올해 앱(학생·교사)으로 1단계를 입력한 지원 건
  insert into _s1 (ubase, track_key, source)
  select a.univ_base, k.key, 'app'
  from kcue_private.applications a
  cross join lateral (select
    kcue_private.clean_text(a.track_big) as tb,
    kcue_private.clean_text(a.track_detail) as td,
    kcue_private.clean_text(a.label_track) as tl) t
  cross join lateral (values
    (case when t.tb <> '' or t.td <> '' then 'bd:' || t.tb || '|' || t.td end),
    (case when t.td <> '' then 'd:' || t.td end),
    (case when t.tb <> '' then 'b:' || t.tb end),
    (case when t.tl <> '' then 'd:' || t.tl end)
  ) k(key)
  where coalesce(kcue_private.effective_values(a.app_key) -> 'stage1' ->> 'v', '') ~ '합'
    and k.key is not null;

  delete from kcue_private.stage1_tracks;
  insert into kcue_private.stage1_tracks (ubase, track_key, source)
  select ubase, track_key, min(source) from _s1 where ubase <> '' group by ubase, track_key;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 지원 건 하나가 단계별 전형인지
--  1) 이미 1단계 값이 입력됨  2) 같은 대학 + 같은 전형에 1단계 기록이 있음  3) 전형명에 '단계'
create or replace function kcue_private.app_has_stage1(p_app_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select
    coalesce(kcue_private.effective_values(a.app_key) -> 'stage1' ->> 'v', '') <> ''
    or exists (
      select 1 from kcue_private.stage1_tracks s
      where s.ubase = a.univ_base
        and s.track_key = case
          -- 담임 입력('YYYY수시')과 연결된 건: 전형명(대)+세부유형이 같아야 함
          when coalesce(a.track_big, '') <> '' or coalesce(a.track_detail, '') <> ''
            then 'bd:' || kcue_private.clean_text(a.track_big) || '|' || kcue_private.clean_text(a.track_detail)
          -- 전송 기록만 있는 건: 표시용 전형명이 세부유형과 같으면
          else 'd:' || kcue_private.clean_text(a.label_track)
        end
    )
    or concat(a.track_big, a.track_detail, a.label_track, a.eval_unit) like '%단계%'
  from kcue_private.applications a
  where a.app_key = p_app_key;
$$;

-- 지원 건 목록 (phase2b 정의 + has_stage1)
create or replace function kcue_private.app_list(p_student_code text, p_name_hash text, p_student_type text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'app_key',      a.app_key,
           'origin',       a.origin,
           'is_college',   a.is_college,
           'college_kind', a.college_kind,
           'univ',         a.univ_name,
           'eval_unit',    a.eval_unit,
           'exam_no',      a.exam_no,
           'track',        a.label_track,
           'dept',         a.label_dept,
           'susi_sig',     a.susi_sig,
           'susi_track',   coalesce(nullif(a.track_detail, ''), a.track_big),
           'susi_dept',    a.dept,
           'match_status', a.match_status,
           'needs_confirm', a.match_status = 'ambiguous'
                            and not exists (select 1 from kcue_private.app_match_overrides o where o.app_key = a.app_key),
           'match_override', (select jsonb_build_object('sig', o.susi_sig, 'source', o.source, 'at', o.set_at)
                              from kcue_private.app_match_overrides o where o.app_key = a.app_key),
           'candidates', case when a.origin = 'transfer' and a.match_status in ('ambiguous', 'check', 'manual', 'student', 'auto') then (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'sig', c.susi_sig,
                        'track', coalesce(nullif(c.track_detail, ''), c.track_big),
                        'dept', c.dept) order by c.dept), '[]'::jsonb)
               from (
                 select distinct a2.susi_sig, a2.track_detail, a2.track_big, a2.dept
                 from kcue_private.applications a2
                 where a2.student_code = a.student_code and a2.name_hash = a.name_hash
                   and a2.univ_base = a.univ_base and a2.susi_sig is not null
               ) c) end,
           'has_stage1',   kcue_private.app_has_stage1(a.app_key),
           'effective',    kcue_private.effective_values(a.app_key),
           'last_app_entry', kcue_private.last_app_entry(a.app_key)
         ) order by a.is_college, a.univ_name, a.exam_no), '[]'::jsonb)
  from kcue_private.applications a
  where a.year = (select value from kcue_private.settings where key = 'apps:year')
    and a.student_code = p_student_code
    and a.student_type = p_student_type
    and (p_name_hash is null or a.name_hash = p_name_hash);
$$;

-- 매칭 재계산 때 1단계 전형 모음도 새로 고침 (phase2 정의 + refresh)
create or replace function kcue_private.rebuild_if_dirty()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_dirty timestamptz; v_built timestamptz;
begin
  select updated_at into v_dirty from kcue_private.settings where key = 'apps:dirty';
  select updated_at into v_built from kcue_private.settings where key = 'apps:last_built';
  if v_dirty is not null and (v_built is null or v_dirty > v_built) then
    perform kcue_private.rebuild_applications();
    perform kcue_private.refresh_stage1_tracks();
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.refresh_stage1_tracks()                       from public, anon, authenticated;
revoke execute on function kcue_private.app_has_stage1(text)                          from public, anon, authenticated;
revoke execute on function kcue_private.app_list(text, text, text)                    from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_if_dirty()                            from public, anon, authenticated;
revoke execute on function public.kcue_staff_classes()                                from public, anon, authenticated;
revoke execute on function public.kcue_staff_list_students(text, integer, integer)    from public, anon, authenticated;
revoke execute on function public.kcue_staff_find_students(text)                      from public, anon, authenticated;
grant  execute on function public.kcue_staff_classes()                                to authenticated;
grant  execute on function public.kcue_staff_list_students(text, integer, integer)    to authenticated;
grant  execute on function public.kcue_staff_find_students(text)                      to authenticated;

-- 처음 한 번 채우기
select kcue_private.refresh_stage1_tracks() as stage1_tracks_rows;

notify pgrst, 'reload schema';
