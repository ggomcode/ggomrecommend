-- =====================================================================
-- KCUE 대입통계 Supabase · 19단계: xlsx 업로드 — 기준 시각 바로잡기 · 되돌리기 개선 · 미리보기 개선
-- ---------------------------------------------------------------------
-- [1] 파일 기준 시각
--   · 화면이 파일 안의 생성 시각(대교협 서버가 파일을 만든 때 = 내려받은 때)을 기준 시각으로 씀 (화면 코드)
--   · 이미 올린 '수시진학관리(2026년12월16일).xlsx' 는 23:59 로 기록되어 있음
--     → 파일 안의 실제 생성 시각 2026-12-16 11:04:17(한국 시각)로 고치고,
--       그 파일에서 생긴 합불 기록의 시각도 같이 고침 (11:04~23:59 사이 학생·교사 입력이 다시 이김)
-- [2] [직전 업로드로 되돌리기]
--   · 지금까지는 시트만 바꿔 끼우고, 되돌린 업로드가 만든 합불 기록은 남아 계속 이겼음
--   · 이제 합불 기록마다 '어느 업로드에서 생겼는지'(batch_id)를 남기고,
--     되돌릴 때 그 업로드의 합불 기록을 보관 테이블(result_entries_voided)로 옮김 → 업로드 전 값으로 돌아감
--   · 학생·교사가 앱에서 입력한 기록은 건드리지 않음
-- [3] 미리보기
--   · '확정하면 앱 입력값이 파일 값으로 바뀌는 건': 화면에 보이는 결과(결과/예비번호/등록)가 실제로 바뀌는 건만
--     (표기 차이 '후보순위없음' 같은 것은 빼고, 앱에서 일부러 비운 칸도 포함)
--   · '앱 입력값이 그대로 남는 건'(새 목록): 파일과 다르지만 파일이 바꾸지 못하는 건 → 대입 통계 '*' 유지
--   · 건별 '기존 값 유지'를 고르면 그 지원에서 이번 파일이 바꾸는 칸을 모두 막음
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 선행: 11·12·17단계
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 합불 기록에 업로드 배치 표시 + 되돌린 기록 보관 테이블
-- ---------------------------------------------------------------------
alter table kcue_private.result_entries add column if not exists batch_id uuid;

create table if not exists kcue_private.result_entries_voided (
  id          bigint primary key,
  app_key     text not null,
  source      text not null,
  actor_label text,
  actor_id    text,
  vals        jsonb not null,
  at          timestamptz not null,
  batch_id    uuid,
  voided_at   timestamptz not null default now(),
  voided_by   uuid
);
alter table kcue_private.result_entries_voided enable row level security;
revoke all on kcue_private.result_entries_voided from public, anon, authenticated;

-- 시트에서 읽힌 합불 기록: 시각 = 파일 기준 시각, 배치 = 지금 시트의 배치
create or replace function kcue_private.sheet_entry_asof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asof  timestamptz;
  v_batch uuid;
begin
  if new.source = 'sheet_susi' then
    select b.as_of, b.id into v_asof, v_batch
    from kcue_private.applications a
    join kcue_private.sheet_current sc on sc.sheet_name = kcue_private.apps_sheet_name(a.year, 'susi')
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where a.app_key = new.app_key;
    new.batch_id := coalesce(new.batch_id, v_batch);
    if v_asof is not null and v_asof < new.at then
      new.at := v_asof;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. 이미 올린 12/16 파일의 기준 시각 바로잡기 (23:59 → 파일 안의 생성 시각 11:04:17)
--    · 그 학년도의 시트 합불 기록 중 11:04:17 ~ (기존 기준 시각) 사이 것을 11:04:17 로
--      (그 사이 구글시트 동기화로 생긴 기록이 함께 옮겨져도 시각만 앞당겨져 학생 입력을 덮지 않으므로 안전)
--    · 이미 고쳤거나 그 파일이 없으면 아무것도 안 함
-- ---------------------------------------------------------------------
do $$
declare
  b     record;
  v_new timestamptz := '2026-12-16 11:04:17+09';
  v_n   integer;
begin
  for b in
    select x.* from kcue_private.sync_batches x
    where x.source = 'xlsx' and x.file_name like '%2026년12월16일%' and x.as_of > v_new
  loop
    update kcue_private.result_entries e
       set at = v_new, batch_id = coalesce(e.batch_id, b.id)
     where e.source = 'sheet_susi'
       and e.at > v_new and e.at <= b.as_of
       and exists (select 1 from kcue_private.applications a where a.app_key = e.app_key and a.year = b.year);
    get diagnostics v_n = row_count;
    update kcue_private.sync_batches set as_of = v_new where id = b.id;
    raise notice '% : 기준 시각 % → %, 합불 기록 %건 시각 수정', b.file_name, b.as_of, v_new, v_n;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. 화면에 보이는 결과로 바꾸기 (대입 통계(학급별) statusOf 와 같은 규칙)
--    입력: {stage1, final, fail_reason, wait_type, wait_rank, register} (글자)
--    출력: '상태|예비번호|등록'  예) 'wait|12|', 'first||Y'
-- ---------------------------------------------------------------------
create or replace function kcue_private.result_shown(p jsonb)
returns text language sql immutable set search_path = '' as $$
  with v as (
    select btrim(coalesce(p ->> 'stage1', ''))      as s1,
           btrim(coalesce(p ->> 'final', ''))       as fin,
           btrim(coalesce(p ->> 'fail_reason', '')) as fr,
           btrim(coalesce(p ->> 'wait_type', ''))   as wt,
           btrim(coalesce(p ->> 'wait_rank', ''))   as wr,
           upper(btrim(coalesce(p ->> 'register', ''))) as reg
  ), r as (
    select v.*, case when wr <> '' then wr
                     when wt not in ('', '직접입력', '후보순위없음', '-') then wt
                     else '' end as rk
    from v
  ), st as (
    select r.*, case
      when fin ~ '(충원|추합|추가)' then 'chuga'
      when fin in ('합격', '최초합격', '최초합', '등록') then 'first'
      when fin like '%불합%' then case when fr like '%1단계%' or s1 like '%불합%' then 'stage1Fail'
                                       when fr like '%미응시%' then 'absent'
                                       else 'fail' end
      when fin like '%합격%' then 'first'
      when s1 like '%불합%' then 'stage1Fail'
      when rk <> '' then 'wait'
      when s1 = '합격' then 'stage1Pass'
      else 'pending' end as status
    from r
  )
  select status || '|' || case when status in ('wait', 'chuga', 'fail') then rk else '' end
                || '|' || case when status in ('first', 'chuga') and reg = 'Y' then 'Y' else '' end
  from st;
$$;

-- '상태|번호|등록' → 사람이 읽는 말 (발표 전은 빈 글자)
create or replace function kcue_private.result_shown_label(p_shown text)
returns text language sql immutable set search_path = '' as $$
  select case split_part(p_shown, '|', 1)
           when 'pending'    then ''
           when 'stage1Pass' then '1단계 합격'
           when 'wait'       then '예비'
           when 'first'      then '최초 합격'
           when 'chuga'      then '충원 합격'
           when 'fail'       then '불합격'
           when 'stage1Fail' then '1단계 불합격'
           when 'absent'     then '미응시'
           else split_part(p_shown, '|', 1) end
         || case when split_part(p_shown, '|', 2) <> '' then ' ' || split_part(p_shown, '|', 2) || '번' else '' end
         || case when split_part(p_shown, '|', 3) = 'Y' then ' · 등록' else '' end;
$$;

-- 현재 값(effective_values) → 글자만
create or replace function kcue_private.eff_plain(p_eff jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'stage1',      coalesce(p_eff #>> '{stage1,v}', ''),
    'final',       coalesce(p_eff #>> '{final,v}', ''),
    'fail_reason', coalesce(p_eff #>> '{fail_reason,v}', ''),
    'wait_type',   coalesce(p_eff #>> '{wait_type,v}', ''),
    'wait_rank',   coalesce(p_eff #>> '{wait_rank,v}', ''),
    'register',    coalesce(p_eff #>> '{register,v}', ''));
$$;

revoke execute on function kcue_private.result_shown(jsonb)       from public, anon, authenticated;
revoke execute on function kcue_private.result_shown_label(text)  from public, anon, authenticated;
revoke execute on function kcue_private.eff_plain(jsonb)          from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. 업로드 미리보기: 앱 입력과 부딪치는 건 (kind = 'overwrite' | 'kept')
--   overwrite : 이번 파일이 앱 입력을 이겨서, 화면에 보이는 결과가 바뀌는 건
--               (앱 입력이 파일 기준 시각 이전 + 파일에서 그 칸이 비어 있지 않은 값으로 바뀜)
--   kept      : 앱 입력이 그대로 남지만 파일과 결과가 다른 건 (대입 통계 '*' 유지)
--   new_vals  : overwrite 에서 이번 파일이 바꾸는 칸 전부 ('기존 값 유지'를 고르면 이 칸들을 막음)
-- ---------------------------------------------------------------------
drop function if exists kcue_private.upload_conflicts(uuid);

create function kcue_private.upload_conflicts(p_batch_id uuid)
returns table (
  app_key text, class_no text, student_no text, name text, univ text, dept text,
  fields jsonb, new_vals jsonb, kind text, mine text, sheet text, by_label text, at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  b        record;
  v_wi     integer;
  v_rank   text;
  r        record;
  v_base   record;
  v_eff    jsonb;
  v_cur    jsonb;
  v_after  jsonb;
  v_file   jsonb;
  v_chg    jsonb;
  v_old    jsonb;
  v_arr    jsonb;
  v_owned  boolean;
  v_screen boolean;
  f        text;
  nv       text;
  ov       text;
  cv       text;
  s_cur    text;
  s_after  text;
  s_file   text;
  v_labels jsonb := jsonb_build_object('stage1', '1단계', 'final', '최종', 'fail_reason', '불합격 사유',
                                       'wait_type', '최초 후보순위', 'wait_rank', '후보 번호', 'register', '등록');
begin
  select * into b from kcue_private.sync_batches x where x.id = p_batch_id and x.source = 'xlsx';
  if b.id is null then raise exception 'batch not found'; end if;

  -- '최초후보순위' 바로 오른쪽 칸 = 후보 번호 (제목이 비어 있으면 col_N)
  v_wi   := kcue_private.col_idx(b.header, array['최초후보순위']);
  v_rank := case when v_wi is null then null
                 else coalesce(nullif(btrim(b.header ->> (v_wi + 1)), ''), 'col_' || (v_wi + 1)) end;

  drop table if exists _uc_n;
  create temp table _uc_n on commit drop as
  select r0.row_no, r0.o,
         '재학생|3' || lpad(coalesce(kcue_private.to_int(r0.o ->> '반'), 0)::text, 2, '0')
                    || lpad(coalesce(kcue_private.to_int(r0.o ->> '번호'), 0)::text, 2, '0')
                    || '|' || regexp_replace(btrim(coalesce(r0.o ->> '이름', '')), '\s+', '', 'g') as gkey,
         btrim(coalesce(r0.o ->> '대학명', ''))   as univ,
         btrim(coalesce(r0.o ->> '전형명(대)', '')) as tbig,
         btrim(coalesce(r0.o ->> '세부유형', ''))   as tdet,
         btrim(coalesce(r0.o ->> '모집단위', ''))   as dept
  from kcue_private.sync_rows r0
  where r0.batch_id = b.id and r0.o is not null
    and btrim(coalesce(r0.o ->> '이름', '')) <> '' and btrim(coalesce(r0.o ->> '대학명', '')) <> '';

  drop table if exists _uc_s;
  create temp table _uc_s on commit drop as
  select n.*,
         md5(concat_ws('|', n.gkey, n.univ, n.tbig, n.tdet, n.dept)) || ':' ||
         row_number() over (partition by n.gkey, n.univ, n.tbig, n.tdet, n.dept order by n.row_no) as sig
  from _uc_n n;

  for r in
    select a.app_key as ak, s.o
    from _uc_s s
    join kcue_private.applications a on a.year = b.year and a.susi_sig = s.sig
    order by s.row_no
  loop
    -- 앱(학생·교사 화면) 입력이 없는 지원은 대상 아님
    select e.at, e.actor_label into v_base
    from kcue_private.result_entries e
    where e.app_key = r.ak and e.source in ('student', 'staff')
    order by e.at desc, e.id desc limit 1;
    if v_base.at is null then continue; end if;

    v_eff := kcue_private.effective_values(r.ak);
    v_cur := kcue_private.eff_plain(v_eff);
    select so.vals into v_old from kcue_private.sheet_observed so where so.app_key = r.ak and so.source = 'sheet_susi';

    v_file := jsonb_strip_nulls(jsonb_build_object(
      'stage1',      nullif(btrim(coalesce(r.o ->> '1단계', '')), ''),
      'final',       nullif(btrim(coalesce(r.o ->> '최종단계', '')), ''),
      'fail_reason', nullif(btrim(coalesce(r.o ->> '불합격사유', '')), ''),
      'wait_type',   nullif(btrim(coalesce(r.o ->> '최초후보순위', '')), ''),
      'wait_rank',   nullif(btrim(coalesce(r.o ->> v_rank, '')), ''),
      'register',    nullif(btrim(coalesce(r.o ->> '등록여부', '')), '')
    ));

    -- 이번 파일에서 바뀐(비어 있지 않은) 칸 → 앱 입력이 파일 기준 시각 이전이면 파일 값이 이김
    v_after := v_cur;
    v_chg   := '{}'::jsonb;
    v_arr   := '[]'::jsonb;
    v_owned := false;
    if v_base.at <= b.as_of then
      foreach f in array array['stage1', 'final', 'fail_reason', 'wait_type', 'wait_rank', 'register'] loop
        nv := v_file ->> f;
        ov := v_old ->> f;
        cv := v_cur ->> f;
        if nv is not null and nv is distinct from ov then
          v_chg   := v_chg || jsonb_build_object(f, nv);
          v_after := v_after || jsonb_build_object(f, nv);
          if coalesce(v_eff #>> array[f, 'src'], 'student') in ('student', 'staff') then v_owned := true; end if;
          if nv <> cv then
            v_arr := v_arr || jsonb_build_array(jsonb_build_object(
              'field', f, 'label', v_labels ->> f, 'mine', cv, 'sheet', nv,
              'by', coalesce(v_eff #>> array[f, 'by'], v_base.actor_label),
              'at', coalesce(v_eff #>> array[f, 'at'], v_base.at::text)));
          end if;
        end if;
      end loop;
    end if;

    s_cur   := kcue_private.result_shown(v_cur);
    s_after := kcue_private.result_shown(v_after);
    s_file  := kcue_private.result_shown(v_file);

    class_no := r.o ->> '반'; student_no := r.o ->> '번호'; name := r.o ->> '이름';
    univ := r.o ->> '대학명'; dept := r.o ->> '모집단위';
    app_key := r.ak; by_label := v_base.actor_label; at := v_base.at;
    mine  := kcue_private.result_shown_label(s_cur);
    sheet := kcue_private.result_shown_label(s_file);

    if s_after <> s_cur then
      if v_owned and jsonb_array_length(v_arr) > 0 then
        kind := 'overwrite'; fields := v_arr; new_vals := v_chg;
        return next;
      end if;
      -- (앱 값이 아니라 이전 파일 값을 이번 파일이 고치는 경우는 충돌이 아님)
    elsif s_cur <> s_file then
      -- 지금 결과가 앱 입력에서 온 것일 때만 (앱에서 지운 경우 포함)
      select exists (select 1 from jsonb_each(v_eff) e where e.value ->> 'src' in ('student', 'staff'))
             or s_cur like 'pending|%'
        into v_screen;
      if v_screen then
        kind := 'kept'; fields := '[]'::jsonb; new_vals := '{}'::jsonb;
        return next;
      end if;
    end if;
  end loop;
end;
$$;
revoke execute on function kcue_private.upload_conflicts(uuid) from public, anon, authenticated;

-- 확정하면 앱 입력값이 파일 값으로 바뀌는 건 (건별 '기존 값 유지' 선택용)
create or replace function public.kcue_staff_sheet_upload_conflicts(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_ok  boolean;
begin
  select true into v_ok from kcue_private.sync_batches b
  where b.id = p_batch_id and b.source = 'xlsx' and b.uploaded_by = v_uid;
  if v_ok is null then raise exception 'batch not found'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'app_key', c.app_key, '반', c.class_no, '번호', c.student_no, '이름', c.name,
             '대학', c.univ, '모집단위', c.dept, 'fields', c.fields, 'mine', c.mine, 'sheet', c.sheet)
           order by nullif(regexp_replace(c.class_no, '\D', '', 'g'), '')::int nulls last,
                    nullif(regexp_replace(c.student_no, '\D', '', 'g'), '')::int nulls last, c.univ)
    from kcue_private.upload_conflicts(p_batch_id) c
    where c.kind = 'overwrite'
  ), '[]'::jsonb);
end;
$$;

-- 앱 입력값이 그대로 남는 건 (파일과 결과가 달라 대입 통계 '*' 유지)
create or replace function public.kcue_staff_sheet_upload_kept(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_ok  boolean;
begin
  select true into v_ok from kcue_private.sync_batches b
  where b.id = p_batch_id and b.source = 'xlsx' and b.uploaded_by = v_uid;
  if v_ok is null then raise exception 'batch not found'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'app_key', c.app_key, '반', c.class_no, '번호', c.student_no, '이름', c.name,
             '대학', c.univ, '모집단위', c.dept, 'mine', c.mine, 'sheet', c.sheet, 'by', c.by_label, 'at', c.at)
           order by nullif(regexp_replace(c.class_no, '\D', '', 'g'), '')::int nulls last,
                    nullif(regexp_replace(c.student_no, '\D', '', 'g'), '')::int nulls last, c.univ)
    from kcue_private.upload_conflicts(p_batch_id) c
    where c.kind = 'kept'
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 확정: '기존 값 유지'를 고른 지원은 이번 파일이 바꾸는 칸을 모두 막음 (12단계 확정 함수 교체)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_sheet_upload_commit(p_batch_id uuid, p_exclude text[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := kcue_private.require_staff();
  b          record;
  v_prev     uuid;
  v_received integer;
  v_cur_asof timestamptz;
  v_hdr      text[];
  v_excl     integer := 0;
  c          record;
begin
  select * into b from kcue_private.sync_batches where id = p_batch_id and source = 'xlsx';
  if b.id is null or b.uploaded_by is distinct from v_uid then
    raise exception 'batch not found';
  end if;

  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || b.sheet_name));

  select * into b from kcue_private.sync_batches where id = p_batch_id for update;
  if b.status <> 'staging' then raise exception 'batch is not open'; end if;

  select count(*) into v_received from kcue_private.sync_rows r where r.batch_id = b.id;
  if v_received <> b.expected_rows then
    raise exception 'row count mismatch: expected %, received %', b.expected_rows, v_received;
  end if;

  select coalesce(array_agg(btrim(x)), '{}') into v_hdr from jsonb_array_elements_text(b.header) x;
  if not (v_hdr @> array['반', '번호', '이름', '대학명', '1단계', '최종단계', '불합격사유', '최초후보순위', '등록여부']) then
    raise exception '필수 열(반/번호/이름/대학명/1단계/최종단계/불합격사유/최초후보순위/등록여부)이 없습니다';
  end if;

  select bb.as_of into v_cur_asof
  from kcue_private.sheet_current sc join kcue_private.sync_batches bb on bb.id = sc.batch_id
  where sc.sheet_name = b.sheet_name and bb.source = 'xlsx';
  if v_cur_asof is not null and b.as_of < v_cur_asof then
    raise exception '이미 반영된 파일보다 오래된 파일입니다';
  end if;

  -- '기존 값 유지' 지원: 이번 파일이 바꾸는 칸을 '이미 읽은 값'으로 먼저 기록 → 재계산이 바뀐 값으로 보지 않음
  if p_exclude is not null and coalesce(array_length(p_exclude, 1), 0) > 0 then
    for c in select * from kcue_private.upload_conflicts(b.id) u
             where u.kind = 'overwrite' and u.app_key = any (p_exclude) loop
      insert into kcue_private.sheet_observed (app_key, source, vals, observed_at)
      values (c.app_key, 'sheet_susi', c.new_vals, now())
      on conflict (app_key, source) do update
        set vals = kcue_private.sheet_observed.vals || excluded.vals, observed_at = now();
      v_excl := v_excl + 1;
    end loop;
  end if;

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = b.sheet_name for update;
  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;
  update kcue_private.sync_batches set status = 'committed', committed_at = now() where id = b.id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (b.sheet_name, b.id, now())
  on conflict (sheet_name) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  delete from kcue_private.sync_batches x
  where x.sheet_name = b.sheet_name and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'xlsx_upload_commit', b.sheet_name,
          jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name, 'as_of', b.as_of,
                             'excluded_apps', v_excl));

  return jsonb_build_object('sheet', b.sheet_name, 'rows', v_received, 'year', b.year, 'excluded', v_excl);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. 되돌리기: 시트를 직전 업로드로 + 되돌린 업로드가 만든 합불 기록을 보관 테이블로 옮김
--    (batch_id 가 없는 예전 기록은 '그 학년도 시트 기록 중 시각 = 그 파일 기준 시각' 인 것으로 찾음)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_sheet_upload_rollback(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := kcue_private.require_staff();
  v_sheet text;
  b       record;
  v_n     integer := 0;
  v_res   jsonb;
begin
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;
  v_sheet := p_year || '수시';
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || v_sheet));

  select bb.* into b
  from kcue_private.sheet_current sc join kcue_private.sync_batches bb on bb.id = sc.batch_id
  where sc.sheet_name = v_sheet;
  if b.id is null then raise exception '되돌릴 업로드가 없습니다'; end if;
  if b.source <> 'xlsx' then raise exception '지금 자료는 xlsx 업로드가 아니라 되돌릴 수 없습니다'; end if;
  if not exists (select 1 from kcue_private.sync_batches x
                 where x.sheet_name = v_sheet and x.status = 'superseded' and x.id <> b.id) then
    raise exception '되돌릴 직전 업로드가 없습니다';
  end if;

  with moved as (
    delete from kcue_private.result_entries e
    where e.source = 'sheet_susi'
      and (e.batch_id = b.id
           or (e.batch_id is null and b.as_of is not null and e.at = b.as_of
               and exists (select 1 from kcue_private.applications a where a.app_key = e.app_key and a.year = p_year)))
    returning e.*
  )
  insert into kcue_private.result_entries_voided (id, app_key, source, actor_label, actor_id, vals, at, batch_id, voided_at, voided_by)
  select m.id, m.app_key, m.source, m.actor_label, m.actor_id, m.vals, m.at, coalesce(m.batch_id, b.id), now(), v_uid
  from moved m
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;

  v_res := kcue_private.rollback_sheet(v_sheet);

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'xlsx_upload_rollback', v_sheet, jsonb_build_object('batch', b.id, 'file', b.file_name, 'voided_entries', v_n));

  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

  return coalesce(v_res, '{}'::jsonb) || jsonb_build_object('voided_entries', v_n);
end;
$$;

revoke execute on function public.kcue_staff_sheet_upload_conflicts(uuid)       from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_kept(uuid)            from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_rollback(text)        from public, anon, authenticated;
grant  execute on function public.kcue_staff_sheet_upload_conflicts(uuid)       to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_kept(uuid)            to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_rollback(text)        to authenticated;

-- 통계 다시 계산 요청 (기준 시각을 고쳐 현재 값이 바뀌었을 수 있음)
insert into kcue_private.settings (key, value, updated_at)
values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

commit;
