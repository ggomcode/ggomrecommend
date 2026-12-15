-- =====================================================================
-- KCUE 대입통계 Supabase · 2단계: 지원 건 매칭 + 합불 입력
-- ---------------------------------------------------------------------
-- 전제   : kcue_supabase_phase1.sql 실행 완료, 원본 시트 동기화 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 기존 영향: 없음 (kcue_private 스키마와 kcue_* 함수만 추가)
--
-- [핵심 규칙]
--  - 지원 건의 기준은 '2027대입전형자료전송' 시트의 최초요청 행. 식별자는 K열 수험번호.
--    (수험번호가 없는 행은 학생+대학+평가단위명+순번으로 식별)
--  - '2027수시'(담임 입력)와는 같은 학생·같은 대학 안에서 모집단위/전형 유사도로 짝을 짓고,
--    모호한 건은 학생(또는 교사)이 직접 확인한 결과를 수험번호 기준으로 저장해 우선 적용.
--  - '2027수시'에만 있는 건도 '담임 입력·전송기록 없음'으로 목록에 포함.
--  - P열(전문대1전공대2)에 값이 있으면 전문대, 비어 있으면 4년제.
--  - 합불(V~AA)은 항목별로 "가장 나중에 입력된 값"이 유효. 모든 입력은 이력으로 보존.
--    시트(담임/관리자)의 값은 동기화 때 바뀐 항목만 그 시각의 입력으로 기록(빈 칸은 무시).
--  - 이미 입력된 건을 다시 입력하면 서버가 기존 값을 돌려주며 확인을 요구(확인 없이 덮어쓰기 불가).
--
-- [보안]
--  - 학생: 학번 + 전화번호 전체를 서버에서 SHA-256 으로 대조(끝 4자리 로그인 불가),
--          15분에 5회 실패 시 잠금, 12시간짜리 세션 토큰(해시만 저장)으로만 접근.
--          본인 학번 + 이름 해시가 일치하는 지원 건만 조회·입력 가능.
--  - 교사/관리자: kcue_private.staff 허용 목록 계정만.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. 설정
-- ---------------------------------------------------------------------
insert into kcue_private.settings (key, value) values
  ('apps:year',           '2027'),
  ('apps:transfer_sheet', '2027대입전형자료전송'),
  ('apps:susi_sheet',     '2027수시'),
  ('apps:result_options', '{"stage1":["","합격","불합격"],"final":["","합격","충원합격","불합격"],"fail_reason":["","불합격","1단계 불합격","미응시"],"wait_type":["","후보순위없음","직접입력"],"register":["","Y"]}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------

-- 지원 건 (동기화 후 재계산되는 파생 테이블)
create table if not exists kcue_private.applications (
  app_key       text primary key,
  year          text not null,
  origin        text not null check (origin in ('transfer', 'susi_only')),
  student_type  text not null,               -- 재학생 / 졸업생
  grad_year     integer,
  class_no      integer,
  student_no    integer,
  name          text not null,
  name_hash     text not null,
  student_code  text not null,               -- 재학생 5자리 / 졸업생 9자리(졸업학년도+학번)
  univ_name     text not null,
  univ_base     text not null,
  period        text,
  eval_unit     text,                        -- J열 평가단위명 원문
  exam_no       text,                        -- K열 수험번호
  processed_at  text,
  is_college    boolean not null default false,
  college_kind  text,                        -- P열 원값(1 전문대, 2 전공대)
  transfer_row  integer,
  susi_sig      text,                        -- 짝지어진 '2027수시' 행 식별자
  susi_row      integer,
  school_type   text,
  region        text,
  track_big     text,
  track_detail  text,
  track_type    text,
  dept          text,
  match_status  text not null,               -- auto / check / ambiguous / manual / student / transfer_only / susi_only / graduate
  match_score   numeric,
  label_track   text,
  label_dept    text,
  rebuilt_at    timestamptz not null default now()
);
create index if not exists idx_kcue_apps_student on kcue_private.applications (student_code, name_hash);
create index if not exists idx_kcue_apps_status  on kcue_private.applications (match_status);

-- 수동 매칭 (학생/교사가 확인한 짝) — 재계산해도 유지
create table if not exists kcue_private.app_match_overrides (
  app_key    text primary key,
  susi_sig   text,                           -- null = '2027수시'에 해당 건 없음
  source     text not null check (source in ('student', 'staff')),
  actor      text,
  set_at     timestamptz not null default now()
);

-- 합불 입력 이력 (추가만 함)
create table if not exists kcue_private.result_entries (
  id          bigint generated always as identity primary key,
  app_key     text not null,
  source      text not null check (source in ('student', 'staff', 'sheet_susi', 'sheet_transfer')),
  actor_label text,
  actor_id    text,
  vals        jsonb not null check (jsonb_typeof(vals) = 'object'),
  at          timestamptz not null default now()
);
create index if not exists idx_kcue_result_entries_app on kcue_private.result_entries (app_key, at desc, id desc);

-- 시트에서 마지막으로 관측한 합불 값 (변경 감지용)
create table if not exists kcue_private.sheet_observed (
  app_key     text not null,
  source      text not null,
  vals        jsonb not null,
  observed_at timestamptz not null default now(),
  primary key (app_key, source)
);

-- 학생 세션
create table if not exists kcue_private.student_sessions (
  token_hash   text primary key,
  student_code text not null,
  name_hash    text,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_used_at timestamptz
);
create index if not exists idx_kcue_student_sessions_exp on kcue_private.student_sessions (expires_at);

-- 학생 로그인 시도 (무차별 대입 차단)
create table if not exists kcue_private.login_attempts (
  id           bigint generated always as identity primary key,
  student_code text not null,
  ok           boolean not null,
  at           timestamptz not null default now()
);
create index if not exists idx_kcue_login_attempts on kcue_private.login_attempts (student_code, at desc);

revoke all on all tables    in schema kcue_private from public, anon, authenticated;
revoke all on all sequences in schema kcue_private from public, anon, authenticated;
alter table kcue_private.applications        enable row level security;
alter table kcue_private.app_match_overrides enable row level security;
alter table kcue_private.result_entries      enable row level security;
alter table kcue_private.sheet_observed      enable row level security;
alter table kcue_private.student_sessions    enable row level security;
alter table kcue_private.login_attempts      enable row level security;

-- ---------------------------------------------------------------------
-- 2. 문자열·매칭 도우미
-- ---------------------------------------------------------------------

create or replace function kcue_private.col_idx(p_header jsonb, p_names text[])
returns integer language sql immutable set search_path = '' as $$
  select (x.ord - 1)::integer
  from jsonb_array_elements(p_header) with ordinality x(v, ord)
  where regexp_replace(coalesce(x.v #>> '{}', ''), '\s+', '', 'g') = any (p_names)
  order by x.ord
  limit 1;
$$;

create or replace function kcue_private.cell(p_arr jsonb, p_idx integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_arr is null or p_idx is null then '' else btrim(coalesce(p_arr ->> p_idx, '')) end;
$$;

create or replace function kcue_private.to_int(p text)
returns integer language sql immutable set search_path = '' as $$
  select case when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') ~ '^[0-9]{1,6}$'
              then regexp_replace(p, '[^0-9]', '', 'g')::integer end;
$$;

create or replace function kcue_private.clean_text(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(regexp_replace(coalesce(p, ''), '\s+', '', 'g'), '[][(){}·ㆍ・,._/~-]', '', 'g'));
$$;

create or replace function kcue_private.dept_core(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(kcue_private.clean_text(p), '(학과|학부|전공|과)$', '');
$$;

-- 대학명 → 비교용 기본형 (캠퍼스·괄호·국립 표기 제거)
create or replace function kcue_private.univ_base(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  s text := regexp_replace(coalesce(p, ''), '\s+', '', 'g');
  m text;
begin
  s := regexp_replace(s, '\(.*?\)', '', 'g');
  s := regexp_replace(s, '-.*$', '');
  m := substring(s from '^(.*?대학교)');
  if m is null then m := substring(s from '^(.*?대학)'); end if;
  if m is not null then s := m; end if;
  s := regexp_replace(s, '^국립', '');
  s := regexp_replace(s, '(대학교|대학)$', '');
  return s;
end;
$$;

-- 2글자 조각 기반 유사도 (0~1)
create or replace function kcue_private.dice(a text, b text)
returns numeric language sql immutable set search_path = '' as $$
  with ga as (select distinct substr(a, i, 2) g from generate_series(1, greatest(char_length(coalesce(a, '')) - 1, 0)) i),
       gb as (select distinct substr(b, i, 2) g from generate_series(1, greatest(char_length(coalesce(b, '')) - 1, 0)) i)
  select case
    when coalesce(a, '') = '' or coalesce(b, '') = '' then 0
    when a = b then 1
    when position(a in b) > 0 or position(b in a) > 0 then 0.9
    else coalesce(2.0 * (select count(*) from ga join gb using (g))
                  / nullif((select count(*) from ga) + (select count(*) from gb), 0), 0)
  end;
$$;

create or replace function kcue_private.track_feats(p text)
returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when p ~ '(학종|종합|서류|잠재|인재|바람개비|활동|탐구)' then '종합' end,
    case when p ~ '(교과|학생부우수|추천|지역균형|지균)' then '교과' end,
    case when p ~ '논술' then '논술' end,
    case when p ~ '(실기|실적|예능|체육|특기)' then '실기' end,
    case when p ~ '면접' then '면접' end,
    case when p ~ '서류' then '서류' end,
    case when p ~ '농어촌' then '농어촌' end,
    case when p ~ '(기회균형|기균|고른기회|사회배려|기초생활|차상위|보훈|사배)' then '기회' end,
    case when p ~ '(지역균형|지균|학교장|고교추천|추천형)' then '지균' end,
    case when p ~ '(만학도|성인학습자|재직자)' then '성인' end,
    case when p ~ '(장애인|특수교육대상)' then '장애' end,
    case when p ~ '특성화고' then '특성화' end,
    case when p ~ '(외국인|재외국민)' then '외국' end
  ], null);
$$;

create or replace function kcue_private.track_sim(a text, b text)
returns numeric language plpgsql immutable set search_path = '' as $$
declare
  fa text[] := kcue_private.track_feats(coalesce(a, ''));
  fb text[] := kcue_private.track_feats(coalesce(b, ''));
  c integer; x integer;
begin
  if cardinality(fa) = 0 or cardinality(fb) = 0 then
    return kcue_private.dice(kcue_private.clean_text(a), kcue_private.clean_text(b));
  end if;
  select count(*) into c from unnest(fa) f where f = any (fb);
  x := (cardinality(fa) - c) + (cardinality(fb) - c);
  return greatest(0, (c - 0.5 * x) / greatest(cardinality(fa), cardinality(fb)));
end;
$$;

-- 평가단위명(J) → 전형 / 모집단위
create or replace function kcue_private.parse_eval_unit(p text, out track text, out dept text)
language plpgsql immutable set search_path = '' as $$
declare
  parts text[];
  n integer;
  code_at integer := 0;
  i integer;
begin
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}')
    into parts from unnest(string_to_array(coalesce(p, ''), '-')) x;
  n := cardinality(parts);
  for i in 1 .. n loop
    if parts[i] ~ '^[A-Z]{0,2}[0-9]{2,4}[A-Z]?$' then code_at := i; end if;
  end loop;

  if n >= 3 and code_at >= 2 and code_at < n then
    track := array_to_string(parts[1:code_at - 1], '-');
    dept  := array_to_string(parts[code_at + 1:n], '-');
  elsif n >= 2 then
    track := parts[1];
    dept  := array_to_string(parts[2:n], '-');
  elsif coalesce(p, '') ~ '(학과|학부|전공)' then
    track := p;
    dept  := p;
  else
    track := coalesce(p, '');
    dept  := '';
  end if;
end;
$$;

-- 합불 6개 항목 → 시트 열 이름
create or replace function kcue_private.result_fields()
returns text[] language sql immutable set search_path = '' as $$
  select array['stage1', 'final', 'fail_reason', 'wait_type', 'wait_rank', 'register'];
$$;

-- ---------------------------------------------------------------------
-- 3. 지원 건 재계산
-- ---------------------------------------------------------------------
create or replace function kcue_private.rebuild_applications()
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
begin
  perform pg_advisory_xact_lock(hashtext('kcue_apps_rebuild'));
  drop table if exists _tr, _su, _pair;

  select value into v_year    from kcue_private.settings where key = 'apps:year';
  select value into v_tr_name from kcue_private.settings where key = 'apps:transfer_sheet';
  select value into v_su_name from kcue_private.settings where key = 'apps:susi_sheet';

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
           case when exam_no <> '' then 'K:' || univ || '|' || exam_no
                else 'N:' || md5(gkey || '|' || univ || '|' || eval_unit) || ':' ||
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
    'S:' || s.sig, v_year, 'susi_only', '재학생', s.class_no, s.student_no, s.name,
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

-- 동기화로 시트가 바뀌면 재계산 필요 표시
create or replace function kcue_private.mark_apps_dirty()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into kcue_private.settings (key, value, updated_at) values ('apps:dirty', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return null;
end;
$$;

drop trigger if exists trg_kcue_apps_dirty on kcue_private.sheet_current;
create trigger trg_kcue_apps_dirty
  after insert or update or delete on kcue_private.sheet_current
  for each statement execute function kcue_private.mark_apps_dirty();

create or replace function kcue_private.rebuild_if_dirty()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_dirty timestamptz; v_built timestamptz;
begin
  select updated_at into v_dirty from kcue_private.settings where key = 'apps:dirty';
  select updated_at into v_built from kcue_private.settings where key = 'apps:last_built';
  if v_dirty is not null and (v_built is null or v_dirty > v_built) then
    perform kcue_private.rebuild_applications();
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 합불 유효값 계산 · 입력 저장
-- ---------------------------------------------------------------------

-- 항목별 최신값 {field: {v, src, by, at}}
create or replace function kcue_private.effective_values(p_app_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.f, jsonb_build_object('v', x.v, 'src', x.source, 'by', x.actor_label, 'at', x.at)), '{}'::jsonb)
  from (
    select distinct on (k.f) k.f, e.vals ->> k.f as v, e.source, e.actor_label, e.at
    from kcue_private.result_entries e
    cross join lateral jsonb_object_keys(e.vals) k(f)
    where e.app_key = p_app_key
    order by k.f, e.at desc, e.id desc
  ) x;
$$;

-- 앱(학생/교사)으로 입력한 마지막 기록
create or replace function kcue_private.last_app_entry(p_app_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('source', e.source, 'by', e.actor_label, 'at', e.at, 'vals', e.vals)
  from kcue_private.result_entries e
  where e.app_key = p_app_key and e.source in ('student', 'staff')
  order by e.at desc, e.id desc
  limit 1;
$$;

-- 입력값 검증 → 6개 항목 모두 담은 객체 반환
create or replace function kcue_private.validate_result(p_vals jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_opts jsonb;
  v_out  jsonb := '{}'::jsonb;
  f text;
  v text;
begin
  if p_vals is null or jsonb_typeof(p_vals) <> 'object' then
    raise exception 'invalid values';
  end if;
  select value::jsonb into v_opts from kcue_private.settings where key = 'apps:result_options';

  foreach f in array kcue_private.result_fields() loop
    v := btrim(coalesce(p_vals ->> f, ''));
    if f = 'wait_rank' then
      if v <> '' and v !~ '^[0-9]{1,5}$' then raise exception '후보순위는 숫자로 입력하세요'; end if;
    else
      if not (v_opts -> f) ? v then raise exception '허용되지 않는 값입니다: % = %', f, v; end if;
    end if;
    v_out := v_out || jsonb_build_object(f, v);
  end loop;

  if (v_out ->> 'wait_type') = '직접입력' and (v_out ->> 'wait_rank') = '' then
    raise exception '후보순위를 직접 입력하세요';
  end if;
  if (v_out ->> 'wait_type') <> '직접입력' and (v_out ->> 'wait_rank') <> '' then
    v_out := jsonb_set(v_out, '{wait_rank}', '""');
  end if;
  if not exists (select 1 from jsonb_each_text(v_out) e where e.value <> '') then
    raise exception '입력할 내용이 없습니다';
  end if;
  return v_out;
end;
$$;

-- 저장 (이미 입력된 값이 있으면 확인 없이는 저장하지 않고 기존 값을 돌려줌)
create or replace function kcue_private.save_result(
  p_app_key text, p_vals jsonb, p_confirm boolean,
  p_source text, p_actor_label text, p_actor_id text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clean jsonb;
  v_eff   jsonb;
  v_has   boolean;
begin
  v_clean := kcue_private.validate_result(p_vals);
  v_eff   := kcue_private.effective_values(p_app_key);
  v_has   := exists (select 1 from jsonb_each(v_eff) e where coalesce(e.value ->> 'v', '') <> '');

  if v_has and not coalesce(p_confirm, false) then
    return jsonb_build_object(
      'status', 'confirm_required',
      'existing', v_eff,
      'last_app_entry', kcue_private.last_app_entry(p_app_key)
    );
  end if;

  insert into kcue_private.result_entries (app_key, source, actor_label, actor_id, vals)
  values (p_app_key, p_source, p_actor_label, p_actor_id, v_clean);

  return jsonb_build_object('status', 'saved', 'effective', kcue_private.effective_values(p_app_key));
end;
$$;

-- 학생/교사 화면용 지원 건 목록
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
           'match_status', a.match_status,
           'needs_confirm', a.match_status = 'ambiguous',
           'candidates', case when a.match_status = 'ambiguous' then (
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
           'effective',    kcue_private.effective_values(a.app_key),
           'last_app_entry', kcue_private.last_app_entry(a.app_key)
         ) order by a.is_college, a.univ_name, a.exam_no), '[]'::jsonb)
  from kcue_private.applications a
  where a.year = (select value from kcue_private.settings where key = 'apps:year')
    and a.student_code = p_student_code
    and a.student_type = p_student_type
    and (p_name_hash is null or a.name_hash = p_name_hash);
$$;

-- 매칭 확인 저장 (학생/교사 공통)
create or replace function kcue_private.set_match(p_app_key text, p_sig text, p_source text, p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a record;
begin
  select * into a from kcue_private.applications where app_key = p_app_key and origin = 'transfer';
  if a.app_key is null then raise exception 'application not found'; end if;

  if p_sig is not null and not exists (
    select 1 from kcue_private.applications c
    where c.student_code = a.student_code and c.name_hash = a.name_hash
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

-- ---------------------------------------------------------------------
-- 5. 학생 인증 (서버 검증 · 시도 제한 · 세션 토큰)
-- ---------------------------------------------------------------------
create or replace function public.kcue_student_login(p_student_code text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code  text := btrim(coalesce(p_student_code, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_fails integer;
  v_row   jsonb;
  v_hash  text;
  v_token text;
  v_exp   timestamptz := now() + interval '12 hours';
begin
  -- 실패는 예외 대신 결과로 돌려준다 (예외를 던지면 실패 기록까지 롤백되어 시도 제한이 무력화됨)
  if v_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다');
  end if;
  if char_length(v_phone) = 10 and v_phone like '10%' then v_phone := '0' || v_phone; end if;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));
  select count(*) into v_fails from kcue_private.login_attempts
  where student_code = v_code and not ok and at > now() - interval '15 minutes';
  if v_fails >= 5 then
    return jsonb_build_object('error', 'locked', 'message', '로그인 실패가 많아 15분 동안 잠겼습니다');
  end if;

  select to_jsonb(es) into v_row
  from public.enrolled_students es
  where es.student_code = v_code and es.is_enrolled = true and es.status = 'approved'
  limit 1;

  v_hash := encode(extensions.digest(v_phone, 'sha256'), 'hex');

  if v_row is null or char_length(v_phone) < 10
     or not (coalesce(v_row ->> 'student_phone_hash', '') = v_hash or coalesce(v_row ->> 'phone_hash', '') = v_hash) then
    insert into kcue_private.login_attempts (student_code, ok) values (v_code, false);
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다');
  end if;

  insert into kcue_private.login_attempts (student_code, ok) values (v_code, true);
  delete from kcue_private.student_sessions where expires_at < now();
  delete from kcue_private.login_attempts where at < now() - interval '7 days';

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into kcue_private.student_sessions (token_hash, student_code, name_hash, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_code, nullif(v_row ->> 'name_hash', ''), v_exp);

  return jsonb_build_object('token', v_token, 'expires_at', v_exp, 'student_code', v_code);
end;
$$;

create or replace function kcue_private.student_from_session(p_token text, out student_code text, out name_hash text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception '세션이 만료되었습니다. 다시 로그인하세요' using errcode = '42501';
  end if;
  update kcue_private.student_sessions s set last_used_at = now()
  where s.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and s.expires_at > now()
  returning s.student_code, s.name_hash into student_code, name_hash;
  if student_code is null then
    raise exception '세션이 만료되었습니다. 다시 로그인하세요' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.kcue_student_logout(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from kcue_private.student_sessions
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
end;
$$;

-- ---------------------------------------------------------------------
-- 6. 학생 RPC
-- ---------------------------------------------------------------------
create or replace function public.kcue_student_apps(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from kcue_private.student_from_session(p_token);
  return jsonb_build_object(
    'options', (select value::jsonb from kcue_private.settings where key = 'apps:result_options'),
    'apps', kcue_private.app_list(s.student_code, s.name_hash, '재학생')
  );
end;
$$;

create or replace function public.kcue_student_confirm_match(p_token text, p_app_key text, p_sig text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from kcue_private.student_from_session(p_token);
  if not exists (
    select 1 from kcue_private.applications a
    where a.app_key = p_app_key and a.student_code = s.student_code and a.student_type = '재학생'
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
    where a.app_key = p_app_key and a.student_code = s.student_code and a.student_type = '재학생'
      and (s.name_hash is null or a.name_hash = s.name_hash)
  ) then
    raise exception '본인 지원 건이 아닙니다' using errcode = '42501';
  end if;
  return kcue_private.save_result(p_app_key, p_vals, p_confirm, 'student', '학생 본인', s.student_code);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. 교사/관리자 RPC (허용 목록 계정만)
-- ---------------------------------------------------------------------

-- 학생 검색 (이름·학번 일부)
create or replace function public.kcue_staff_find_students(p_query text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform kcue_private.require_staff();
  return (
    select coalesce(jsonb_agg(x order by x ->> 'student_type' desc, x ->> 'student_code'), '[]'::jsonb)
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
      limit 100
    ) t
  );
end;
$$;

create or replace function public.kcue_staff_student_apps(p_student_type text, p_student_code text, p_name_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return jsonb_build_object(
    'options', (select value::jsonb from kcue_private.settings where key = 'apps:result_options'),
    'apps', kcue_private.app_list(p_student_code, p_name_hash, p_student_type)
  );
end;
$$;

create or replace function public.kcue_staff_submit_result(p_app_key text, p_vals jsonb, p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  v_uid := kcue_private.require_staff();
  if not exists (select 1 from kcue_private.applications where app_key = p_app_key) then
    raise exception 'application not found';
  end if;
  return kcue_private.save_result(p_app_key, p_vals, p_confirm, 'staff',
    coalesce((select st.label from kcue_private.staff st where st.user_id = v_uid), '교사'), v_uid::text);
end;
$$;

create or replace function public.kcue_staff_set_match(p_app_key text, p_sig text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  v_uid := kcue_private.require_staff();
  perform kcue_private.set_match(p_app_key, p_sig, 'staff', v_uid::text);
  return jsonb_build_object('status', 'saved');
end;
$$;

-- 매칭 점검 목록
create or replace function public.kcue_staff_review()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return jsonb_build_object(
    'last_built', (select value from kcue_private.settings where key = 'apps:last_built'),
    'counts', (select jsonb_object_agg(match_status, n) from (
                 select match_status, count(*) n from kcue_private.applications
                 where year = (select value from kcue_private.settings where key = 'apps:year') group by 1) x),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                 'app_key', a.app_key, 'match_status', a.match_status, 'student_type', a.student_type,
                 'student_code', a.student_code, 'name', a.name, 'name_hash', a.name_hash, 'univ', a.univ_name,
                 'eval_unit', a.eval_unit, 'exam_no', a.exam_no, 'susi_track', a.track_detail, 'susi_dept', a.dept,
                 'is_college', a.is_college) order by a.match_status, a.student_code, a.univ_name), '[]'::jsonb)
              from kcue_private.applications a
              where a.year = (select value from kcue_private.settings where key = 'apps:year')
                and (a.match_status in ('ambiguous', 'check', 'susi_only')
                     or (a.match_status = 'transfer_only' and not a.is_college)))
  );
end;
$$;

-- 지금 바로 재계산
create or replace function public.kcue_staff_rebuild()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return kcue_private.rebuild_applications();
end;
$$;

-- ---------------------------------------------------------------------
-- 8. 실행 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.col_idx(jsonb, text[])                     from public, anon, authenticated;
revoke execute on function kcue_private.cell(jsonb, integer)                        from public, anon, authenticated;
revoke execute on function kcue_private.to_int(text)                               from public, anon, authenticated;
revoke execute on function kcue_private.clean_text(text)                           from public, anon, authenticated;
revoke execute on function kcue_private.dept_core(text)                            from public, anon, authenticated;
revoke execute on function kcue_private.univ_base(text)                            from public, anon, authenticated;
revoke execute on function kcue_private.dice(text, text)                           from public, anon, authenticated;
revoke execute on function kcue_private.track_feats(text)                          from public, anon, authenticated;
revoke execute on function kcue_private.track_sim(text, text)                      from public, anon, authenticated;
revoke execute on function kcue_private.parse_eval_unit(text)                      from public, anon, authenticated;
revoke execute on function kcue_private.result_fields()                            from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_applications()                     from public, anon, authenticated;
revoke execute on function kcue_private.mark_apps_dirty()                          from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_if_dirty()                         from public, anon, authenticated;
revoke execute on function kcue_private.effective_values(text)                     from public, anon, authenticated;
revoke execute on function kcue_private.last_app_entry(text)                       from public, anon, authenticated;
revoke execute on function kcue_private.validate_result(jsonb)                     from public, anon, authenticated;
revoke execute on function kcue_private.save_result(text, jsonb, boolean, text, text, text) from public, anon, authenticated;
revoke execute on function kcue_private.app_list(text, text, text)                 from public, anon, authenticated;
revoke execute on function kcue_private.set_match(text, text, text, text)          from public, anon, authenticated;
revoke execute on function kcue_private.student_from_session(text)                 from public, anon, authenticated;

revoke execute on function public.kcue_student_login(text, text)                          from public, anon, authenticated;
revoke execute on function public.kcue_student_logout(text)                               from public, anon, authenticated;
revoke execute on function public.kcue_student_apps(text)                                 from public, anon, authenticated;
revoke execute on function public.kcue_student_confirm_match(text, text, text)            from public, anon, authenticated;
revoke execute on function public.kcue_student_submit_result(text, text, jsonb, boolean)  from public, anon, authenticated;
grant  execute on function public.kcue_student_login(text, text)                          to anon, authenticated;
grant  execute on function public.kcue_student_logout(text)                               to anon, authenticated;
grant  execute on function public.kcue_student_apps(text)                                 to anon, authenticated;
grant  execute on function public.kcue_student_confirm_match(text, text, text)            to anon, authenticated;
grant  execute on function public.kcue_student_submit_result(text, text, jsonb, boolean)  to anon, authenticated;

revoke execute on function public.kcue_staff_find_students(text)                  from public, anon, authenticated;
revoke execute on function public.kcue_staff_student_apps(text, text, text)        from public, anon, authenticated;
revoke execute on function public.kcue_staff_submit_result(text, jsonb, boolean)   from public, anon, authenticated;
revoke execute on function public.kcue_staff_set_match(text, text)                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_review()                              from public, anon, authenticated;
revoke execute on function public.kcue_staff_rebuild()                             from public, anon, authenticated;
grant  execute on function public.kcue_staff_find_students(text)                  to authenticated;
grant  execute on function public.kcue_staff_student_apps(text, text, text)        to authenticated;
grant  execute on function public.kcue_staff_submit_result(text, jsonb, boolean)   to authenticated;
grant  execute on function public.kcue_staff_set_match(text, text)                 to authenticated;
grant  execute on function public.kcue_staff_review()                              to authenticated;
grant  execute on function public.kcue_staff_rebuild()                             to authenticated;

commit;

-- ---------------------------------------------------------------------
-- 9. 자동 재계산 예약 (pg_cron 이 있으면 1분마다 '바뀐 경우에만' 재계산)
--    없으면 관리자 화면의 '재계산' 버튼(kcue_staff_rebuild)으로 수동 실행
-- ---------------------------------------------------------------------
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron 을 사용할 수 없어 자동 재계산 예약을 건너뜁니다: %', sqlerrm;
    return;
  end;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'kcue_apps_rebuild';
  perform cron.schedule('kcue_apps_rebuild', '* * * * *', 'select kcue_private.rebuild_if_dirty()');
end;
$$;

notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 후 확인]
-- (1) 최초 매칭 실행 및 결과 요약
--     select kcue_private.rebuild_applications();
--
-- (2) 상태별 건수 확인
--     select match_status, is_college, student_type, count(*)
--     from kcue_private.applications group by 1,2,3 order by 1,2,3;
--
-- (3) 학생 1명 목록 미리보기 (학번·이름은 바꿔서)
--     select kcue_private.app_list('30113', encode(extensions.digest('홍길동','sha256'),'hex'), '재학생');
-- =====================================================================
