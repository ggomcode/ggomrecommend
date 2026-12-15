-- =====================================================================
-- KCUE 대입통계 Supabase · 5단계: 3월 1일 학년도 자동 전환 (대입 합불 입력)
-- ---------------------------------------------------------------------
-- 전제   : phase1 ~ phase4 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 규칙   : 한국 시간 3월 1일 0시에 다음 학년도로 넘어감
--          (2027년 2월 28일까지 2027 대입, 2027년 3월 1일부터 2028 대입 …)
-- 변경
--   1) 1분마다 도는 자동 재계산(rebuild_if_dirty)이 날짜를 보고 apps:year 를 앞으로만 옮김
--      · 시트 이름도 함께: 'YYYY수시', 'YYYY대입전형자료전송'
--      · 새 학년도 전송 시트가 아직 없으면 오류 없이 기다렸다가, 시트가 올라오면 자동 계산
--   2) 지원 건 키에 학년도를 붙임 (2028 부터. 2027 키는 그대로라 지금까지 입력한 결과 유지)
--      → 해가 바뀌어도 수험번호가 우연히 같은 지난해 지원 건의 입력 기록이 섞이지 않음
--   3) 지난 학년도(2027) 시트가 나중에 다시 동기화되면 그 학년도 지원 건도 함께 다시 계산
--   4) 통계: 앱으로 합불을 입력한 학년도는 지난 학년도가 되어도 입력 결과를 계속 반영
--   5) 보안 보강: 학생 저장·매칭 확인은 '올해 학년도' 지원 건만 허용
--      (3월에 같은 학번을 받은 새 3학년이 지난해 선배 지원 건에 접근하지 못하게)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 학년도 계산 · 시트 이름
-- ---------------------------------------------------------------------

-- 오늘(한국 시간) 기준 기본 학년도: 3월 이후면 내년 대입, 최소 2027
create or replace function kcue_private.auto_apps_year()
returns text language sql stable set search_path = '' as $$
  select greatest(
           2027,
           extract(year from (now() at time zone 'Asia/Seoul'))::int
           + case when extract(month from (now() at time zone 'Asia/Seoul')) >= 3 then 1 else 0 end
         )::text;
$$;

-- 학년도별 시트 이름 (올해 학년도는 settings 값을 우선 사용)
create or replace function kcue_private.apps_sheet_name(p_year text, p_kind text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_year = (select value from kcue_private.settings where key = 'apps:year')
      then coalesce(
             (select value from kcue_private.settings
               where key = case when p_kind = 'transfer' then 'apps:transfer_sheet' else 'apps:susi_sheet' end),
             p_year || case when p_kind = 'transfer' then '대입전형자료전송' else '수시' end)
    else p_year || case when p_kind = 'transfer' then '대입전형자료전송' else '수시' end
  end;
$$;

-- 날짜가 지났으면 apps:year 를 앞으로 옮김 (뒤로는 절대 옮기지 않음). 옮겼으면 true
create or replace function kcue_private.roll_apps_year()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_cur  text;
  v_auto text := kcue_private.auto_apps_year();
begin
  select value into v_cur from kcue_private.settings where key = 'apps:year';
  if v_cur is not null and v_cur ~ '^[0-9]{4}$' and v_cur::int >= v_auto::int then
    return false;
  end if;

  insert into kcue_private.settings (key, value, updated_at) values
    ('apps:year',           v_auto,                       now()),
    ('apps:transfer_sheet', v_auto || '대입전형자료전송', now()),
    ('apps:susi_sheet',     v_auto || '수시',             now()),
    ('apps:dirty',          now()::text,                  now()),
    ('stat:dirty',          now()::text,                  now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

  insert into kcue_private.audit_log (action, detail)
  values ('apps_year_roll', jsonb_build_object('from', v_cur, 'to', v_auto));
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. 지원 건 재계산: 학년도를 인자로 받는 형태 (phase2 정의 + 학년도별 시트·키)
-- ---------------------------------------------------------------------
create or replace function kcue_private.rebuild_applications_for(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year text; v_tr_name text; v_su_name text;
  v_tr record; v_su record;
  h jsonb;
  t_type int; t_grad int; t_class int; t_num int; t_name int; t_univ int; t_period int; t_eval int; t_exam int;
  t_req int; t_proc int; t_p int; t_s1 int; t_fin int; t_fr int; t_wt int; t_reg int;
  s_class int; s_num int; s_name int; s_stype int; s_region int; s_univ int; s_period int; s_ttype int;
  s_tbig int; s_tdet int; s_dept int; s_s1 int; s_fin int; s_fr int; s_wt int; s_reg int;
  pr record; o record; rec record;
  v_old jsonb; v_changed jsonb;
  v_stats jsonb;
  v_kp text;   -- 지원 건 키 앞머리 (2027 은 기존 키 그대로, 2028~ 은 '2028:' 처럼 학년도를 붙여 해마다 겹치지 않게)
begin
  perform pg_advisory_xact_lock(hashtext('kcue_apps_rebuild'));
  drop table if exists _tr, _su, _pair;

  if p_year is null or p_year !~ '^[0-9]{4}$' then
    raise exception 'invalid year';
  end if;
  v_year := p_year;
  v_kp   := case when v_year = '2027' then '' else v_year || ':' end;
  v_tr_name := kcue_private.apps_sheet_name(v_year, 'transfer');
  v_su_name := kcue_private.apps_sheet_name(v_year, 'susi');

  select b.id, b.header into v_tr
  from kcue_private.sheet_current sc join kcue_private.sync_batches b on b.id = sc.batch_id
  where sc.sheet_name = v_tr_name;
  if v_tr.id is null then
    raise exception '전송 시트(%)가 아직 동기화되지 않았습니다', v_tr_name;
  end if;

  select b.id, b.header into v_su
  from kcue_private.sheet_current sc join kcue_private.sync_batches b on b.id = sc.batch_id
  where sc.sheet_name = v_su_name;

  -- 전송 시트 열 위치
  h := v_tr.header;
  t_type  := kcue_private.col_idx(h, array['지원자']);
  t_grad  := kcue_private.col_idx(h, array['졸업학년도']);
  t_class := kcue_private.col_idx(h, array['반']);
  t_num   := kcue_private.col_idx(h, array['번호']);
  t_name  := kcue_private.col_idx(h, array['성명', '이름']);
  t_univ  := kcue_private.col_idx(h, array['대학', '대학명']);
  t_period:= kcue_private.col_idx(h, array['모집시기']);
  t_eval  := kcue_private.col_idx(h, array['평가단위명']);
  t_exam  := kcue_private.col_idx(h, array['수험번호']);
  t_req   := kcue_private.col_idx(h, array['요청구분']);
  t_proc  := kcue_private.col_idx(h, array['최종처리일시']);
  t_p     := kcue_private.col_idx(h, array['전문대1전공대2']);
  t_s1    := kcue_private.col_idx(h, array['1단계']);
  t_fin   := kcue_private.col_idx(h, array['최종단계']);
  t_fr    := kcue_private.col_idx(h, array['불합격사유']);
  t_wt    := kcue_private.col_idx(h, array['최초후보순위']);
  t_reg   := kcue_private.col_idx(h, array['등록여부']);
  if t_type is null or t_class is null or t_num is null or t_name is null or t_univ is null
     or t_eval is null or t_exam is null or t_req is null then
    raise exception '전송 시트 필수 열(지원자/반/번호/성명/대학/평가단위명/수험번호/요청구분)을 찾지 못했습니다';
  end if;

  -- ---- 전송 시트 최초요청 행 ----
  create temp table _tr on commit drop as
  select
    r.row_no,
    kcue_private.cell(v.a, t_type)                         as stype,
    kcue_private.to_int(kcue_private.cell(v.a, t_grad))    as grad_year,
    kcue_private.to_int(kcue_private.cell(v.a, t_class))   as class_no,
    kcue_private.to_int(kcue_private.cell(v.a, t_num))     as student_no,
    kcue_private.cell(v.a, t_name)                         as name,
    kcue_private.cell(v.a, t_univ)                         as univ,
    kcue_private.cell(v.a, t_period)                       as period,
    kcue_private.cell(v.a, t_eval)                         as eval_unit,
    kcue_private.cell(v.a, t_exam)                         as exam_no,
    kcue_private.cell(v.a, t_proc)                         as processed_at,
    kcue_private.cell(v.a, t_p)                            as p,
    jsonb_strip_nulls(jsonb_build_object(
      'stage1',      nullif(kcue_private.cell(v.a, t_s1), ''),
      'final',       nullif(kcue_private.cell(v.a, t_fin), ''),
      'fail_reason', nullif(kcue_private.cell(v.a, t_fr), ''),
      'wait_type',   nullif(kcue_private.cell(v.a, t_wt), ''),
      'wait_rank',   nullif(kcue_private.cell(v.a, t_wt + 1), ''),
      'register',    nullif(kcue_private.cell(v.a, t_reg), '')
    )) as sheet_vals
  from kcue_private.sync_rows r
  cross join lateral (select coalesce(r.d, r.c) as a) v
  where r.batch_id = v_tr.id
    and kcue_private.cell(v.a, t_req) = '최초요청'
    and kcue_private.cell(v.a, t_name) <> '';

  alter table _tr add column rid serial;
  alter table _tr add column name_norm text;
  alter table _tr add column student_code text;
  alter table _tr add column gkey text;
  alter table _tr add column ubase text;
  alter table _tr add column app_key text;
  alter table _tr add column p_track text;
  alter table _tr add column p_dept text;
  alter table _tr add column matched_sid integer;
  alter table _tr add column status text;
  alter table _tr add column score numeric;

  update _tr set
    name_norm    = regexp_replace(name, '\s+', '', 'g'),
    student_code = case when stype = '졸업생'
                        then coalesce(grad_year::text, '') || '3' || lpad(coalesce(class_no, 0)::text, 2, '0') || lpad(coalesce(student_no, 0)::text, 2, '0')
                        else '3' || lpad(coalesce(class_no, 0)::text, 2, '0') || lpad(coalesce(student_no, 0)::text, 2, '0') end,
    ubase        = kcue_private.univ_base(univ),
    p_track      = (kcue_private.parse_eval_unit(eval_unit)).track,
    p_dept       = (kcue_private.parse_eval_unit(eval_unit)).dept;

  update _tr set gkey = stype || '|' || student_code || '|' || name_norm;
  create index on _tr (gkey, ubase);
  create index on _tr (rid);

  update _tr t set app_key = x.k
  from (
    select rid,
           case when exam_no <> '' then v_kp || 'K:' || univ || '|' || exam_no
                else v_kp || 'N:' || md5(gkey || '|' || univ || '|' || eval_unit) || ':' ||
                     row_number() over (partition by gkey, univ, eval_unit order by processed_at, row_no)
           end as k
    from _tr
  ) x
  where t.rid = x.rid;

  -- 혹시 같은 키가 생기면(시트 이상) 뒤쪽 행에 순번을 붙여 분리
  update _tr t set app_key = t.app_key || '#' || x.rn
  from (select rid, row_number() over (partition by app_key order by row_no) rn from _tr) x
  where t.rid = x.rid and x.rn > 1;

  -- ---- '2027수시' 행 ----
  create temp table _su (
    sid serial, row_no integer, class_no integer, student_no integer, name text, name_norm text,
    student_code text, gkey text, univ text, ubase text, school_type text, region text, period text,
    track_type text, track_big text, track_detail text, dept text, sig text, sheet_vals jsonb, taken boolean default false
  ) on commit drop;

  if v_su.id is not null then
    h := v_su.header;
    s_class := kcue_private.col_idx(h, array['반']);
    s_num   := kcue_private.col_idx(h, array['번호']);
    s_name  := kcue_private.col_idx(h, array['이름', '성명']);
    s_stype := kcue_private.col_idx(h, array['학교유형']);
    s_region:= kcue_private.col_idx(h, array['지역']);
    s_univ  := kcue_private.col_idx(h, array['대학명', '대학']);
    s_period:= kcue_private.col_idx(h, array['모집시기']);
    s_ttype := kcue_private.col_idx(h, array['전형유형']);
    s_tbig  := kcue_private.col_idx(h, array['전형명(대)']);
    s_tdet  := kcue_private.col_idx(h, array['세부유형']);
    s_dept  := kcue_private.col_idx(h, array['모집단위']);
    s_s1    := kcue_private.col_idx(h, array['1단계']);
    s_fin   := kcue_private.col_idx(h, array['최종단계']);
    s_fr    := kcue_private.col_idx(h, array['불합격사유']);
    s_wt    := kcue_private.col_idx(h, array['최초후보순위']);
    s_reg   := kcue_private.col_idx(h, array['등록여부']);

    if s_class is not null and s_num is not null and s_name is not null and s_univ is not null then
      insert into _su (row_no, class_no, student_no, name, univ, school_type, region, period,
                       track_type, track_big, track_detail, dept, sheet_vals)
      select r.row_no,
             kcue_private.to_int(kcue_private.cell(r.c, s_class)),
             kcue_private.to_int(kcue_private.cell(r.c, s_num)),
             kcue_private.cell(r.c, s_name),
             kcue_private.cell(r.c, s_univ),
             kcue_private.cell(r.c, s_stype),
             kcue_private.cell(r.c, s_region),
             kcue_private.cell(r.c, s_period),
             kcue_private.cell(r.c, s_ttype),
             kcue_private.cell(r.c, s_tbig),
             kcue_private.cell(r.c, s_tdet),
             kcue_private.cell(r.c, s_dept),
             jsonb_strip_nulls(jsonb_build_object(
               'stage1',      nullif(kcue_private.cell(r.c, s_s1), ''),
               'final',       nullif(kcue_private.cell(r.c, s_fin), ''),
               'fail_reason', nullif(kcue_private.cell(r.c, s_fr), ''),
               'wait_type',   nullif(kcue_private.cell(r.c, s_wt), ''),
               'wait_rank',   nullif(kcue_private.cell(r.c, s_wt + 1), ''),
               'register',    nullif(kcue_private.cell(r.c, s_reg), '')
             ))
      from kcue_private.sync_rows r
      where r.batch_id = v_su.id
        and kcue_private.cell(r.c, s_name) <> ''
        and kcue_private.cell(r.c, s_univ) <> '';

      update _su set
        name_norm    = regexp_replace(name, '\s+', '', 'g'),
        student_code = '3' || lpad(coalesce(class_no, 0)::text, 2, '0') || lpad(coalesce(student_no, 0)::text, 2, '0'),
        ubase        = kcue_private.univ_base(univ);
      update _su set gkey = '재학생|' || student_code || '|' || name_norm;
      create index on _su (gkey, ubase);
      update _su s set sig = x.sig
      from (
        select sid,
               md5(concat_ws('|', gkey, univ, track_big, track_detail, dept)) || ':' ||
               row_number() over (partition by gkey, univ, track_big, track_detail, dept order by row_no) as sig
        from _su
      ) x
      where s.sid = x.sid;
    end if;
  end if;

  -- ---- 1) 수동 매칭 우선 적용 ----
  for o in
    select ov.app_key, ov.susi_sig, ov.source
    from kcue_private.app_match_overrides ov
    join _tr t on t.app_key = ov.app_key
    order by ov.set_at
  loop
    if o.susi_sig is null then
      update _tr set matched_sid = -1, status = case when o.source = 'student' then 'student' else 'manual' end
       where app_key = o.app_key and matched_sid is null;
    else
      update _tr t set matched_sid = s.sid,
                       status = case when o.source = 'student' then 'student' else 'manual' end,
                       score = 1
      from _su s
      where t.app_key = o.app_key and t.matched_sid is null
        and s.sig = o.susi_sig and s.gkey = t.gkey and not s.taken;
      update _su s set taken = true
      from _tr t where t.app_key = o.app_key and t.matched_sid = s.sid;
    end if;
  end loop;

  -- ---- 2) 자동 매칭 (같은 학생·같은 대학 안에서 점수 높은 순 1:1) ----
  create temp table _pair on commit drop as
  select t.rid, s.sid,
         case when t.p_dept <> ''
              then 0.75 * kcue_private.dice(kcue_private.dept_core(t.p_dept), kcue_private.dept_core(s.dept))
                 + 0.25 * kcue_private.track_sim(t.eval_unit, s.track_big || ' ' || s.track_detail)
              else kcue_private.track_sim(t.eval_unit, s.track_big || ' ' || s.track_detail)
         end as score,
         case when t.p_dept <> ''
              then kcue_private.dice(kcue_private.dept_core(t.p_dept), kcue_private.dept_core(s.dept))
         end as dept_score
  from _tr t
  join _su s on s.gkey = t.gkey and s.ubase = t.ubase
  where t.matched_sid is null and not s.taken;

  create index on _pair (rid);

  for pr in select * from _pair order by score desc, rid, sid loop
    if exists (select 1 from _tr where rid = pr.rid and matched_sid is not null) then continue; end if;
    if exists (select 1 from _su where sid = pr.sid and taken) then continue; end if;
    update _tr set matched_sid = pr.sid, score = pr.score where rid = pr.rid;
    update _su set taken = true where sid = pr.sid;
  end loop;

  -- 상태 판정
  update _tr t set status = case
      when t.stype = '졸업생' then 'graduate'
      when t.matched_sid is null then 'transfer_only'
      when (select count(*) from _tr t2 where t2.gkey = t.gkey and t2.ubase = t.ubase) = 1
       and (select count(*) from _su s2 where s2.gkey = t.gkey and s2.ubase = t.ubase) = 1
        then case when t.p_dept <> '' and coalesce((select dept_score from _pair pp where pp.rid = t.rid and pp.sid = t.matched_sid), 1) < 0.5
                  then 'check' else 'auto' end
      when t.score >= 0.5
       and t.score - coalesce((select max(pp.score) from _pair pp where pp.rid = t.rid and pp.sid <> t.matched_sid), 0) >= 0.15
        then 'auto'
      else 'ambiguous'
    end
  where t.status is null;

  -- ---- 3) applications 재작성 ----
  delete from kcue_private.applications where year = v_year;

  insert into kcue_private.applications (
    app_key, year, origin, student_type, grad_year, class_no, student_no, name, name_hash, student_code,
    univ_name, univ_base, period, eval_unit, exam_no, processed_at, is_college, college_kind, transfer_row,
    susi_sig, susi_row, school_type, region, track_big, track_detail, track_type, dept,
    match_status, match_score, label_track, label_dept)
  select
    t.app_key, v_year, 'transfer', t.stype, t.grad_year, t.class_no, t.student_no, t.name,
    encode(extensions.digest(btrim(t.name), 'sha256'), 'hex'), t.student_code,
    t.univ, t.ubase, t.period, t.eval_unit, t.exam_no, t.processed_at,
    (t.p <> ''), nullif(t.p, ''), t.row_no,
    s.sig, s.row_no, s.school_type, s.region, s.track_big, s.track_detail, s.track_type, s.dept,
    t.status, t.score,
    case
      when s.sid is not null and t.status in ('auto', 'manual', 'student') then coalesce(nullif(s.track_detail, ''), s.track_big)
      when t.p_dept <> '' then t.p_track
      else t.eval_unit
    end,
    case
      when t.p_dept <> '' then t.p_dept
      when s.sid is not null and t.status in ('auto', 'manual', 'student') then s.dept
      else ''
    end
  from _tr t
  left join _su s on s.sid = t.matched_sid;

  -- '2027수시'에만 있는 건
  insert into kcue_private.applications (
    app_key, year, origin, student_type, class_no, student_no, name, name_hash, student_code,
    univ_name, univ_base, period, is_college, susi_sig, susi_row, school_type, region,
    track_big, track_detail, track_type, dept, match_status, label_track, label_dept)
  select
    v_kp || 'S:' || s.sig, v_year, 'susi_only', '재학생', s.class_no, s.student_no, s.name,
    encode(extensions.digest(btrim(s.name), 'sha256'), 'hex'), s.student_code,
    s.univ, s.ubase, s.period, (s.school_type = '전문대'), s.sig, s.row_no, s.school_type, s.region,
    s.track_big, s.track_detail, s.track_type, s.dept, 'susi_only',
    coalesce(nullif(s.track_detail, ''), s.track_big), s.dept
  from _su s
  where not s.taken
  on conflict (app_key) do nothing;

  -- ---- 4) 시트 합불 값 변경 감지 → 입력 이력 기록 ----
  for rec in
    select a.app_key, 'sheet_susi'::text as src, s.sheet_vals as vals
    from kcue_private.applications a join _su s on s.sig = a.susi_sig
    where a.year = v_year
    union all
    select t.app_key, 'sheet_transfer', t.sheet_vals
    from _tr t
  loop
    select so.vals into v_old from kcue_private.sheet_observed so where so.app_key = rec.app_key and so.source = rec.src;
    select coalesce(jsonb_object_agg(k, rec.vals -> k), '{}'::jsonb) into v_changed
    from jsonb_object_keys(rec.vals) k
    where v_old is null or (v_old -> k) is distinct from (rec.vals -> k);

    if v_changed <> '{}'::jsonb then
      insert into kcue_private.result_entries (app_key, source, actor_label, vals)
      values (rec.app_key, rec.src,
              case when rec.src = 'sheet_susi' then '담임(대교협 입력)' else '관리자(전송 시트)' end,
              v_changed);
    end if;

    insert into kcue_private.sheet_observed (app_key, source, vals, observed_at)
    values (rec.app_key, rec.src, rec.vals, now())
    on conflict (app_key, source) do update set vals = excluded.vals, observed_at = excluded.observed_at;
  end loop;

  insert into kcue_private.settings (key, value, updated_at) values ('apps:last_built', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  select jsonb_build_object(
           'total', count(*),
           'by_status', (select jsonb_object_agg(match_status, n) from (select match_status, count(*) n from kcue_private.applications where year = v_year group by 1) x),
           'college', count(*) filter (where is_college),
           'graduate', count(*) filter (where student_type = '졸업생'))
    into v_stats
  from kcue_private.applications where year = v_year;

  insert into kcue_private.audit_log (action, detail) values ('apps_rebuild', v_stats);
  return v_stats;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 통계 행: 앱을 쓴 학년도는 지난 학년도가 되어도 앱 입력 결과 반영 (phase3b 정의 + 조건 1줄)
-- ---------------------------------------------------------------------
create or replace function kcue_private.build_stat_rows(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apps_year text;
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
           || jsonb_build_object('_student_type', a.student_type, '_origin', 'transfer', '_app_key', a.app_key)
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
    and a.origin = 'transfer'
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
    select ap.app_key
    from kcue_private.applications ap
    where ap.year = p_year and ap.susi_row = r.row_no and ap.susi_sig is not null
    order by case when ap.origin = 'transfer' then 0 else 1 end
    limit 1
  ) a on true
  left join kcue_private.comp_match_cache cm on cm.mkey = r.mkey;

  -- 전송 기록 행에 매칭 결과 붙이기 (같은 순서 유지)
  select coalesce(jsonb_agg(t.e || coalesce(cm.res, '{}'::jsonb) order by t.ord), '[]'::jsonb)
    into v_extra
  from jsonb_array_elements(v_extra) with ordinality t(e, ord)
  left join pg_temp.kcue_cm_extra x on x.app_key = t.e ->> '_app_key'
  left join kcue_private.comp_match_cache cm on cm.mkey = x.mkey;

  return v_rows || v_extra;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 재계산 진입점
-- ---------------------------------------------------------------------

-- 기존 이름 유지 (관리자 '지금 재계산' 버튼 kcue_staff_rebuild 가 호출): 올해 학년도만
create or replace function kcue_private.rebuild_applications()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_year text;
begin
  perform kcue_private.roll_apps_year();
  select value into v_year from kcue_private.settings where key = 'apps:year';
  return kcue_private.rebuild_applications_for(v_year);
end;
$$;

-- 1분마다 (cron: kcue_apps_rebuild, kcue_stat_rebuild 에서 호출)
--  · 날짜가 3월 1일을 지났으면 학년도 전환
--  · 시트가 바뀌었으면 올해 + 지난 학년도(앱을 썼던 해) 지원 건 재계산
--  · 새 학년도 전송 시트가 아직 없으면 오류 없이 건너뜀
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
    end if;
  end loop;

  -- 계산할 시트가 없어도 '처리함' 표시 (1분마다 같은 일을 반복하지 않게)
  insert into kcue_private.settings (key, value, updated_at) values ('apps:last_built', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  perform kcue_private.refresh_stage1_tracks();
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 보안 보강: 학년도 경계
-- ---------------------------------------------------------------------

-- 매칭 후보는 같은 학년도 안에서만
create or replace function kcue_private.set_match(p_app_key text, p_sig text, p_source text, p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a record;
begin
  select * into a from kcue_private.applications where app_key = p_app_key and origin = 'transfer';
  if a.app_key is null then raise exception 'application not found'; end if;

  if p_sig is not null and not exists (
    select 1 from kcue_private.applications c
    where c.year = a.year
      and c.student_code = a.student_code and c.name_hash = a.name_hash
      and c.univ_base = a.univ_base and c.susi_sig = p_sig
  ) then
    raise exception '선택한 모집단위가 이 지원 건의 후보가 아닙니다';
  end if;

  insert into kcue_private.app_match_overrides (app_key, susi_sig, source, actor, set_at)
  values (p_app_key, p_sig, p_source, p_actor, now())
  on conflict (app_key) do update set susi_sig = excluded.susi_sig, source = excluded.source,
                                      actor = excluded.actor, set_at = excluded.set_at;

  insert into kcue_private.settings (key, value, updated_at) values ('apps:dirty', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;

-- 학생: 올해 학년도 본인 지원 건만
create or replace function public.kcue_student_confirm_match(p_token text, p_app_key text, p_sig text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from kcue_private.student_from_session(p_token);
  if not exists (
    select 1 from kcue_private.applications a
    where a.app_key = p_app_key
      and a.year = (select value from kcue_private.settings where key = 'apps:year')
      and a.student_code = s.student_code and a.student_type = '재학생'
      and (s.name_hash is null or a.name_hash = s.name_hash)
  ) then
    raise exception '본인 지원 건이 아닙니다' using errcode = '42501';
  end if;
  perform kcue_private.set_match(p_app_key, p_sig, 'student', s.student_code);
  return jsonb_build_object('status', 'saved');
end;
$$;

create or replace function public.kcue_student_submit_result(p_token text, p_app_key text, p_vals jsonb, p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from kcue_private.student_from_session(p_token);
  if not exists (
    select 1 from kcue_private.applications a
    where a.app_key = p_app_key
      and a.year = (select value from kcue_private.settings where key = 'apps:year')
      and a.student_code = s.student_code and a.student_type = '재학생'
      and (s.name_hash is null or a.name_hash = s.name_hash)
  ) then
    raise exception '본인 지원 건이 아닙니다' using errcode = '42501';
  end if;
  return kcue_private.save_result(p_app_key, p_vals, p_confirm, 'student', '학생 본인', s.student_code);
end;
$$;

-- 지원 건 목록 (phase4 정의 + 매칭 후보는 같은 학년도 안에서만)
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
                 where a2.year = a.year
                   and a2.student_code = a.student_code and a2.name_hash = a.name_hash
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

-- ---------------------------------------------------------------------
-- 6. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.auto_apps_year()                               from public, anon, authenticated;
revoke execute on function kcue_private.apps_sheet_name(text, text)                    from public, anon, authenticated;
revoke execute on function kcue_private.roll_apps_year()                               from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_applications_for(text)                 from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_applications()                         from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_if_dirty()                             from public, anon, authenticated;
revoke execute on function kcue_private.build_stat_rows(text)                          from public, anon, authenticated;
revoke execute on function kcue_private.set_match(text, text, text, text)              from public, anon, authenticated;
revoke execute on function kcue_private.app_list(text, text, text)                     from public, anon, authenticated;
revoke execute on function public.kcue_student_confirm_match(text, text, text)            from public, anon, authenticated;
revoke execute on function public.kcue_student_submit_result(text, text, jsonb, boolean)  from public, anon, authenticated;
grant  execute on function public.kcue_student_confirm_match(text, text, text)            to anon, authenticated;
grant  execute on function public.kcue_student_submit_result(text, text, jsonb, boolean)  to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 후 확인]
-- (1) 지금 기준 학년도 (2027년 2월까지 2027, 3월 1일부터 2028)
--     select kcue_private.auto_apps_year(), (select value from kcue_private.settings where key = 'apps:year');
-- (2) 전환 기록 (3월 1일 이후)
--     select at, detail from kcue_private.audit_log where action = 'apps_year_roll' order by at desc;
-- =====================================================================
