-- =====================================================================
-- KCUE 대입통계 Supabase · 10단계: 백지 덮어쓰기 막기 · 합불 수정 시각 · 추가입력(종이 원서 등)
-- ---------------------------------------------------------------------
-- 전제   : phase1 ~ phase9 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
--
-- [1] 현재 합불 값 계산 규칙 (effective_values 다시 정의)
--   · 빈 값은 기존 값을 지우지 않음 — 학생이 빈칸으로 다시 내거나, 시트(대교협)에서 빈칸으로 다시 읽혀도 그대로
--   · 시간상 가장 나중에 '값이 있는' 입력이 이김 (학생·교사·시트 구분 없이)
--   · 서로 붙어 다니는 칸은 묶어서 판단 (최종 결과가 바뀌면 불합격 사유·등록도 그 입력 것으로)
--       [1단계] / [최종·불합격사유·등록] / [최초후보순위·후보번호]
--   · 지우기는 '결과 지우기'(대입 통계(학급별) [삭제] 또는 '발표 전' 선택)로만 — 그 이전 입력은 모두 무시
-- [2] 통계 행에 '합불 마지막 수정 시각'(results_updated_at) 추가 — 화면의 '(… 현재)' 표시에 씀
-- [3] 추가입력: 대교협 전송·담임 입력에 없는 지원(종이 원서 등)을 교사·관리자가 직접 추가
--   · kcue_private.manual_apps 에 보관 → 지원 건을 다시 계산해도 매번 다시 붙음 (origin = 'manual')
--   · kcue_staff_manual_add(jsonb) / kcue_staff_manual_delete(app_key)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- [1] 현재 합불 값 (빈 값으로 덮어쓰지 않음)
-- ---------------------------------------------------------------------
create or replace function kcue_private.effective_values(p_app_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_clear_at timestamptz;
  v_clear_id bigint;
  g text[];
  f text;
  grp record;
  one record;
  groups text[] := array['stage1', 'final,fail_reason,register', 'wait_type,wait_rank'];
  gs text;
begin
  -- 마지막 '결과 지우기' 이후의 입력만 봄
  select e.at, e.id into v_clear_at, v_clear_id
  from kcue_private.result_entries e
  where e.app_key = p_app_key and e.vals ? '_clear'
  order by e.at desc, e.id desc limit 1;

  foreach gs in array groups loop
    g := string_to_array(gs, ',');
    -- 이 묶음에 값이 하나라도 있는 가장 나중 입력
    select e.* into grp
    from kcue_private.result_entries e
    where e.app_key = p_app_key
      and (v_clear_at is null or (e.at, e.id) > (v_clear_at, v_clear_id))
      and exists (select 1 from unnest(g) k where btrim(coalesce(e.vals ->> k, '')) <> '')
    order by e.at desc, e.id desc limit 1;

    foreach f in array g loop
      if grp.id is not null and grp.vals ? f then
        -- 그 입력에 들어 있는 칸은 (빈 값이어도) 그 입력 것을 씀: 묶음 안 값이 서로 맞게
        v_out := v_out || jsonb_build_object(f, jsonb_build_object(
          'v', coalesce(grp.vals ->> f, ''), 'src', grp.source, 'by', grp.actor_label, 'at', grp.at));
      else
        -- 그 입력에 없는 칸(시트가 바뀐 칸만 기록한 경우)은 그 칸의 가장 나중 '값 있는' 입력
        select e.* into one
        from kcue_private.result_entries e
        where e.app_key = p_app_key
          and (v_clear_at is null or (e.at, e.id) > (v_clear_at, v_clear_id))
          and btrim(coalesce(e.vals ->> f, '')) <> ''
        order by e.at desc, e.id desc limit 1;
        if one.id is not null then
          v_out := v_out || jsonb_build_object(f, jsonb_build_object(
            'v', one.vals ->> f, 'src', one.source, 'by', one.actor_label, 'at', one.at));
        end if;
      end if;
    end loop;
  end loop;
  return v_out;
end;
$$;
revoke execute on function kcue_private.effective_values(text) from public, anon, authenticated;

-- 결과 지우기: '_clear' 표시를 붙여 기록 (빈 값 입력은 무시되므로 이 표시로만 지움)
create or replace function public.kcue_staff_clear_result(p_app_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid;
begin
  v_uid := kcue_private.require_staff();
  if not exists (select 1 from kcue_private.applications where app_key = p_app_key) then
    raise exception 'application not found';
  end if;
  insert into kcue_private.result_entries (app_key, source, actor_label, actor_id, vals)
  values (p_app_key, 'staff',
          coalesce((select st.label from kcue_private.staff st where st.user_id = v_uid), '교사'), v_uid::text,
          jsonb_build_object('stage1', '', 'final', '', 'fail_reason', '', 'wait_type', '', 'wait_rank', '', 'register', '', '_clear', true));
  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return jsonb_build_object('status', 'saved', 'effective', kcue_private.effective_values(p_app_key));
end;
$$;
revoke execute on function public.kcue_staff_clear_result(text) from public, anon, authenticated;
grant  execute on function public.kcue_staff_clear_result(text) to authenticated;

-- ---------------------------------------------------------------------
-- [2] 합불 마지막 수정 시각
-- ---------------------------------------------------------------------
create or replace function kcue_private.results_updated_at(p_year text)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
begin
  return greatest(
    (select max(e.at) from kcue_private.result_entries e
      join kcue_private.applications a on a.app_key = e.app_key where a.year = p_year),
    (select max(m.updated_at) from kcue_private.manual_apps m where m.year = p_year));
end;
$$;

-- ---------------------------------------------------------------------
-- [3] 추가입력 (종이 원서 등)
-- ---------------------------------------------------------------------
alter table kcue_private.applications drop constraint if exists applications_origin_check;
alter table kcue_private.applications add constraint applications_origin_check
  check (origin in ('transfer', 'susi_only', 'manual'));

create table if not exists kcue_private.manual_apps (
  app_key      text primary key,
  year         text not null,
  student_type text not null check (student_type in ('재학생', '졸업생')),
  grad_year    integer,
  class_no     integer,
  student_no   integer,
  name         text not null,
  student_code text not null,
  univ_name    text not null,
  track        text,
  dept         text,
  is_college   boolean not null default false,
  deleted      boolean not null default false,
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
revoke all on kcue_private.manual_apps from public, anon, authenticated;
alter table kcue_private.manual_apps enable row level security;

-- 지원 건 표에 추가입력 행을 (다시) 붙임 — 재계산 직후 호출
create or replace function kcue_private.restore_manual_apps(p_year text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into kcue_private.applications (
    app_key, year, origin, student_type, grad_year, class_no, student_no, name, name_hash, student_code,
    univ_name, univ_base, period, is_college, school_type, track_big, track_detail, dept,
    match_status, label_track, label_dept)
  select m.app_key, m.year, 'manual', m.student_type, m.grad_year, m.class_no, m.student_no, m.name,
         encode(extensions.digest(btrim(m.name), 'sha256'), 'hex'), m.student_code,
         m.univ_name, kcue_private.univ_base(m.univ_name), '수시', m.is_college,
         case when m.is_college then '전문대' else '일반대' end,
         m.track, m.track, m.dept, 'manual', m.track, m.dept
  from kcue_private.manual_apps m
  where m.year = p_year and not m.deleted
  on conflict (app_key) do nothing;
end;
$$;
revoke execute on function kcue_private.restore_manual_apps(text) from public, anon, authenticated;

-- 재계산 경로 두 곳에 '추가입력 다시 붙이기'를 넣음 (5단계 정의 + 마지막 줄)
create or replace function kcue_private.rebuild_applications()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_year text;
  v_res  jsonb;
begin
  perform kcue_private.roll_apps_year();
  select value into v_year from kcue_private.settings where key = 'apps:year';
  v_res := kcue_private.rebuild_applications_for(v_year);
  perform kcue_private.restore_manual_apps(v_year);
  return v_res;
end;
$$;

create or replace function kcue_private.rebuild_if_dirty()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_dirty timestamptz; v_built timestamptz;
  v_year text; y text;
begin
  perform kcue_private.roll_apps_year();

  select updated_at into v_dirty from kcue_private.settings where key = 'apps:dirty';
  select updated_at into v_built from kcue_private.settings where key = 'apps:last_built';
  if v_dirty is null or (v_built is not null and v_dirty <= v_built) then
    return;
  end if;

  select value into v_year from kcue_private.settings where key = 'apps:year';
  for y in
    select x.yr from (
      select v_year as yr
      union
      select distinct a.year from kcue_private.applications a
      where a.year ~ '^[0-9]{4}$' and v_year ~ '^[0-9]{4}$' and a.year::int = v_year::int - 1
    ) x
    order by x.yr
  loop
    if exists (select 1 from kcue_private.sheet_current sc
               where sc.sheet_name = kcue_private.apps_sheet_name(y, 'transfer')) then
      perform kcue_private.rebuild_applications_for(y);
      perform kcue_private.restore_manual_apps(y);   -- 10단계: 추가입력 다시 붙이기
    end if;
  end loop;

  insert into kcue_private.settings (key, value, updated_at) values ('apps:last_built', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  perform kcue_private.refresh_stage1_tracks();
end;
$$;

-- 추가입력 (교사·관리자)
--  p: {student_type, class_no, student_no, grad_year, hakbun, name, univ_name, track, dept, is_college}
--   · 재학생: 학번 = 3 + 반(2자리) + 번호(2자리)
--   · 졸업생: 학번 = 졸업 학년도(4자리) + 졸업 당시 학번(5자리)
create or replace function public.kcue_staff_manual_add(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid;
  v_year text := (select value from kcue_private.settings where key = 'apps:year');
  v_type text := btrim(coalesce(p ->> 'student_type', ''));
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_univ text := btrim(coalesce(p ->> 'univ_name', ''));
  v_class integer; v_no integer; v_grad integer; v_hak text; v_code text;
  v_key  text;
begin
  v_uid := kcue_private.require_staff();
  if v_type not in ('재학생', '졸업생') then raise exception '재학생 / 졸업생을 고르세요'; end if;
  if v_name = '' then raise exception '이름을 입력하세요'; end if;
  if v_univ = '' then raise exception '대학명을 입력하세요'; end if;
  if v_type = '재학생' then
    v_class := nullif(p ->> 'class_no', '')::integer;
    v_no    := nullif(p ->> 'student_no', '')::integer;
    if v_class is null or v_no is null then raise exception '학급과 번호를 고르세요'; end if;
    v_code := '3' || lpad(v_class::text, 2, '0') || lpad(v_no::text, 2, '0');
  else
    v_grad := nullif(p ->> 'grad_year', '')::integer;
    v_hak  := regexp_replace(coalesce(p ->> 'hakbun', ''), '\D', '', 'g');
    if v_grad is null or length(v_hak) <> 5 then raise exception '졸업 학년도와 졸업 당시 학번(5자리)을 입력하세요'; end if;
    v_class := substr(v_hak, 2, 2)::integer;
    v_no    := substr(v_hak, 4, 2)::integer;
    v_code  := v_grad::text || v_hak;
  end if;

  v_key := 'M' || v_year || ':' || replace(gen_random_uuid()::text, '-', '');
  insert into kcue_private.manual_apps (app_key, year, student_type, grad_year, class_no, student_no, name, student_code,
                                        univ_name, track, dept, is_college, created_by)
  values (v_key, v_year, v_type, v_grad, v_class, v_no, v_name, v_code, v_univ,
          nullif(btrim(coalesce(p ->> 'track', '')), ''), nullif(btrim(coalesce(p ->> 'dept', '')), ''),
          coalesce((p ->> 'is_college')::boolean, v_univ ~ '전문대|보건대|기능대|폴리텍'), v_uid::text);
  perform kcue_private.restore_manual_apps(v_year);

  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return jsonb_build_object('status', 'saved', 'app_key', v_key, 'student_code', v_code, 'year', v_year);
end;
$$;

-- 추가입력 지우기 (추가입력한 지원만. 입력된 합불 기록은 남김)
create or replace function public.kcue_staff_manual_delete(p_app_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  update kcue_private.manual_apps set deleted = true, updated_at = now() where app_key = p_app_key and not deleted;
  if not found then raise exception '추가입력한 지원이 아닙니다'; end if;
  delete from kcue_private.applications where app_key = p_app_key and origin = 'manual';
  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke execute on function kcue_private.results_updated_at(text)        from public, anon, authenticated;
revoke execute on function public.kcue_staff_manual_add(jsonb)          from public, anon, authenticated;
revoke execute on function public.kcue_staff_manual_delete(text)        from public, anon, authenticated;
grant  execute on function public.kcue_staff_manual_add(jsonb)          to authenticated;
grant  execute on function public.kcue_staff_manual_delete(text)        to authenticated;

-- 통계 행 (교사용·게스트용): 합불 마지막 수정 시각 추가
create or replace function public.kcue_stat_rows(p_year text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;
  select * into c from kcue_private.stat_cache where year = p_year and audience = 'staff';
  if c.year is null then
    return jsonb_build_object('year', p_year, 'ready', false, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('year', p_year, 'ready', true, 'built_at', c.built_at, 'row_count', c.row_count,
                            'results_updated_at', kcue_private.results_updated_at(p_year), 'rows', c.rows);
end;
$$;

create or replace function public.kcue_guest_stat_rows(p_token text, p_year text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link record;
  c      record;
begin
  select * into v_link from kcue_private.guest_link_for_app(p_token);
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;
  select * into c from kcue_private.stat_cache where year = p_year and audience = v_link.link_module;
  if c.year is null then
    return jsonb_build_object('year', p_year, 'ready', false, 'module', v_link.link_module, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('year', p_year, 'ready', true, 'module', v_link.link_module,
                            'built_at', c.built_at, 'row_count', c.row_count,
                            'results_updated_at', kcue_private.results_updated_at(p_year), 'rows', c.rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 통계 행: 추가입력 지원 포함 (9단계 정의 + 아래 두 곳)
--   · '전송 기록에만 있는 지원' 행을 만들 때 origin 'manual' 도 포함
--   · _origin 에 실제 origin 표시 (transfer / manual)
-- ---------------------------------------------------------------------
create or replace function kcue_private.build_stat_rows(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apps_year text;
  v_hide_susi_only boolean;
  v_batch     uuid;
  v_rows      jsonb;
  v_extra     jsonb;
  v_reg_exact jsonb;
  v_reg_base  jsonb;
  v_reg_seed  jsonb;
  v_reg_name  jsonb;
  v_reg_dtrk  jsonb;
  v_reg_dept  jsonb;
  v_reg_college jsonb;
  v_reg_dept_cy jsonb;
  v_reg_manual  jsonb;
  v_type_map  jsonb;
  v_type_kw   jsonb;
begin
  select value into v_apps_year from kcue_private.settings where key = 'apps:year';

  -- 허수 제외: '수시' 시트(담임 입력)에만 있고 원서 전송 기록이 없는 건(susi_only)은 통계에서 뺌
  --  · 그 학년도 전송 기록이 들어와 있을 때만
  --  · 올해 학년도는 수시 원서접수 마감일(config.susi_apply_end_date) + 3일이 지난 뒤부터
  --    (접수 기간에는 전송 기록이 아직 덜 들어와 실제 지원이 빠질 수 있으므로)
  v_hide_susi_only :=
    exists (select 1 from kcue_private.applications ap1 where ap1.year = p_year and ap1.origin = 'transfer')
    and (
      p_year is distinct from v_apps_year
      or coalesce((
           select (btrim(c.value)::date + 3) < (now() at time zone 'Asia/Seoul')::date
           from public.config c
           where c.key = 'susi_apply_end_date' and btrim(coalesce(c.value, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         ), true)
    );

  select sc.batch_id into v_batch
  from kcue_private.sheet_current sc
  where sc.sheet_name = p_year || '수시';

  if v_batch is null then
    return '[]'::jsonb;
  end if;

  if p_year is distinct from v_apps_year
     and not exists (select 1 from kcue_private.applications ap0 where ap0.year = p_year) then
    -- 지난 학년도 (합불 입력 앱을 쓰지 않았던 해): 시트 그대로
    --  (앱을 쓴 해는 3월 1일에 학년도가 넘어가도 아래 경로로 앱 입력 결과를 계속 반영)
    select coalesce(jsonb_agg(r.o || kcue_private.sheet_entered(r.o)
                              || jsonb_build_object('_student_type', '재학생', '_origin', 'susi') order by r.row_no), '[]'::jsonb)
      into v_rows
    from kcue_private.sync_rows r
    where r.batch_id = v_batch and r.o is not null;
    return v_rows;
  end if;

  -- 올해: '2027수시' 행 + 경쟁률 자동 매칭(시트 CE:DR 대신) + 합불 유효값
  --  (전송 기록에만 있는 지원도 매칭하려고, 그 행을 먼저 만든 뒤 아래 끝부분에서 매칭·붙이기)

  -- 보충용 지도: 모든 학년도 수시·정시 시트 + 대입 경쟁률 자료(2025~2027)
  --  nk = 대학명 그대로(정리), ub = 대학 기본명, dc = 모집단위 핵심어, k1/k2 = 전형명(대)/세부유형
  create temp table if not exists pg_temp.kcue_region_src2 (
    nk text, ub text, dc text, k1 text, k2 text, reg text, typ text, cy boolean) on commit drop;
  truncate pg_temp.kcue_region_src2;

  insert into pg_temp.kcue_region_src2
  select nullif(kcue_private.clean_text(x.u), ''), nullif(kcue_private.univ_base(x.u), ''),
         nullif(kcue_private.dept_core(x.d), ''),
         nullif(kcue_private.clean_text(x.t1), ''), nullif(kcue_private.clean_text(x.t2), ''),
         x.reg, x.typ, false
  from (
    select kcue_private.okey(r.o, '대학명') u,
           kcue_private.okey(r.o, '지역') reg,
           kcue_private.okey(r.o, '전형유형') typ,
           kcue_private.okey(r.o, '전형명(대)') t1,
           kcue_private.okey(r.o, '세부유형') t2,
           coalesce(kcue_private.okey(r.o, '모집단위'), kcue_private.okey(r.o, '학과')) d
    from kcue_private.sheet_current sc
    join kcue_private.sync_rows r on r.batch_id = sc.batch_id
    where sc.sheet_name ~ '^[0-9]{4}(수시|정시)$'
      and r.o is not null
  ) x
  where x.u is not null;

  -- 경쟁률 자료: 학과명 그대로 + 괄호 부분을 뗀 학과명('유토피아 정보기술 (주)' → 유토피아정보기술)
  --  cy = 이 학년도 자료 (같은 이름 학과가 해마다 캠퍼스를 옮기는 경우 올해 자료를 먼저 봄)
  insert into pg_temp.kcue_region_src2
  select distinct z.nk, z.ub, z.dc, z.tk, null::text, z.region, null::text, z.cy
  from (
    select cr.nk, cr.ub, cr.dc, cr.tk, cr.region, (cc.year::text = p_year) as cy
    from kcue_private.comp_current cc
    join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
    where cr.ub is not null and cr.region is not null
    union all
    select cr.nk, cr.ub,
           nullif(kcue_private.dept_core(regexp_replace(cr.dept, '\([^)]*\)', '', 'g')), ''),
           cr.tk, cr.region, (cc.year::text = p_year)
    from kcue_private.comp_current cc
    join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
    where cr.ub is not null and cr.region is not null and cr.dept like '%(%'
  ) z;

  -- 1) 대학명(캠퍼스 포함) 그대로, 지역이 하나로만 나오는 경우
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_exact
  from (
    select nk k, min(reg) reg
    from pg_temp.kcue_region_src2
    where nk is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2) 대학 기본명, 지역이 하나로만 나오는 경우
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_base
  from (
    select ub k, min(reg) reg
    from pg_temp.kcue_region_src2
    where ub is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2-1) 같은 대학 + 같은 학과(모집단위) + 같은 전형 (다른 학생·지난 학년도·경쟁률 자료), 지역이 하나일 때
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dtrk
  from (
    select k, min(reg) reg
    from (
      select ub || '|' || dc || '|' || k1 k, reg
        from pg_temp.kcue_region_src2 where ub is not null and dc is not null and k1 is not null and reg is not null
      union all
      select ub || '|' || dc || '|' || k2 k, reg
        from pg_temp.kcue_region_src2 where ub is not null and dc is not null and k2 is not null and reg is not null
    ) x
    group by k
    having count(distinct reg) = 1
  ) t;

  -- 2-2) 같은 대학 + 같은 학과(모집단위), 지역이 하나일 때
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dept
  from (
    select ub || '|' || dc k, min(reg) reg
    from pg_temp.kcue_region_src2
    where ub is not null and dc is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2-3) 같은 대학 + 같은 학과, 올해 경쟁률 자료만 (지역이 하나일 때)
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dept_cy
  from (
    select ub || '|' || dc k, min(reg) reg
    from pg_temp.kcue_region_src2
    where cy and ub is not null and dc is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 사용자가 직접 정한 대학+학과 지역
  select coalesce(jsonb_object_agg(ub || '|' || dc, region), '{}'::jsonb) into v_reg_manual
  from kcue_private.univ_dept_region_manual;

  -- 1-2) 전문대학 목록 (이름이 정확히 같을 때만)
  select coalesce(jsonb_object_agg(name_key, region), '{}'::jsonb) into v_reg_college
  from kcue_private.college_list;

  -- 3) 기본표
  select coalesce(jsonb_object_agg(base, region), '{}'::jsonb) into v_reg_seed
  from kcue_private.univ_region_seed;

  -- 3-0) 전송 시트 대학명 그대로 표 (기본명 추정보다 우선)
  select coalesce(jsonb_object_agg(name_key, region), '{}'::jsonb) into v_reg_name
  from kcue_private.univ_region_exact;

  -- 전형유형: 같은 대학 기본명 + 같은 전형명(대 또는 세부유형)
  select coalesce(jsonb_object_agg(k, typ), '{}'::jsonb) into v_type_map
  from (
    select k, mode() within group (order by typ) typ
    from (
      select ub || '|' || k1 k, typ
        from pg_temp.kcue_region_src2 where ub is not null and k1 is not null and typ is not null
      union all
      select ub || '|' || k2 k, typ
        from pg_temp.kcue_region_src2 where ub is not null and k2 is not null and typ is not null
    ) x
    group by k
  ) t;

  -- 전형명 속 단어 → 시트에서 가장 많이 쓰인 전형유형 값
  select coalesce(jsonb_object_agg(kw, typ), '{}'::jsonb) into v_type_kw
  from (
    select distinct on (k.kw) k.kw, t.typ
    from (values ('교과'), ('종합'), ('논술'), ('실기')) k(kw)
    join (select typ, count(*) c from pg_temp.kcue_region_src2 where typ is not null group by typ) t
      on t.typ like '%' || k.kw || '%'
    order by k.kw, t.c desc
  ) t;

  -- '2027수시'에 없는 지원 (전송 기록만 있는 4년제, 전문대, 졸업생)
  select coalesce(jsonb_agg(
           jsonb_build_object(
             '학년',       '3',
             '반',         case when a.student_type = '졸업생'
                                then coalesce(a.grad_year::text, '') || '졸업'
                                else coalesce(a.class_no::text, '') end,
             '번호',       coalesce(a.student_no::text, ''),
             '이름',       a.name,
             '학교유형',   case when a.is_college then '전문대' else '일반대' end,
             '대학명',     a.univ_name,
             '지역',       coalesce(same_st.reg,
                                    -- 직접 지정 (학과 후보 중 하나라도 지정돼 있으면 사용)
                                    (select min(v_reg_manual ->> (kcue_private.univ_base(a.univ_name) || '|' || dm.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dm(k)
                                      where v_reg_manual ? (kcue_private.univ_base(a.univ_name) || '|' || dm.k)),
                                    v_reg_exact ->> kcue_private.clean_text(a.univ_name),
                                    -- '한양대학교ERICA캠퍼스' ↔ 경쟁률 자료 '한양대학교(ERICA)'
                                    v_reg_exact ->> regexp_replace(kcue_private.clean_text(a.univ_name), '캠퍼스$', ''),
                                    v_reg_college ->> kcue_private.college_key(a.univ_name),
                                    case when coalesce(a.label_dept, '') <> '' and coalesce(a.label_track, '') <> '' then
                                      v_reg_dtrk ->> (kcue_private.univ_base(a.univ_name) || '|' || kcue_private.dept_core(a.label_dept)
                                                      || '|' || kcue_private.clean_text(a.label_track)) end,
                                    -- 모집단위가 '논술우수자_경영학부', '학생부종합(…)-관광컨벤션학과' 처럼 전형명이 붙어 있어도
                                    -- 학과 부분만 떼어 맞춤. 맞은 후보들의 지역이 하나일 때만 사용. 올해 경쟁률 자료 먼저.
                                    (select min(v_reg_dept_cy ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dc(k)
                                      where v_reg_dept_cy ? (kcue_private.univ_base(a.univ_name) || '|' || dc.k)
                                     having count(distinct v_reg_dept_cy ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k)) = 1),
                                    (select min(v_reg_dept ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dc(k)
                                      where v_reg_dept ? (kcue_private.univ_base(a.univ_name) || '|' || dc.k)
                                     having count(distinct v_reg_dept ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k)) = 1),
                                    v_reg_name  ->> kcue_private.clean_text(a.univ_name),
                                    v_reg_base  ->> kcue_private.univ_base(a.univ_name),
                                    v_reg_seed  ->> kcue_private.univ_base(a.univ_name),
                                    ''),
             '모집시기',   coalesce(nullif(a.period, ''), '수시'),
             '전형유형',   coalesce(v_type_map ->> (kcue_private.univ_base(a.univ_name) || '|' || kcue_private.clean_text(a.label_track)),
                                    case when a.label_track like '%교과%' then v_type_kw ->> '교과'
                                         when a.label_track like '%종합%' then v_type_kw ->> '종합'
                                         when a.label_track like '%논술%' then v_type_kw ->> '논술'
                                         when a.label_track ~ '(실기|실적)' then v_type_kw ->> '실기' end,
                                    ''),
             '전형명(대)', coalesce(a.label_track, ''),
             '세부유형',   coalesce(a.label_track, ''),
             '모집단위',   coalesce(a.label_dept, ''),
             '평가단위명', coalesce(a.eval_unit, '')
           )
           || kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key))
           || jsonb_build_object('_student_type', a.student_type, '_origin', a.origin, '_app_key', a.app_key)
           order by a.student_type desc, a.grad_year, a.class_no, a.student_no, a.univ_name), '[]'::jsonb)
    into v_extra
  from kcue_private.applications a
  -- 0) 같은 학생이 '2027수시'에 적은 같은 대학 행 → 학과·전형이 가장 잘 맞는 행의 지역 (그 행들의 지역이 하나일 때만)
  left join lateral (
    select min(z.region) as reg
    from (
      select y.region, y.sc, max(y.sc) over () as best
      from (
        select s.region,
               case when coalesce(a.label_dept, '') <> ''
                     and kcue_private.dept_core(s.dept) = kcue_private.dept_core(a.label_dept) then 2 else 0 end
             + case when coalesce(a.label_track, '') <> ''
                     and kcue_private.clean_text(a.label_track) in (kcue_private.clean_text(s.track_big),
                                                                    kcue_private.clean_text(s.track_detail)) then 1 else 0 end as sc
        from kcue_private.applications s
        where a.student_type = '재학생'
          and s.year = p_year
          and s.susi_sig is not null
          and s.student_type = '재학생'
          and s.student_code = a.student_code
          and s.name_hash = a.name_hash
          and s.univ_base = a.univ_base
          and nullif(btrim(s.region), '') is not null
      ) y
    ) z
    where z.sc = z.best
    having count(distinct z.region) = 1
  ) same_st on true
  where a.year = p_year
    and a.origin in ('transfer', 'manual')   -- 10단계: 추가입력 지원 포함
    and a.susi_sig is null;

  -- 전송 기록에만 있는 4년제 수시 지원도 경쟁률 매칭 대상에 넣음
  --  (경쟁률 자료에 전문대·정시는 없음. 평가단위명이 '수시모집'처럼 학과가 없으면 미매칭으로 남음)
  create temp table if not exists kcue_cm_extra (app_key text, mkey text, o jsonb) on commit drop;
  truncate pg_temp.kcue_cm_extra;
  insert into pg_temp.kcue_cm_extra (app_key, o)
  select e ->> '_app_key',
         jsonb_build_object(
           '대학명',     e ->> '대학명',
           '지역',       e ->> '지역',
           '학교유형',   e ->> '학교유형',
           '전형명(대)', e ->> '전형명(대)',
           '세부유형',   e ->> '평가단위명',
           '모집단위',   e ->> '모집단위',
           '평가단위명', e ->> '평가단위명')
  from jsonb_array_elements(v_extra) e
  where e ->> '학교유형' = '일반대'
    and e ->> '모집시기' = '수시'
    and coalesce(e ->> '대학명', '') <> ''
    and coalesce(e ->> '_app_key', '') <> '';
  update pg_temp.kcue_cm_extra set mkey = kcue_private.comp_match_key(p_year, o);

  --  매칭은 한 번에 40초까지만. 남은 행이 있으면 '다시 계산 필요'를 다시 켜서 다음 1분 주기에 이어감
  --  (그동안 아직 매칭 안 된 행은 경쟁률 칸만 비어 있음)
  if not kcue_private.comp_match_fill(p_year, interval '40 seconds') then
    insert into kcue_private.settings (key, value, updated_at)
    values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  end if;

  with s as materialized (
    select r.row_no, r.o, kcue_private.comp_match_key(p_year, r.o) as mkey
    from kcue_private.sync_rows r
    where r.batch_id = v_batch and r.o is not null
  )
  select coalesce(jsonb_agg(
           kcue_private.strip_cedr(r.o)
           || coalesce(cm.res, '{}'::jsonb)
           || case when a.app_key is null then kcue_private.sheet_entered(r.o)
                   else kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key)) end
           || jsonb_build_object('_student_type', '재학생', '_origin', 'susi', '_app_key', coalesce(a.app_key, ''))
           order by r.row_no), '[]'::jsonb)
    into v_rows
  from s r
  left join lateral (
    select ap.app_key, ap.origin
    from kcue_private.applications ap
    where ap.year = p_year and ap.susi_row = r.row_no and ap.susi_sig is not null
    order by case when ap.origin = 'transfer' then 0 else 1 end
    limit 1
  ) a on true
  left join kcue_private.comp_match_cache cm on cm.mkey = r.mkey
  -- 허수(전송 기록 없는 담임 입력)라도 재외국민·외국인·특례 전형이거나 합불이 입력된 행은 실제 지원으로 보고 남김
  where not (v_hide_susi_only and coalesce(a.origin, '') = 'susi_only'
             and not kcue_private.keep_susi_only(r.o, a.app_key))
    -- 이름이나 대학명이 빈 행(지원 건으로 만들어지지 않은 빈 줄)은 통계에서 뺌
    and not (a.app_key is null
             and (coalesce(kcue_private.okey(r.o, '이름'), kcue_private.okey(r.o, '성명')) is null
                  or coalesce(kcue_private.okey(r.o, '대학명'), kcue_private.okey(r.o, '대학')) is null));

  -- 전송 기록 행에 매칭 결과 붙이기 (같은 순서 유지)
  select coalesce(jsonb_agg(t.e || coalesce(cm.res, '{}'::jsonb) order by t.ord), '[]'::jsonb)
    into v_extra
  from jsonb_array_elements(v_extra) with ordinality t(e, ord)
  left join pg_temp.kcue_cm_extra x on x.app_key = t.e ->> '_app_key'
  left join kcue_private.comp_match_cache cm on cm.mkey = x.mkey;

  return v_rows || v_extra;
end;
$$;

revoke execute on function kcue_private.build_stat_rows(text) from public, anon, authenticated;

commit;

-- 지원 건·통계 다시 계산 표시 (실제 계산은 1분마다 도는 자동 재계산이 함)
insert into kcue_private.settings (key, value, updated_at)
values ('apps:dirty', clock_timestamp()::text, clock_timestamp())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
insert into kcue_private.settings (key, value, updated_at)
values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

-- =====================================================================
-- [실행 후 확인] 1~2분 뒤
--   select year, audience, row_count, built_at from kcue_private.stat_cache where year = '2027' order by audience;
--   select kcue_private.results_updated_at('2027');   -- 합불 마지막 수정 시각
-- =====================================================================
