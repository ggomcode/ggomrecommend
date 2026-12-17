-- =====================================================================
-- KCUE 대입통계 Supabase · 11단계: 대교협 '수시진학관리' xlsx 업로드 (구글시트 '수시' 탭 대체)
-- ---------------------------------------------------------------------
-- 전제   : phase1 ~ phase10 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전) — 두 프로젝트(ggomrecommend, pogokrecommend) 모두
--
-- 방식
--   · 브라우저가 xlsx 를 읽어 'YYYY수시' 시트로 올림 (구글시트 동기화와 같은 sync_batches / sync_rows 사용
--     → 통계·지원 건 계산 SQL 은 그대로)
--   · sync_batches 에 학년도(year) / 출처(source: gas|xlsx) / 파일 기준 시각(as_of) 추가
--   · xlsx 로 올린 'YYYY수시' 는 Apps Script 동기화가 덮어쓰지도, 정리(retire)하지도 못함
--   · 시트에서 읽힌 합불 입력의 시각(at)을 '업로드 시각'이 아니라 '파일 기준 시각(as_of)'으로 기록
--     → 파일을 늦게 올려도, 파일 기준 시각 이후 학생·교사가 입력한 값을 덮어쓰지 않음
--   · 확정 전 미리보기: 필수 열 · 현재 시트 대비 열 차이 · 추가/삭제 행 · 합불 변경 건
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 열 추가
-- ---------------------------------------------------------------------
alter table kcue_private.sync_batches add column if not exists year        text;
alter table kcue_private.sync_batches add column if not exists source      text not null default 'gas';
alter table kcue_private.sync_batches add column if not exists as_of       timestamptz;
alter table kcue_private.sync_batches add column if not exists file_name   text;
alter table kcue_private.sync_batches add column if not exists uploaded_by uuid;

alter table kcue_private.sync_batches drop constraint if exists sync_batches_source_check;
alter table kcue_private.sync_batches add constraint sync_batches_source_check check (source in ('gas', 'xlsx'));

update kcue_private.sync_batches
   set year = substring(sheet_name from '^[0-9]{4}')
 where year is null and sheet_name ~ '^[0-9]{4}';

-- ---------------------------------------------------------------------
-- 2. Apps Script 동기화가 xlsx 시트를 건드리지 못하게 (begin / retire)
-- ---------------------------------------------------------------------
create or replace function public.kcue_sync_begin(
  p_token          text,
  p_sheet_name     text,
  p_spreadsheet_id text,
  p_mode           text,
  p_header         jsonb,
  p_header2        jsonb,
  p_expected_rows  integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform kcue_private.check_sync_token(p_token);
  perform kcue_private.check_source(p_spreadsheet_id);

  if p_sheet_name is null or char_length(btrim(p_sheet_name)) = 0 or char_length(p_sheet_name) > 100 then
    raise exception 'invalid sheet name';
  end if;
  if p_mode is null or p_mode not in ('object', 'plain') then
    raise exception 'invalid mode';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'array' or jsonb_array_length(p_header) > 2000 then
    raise exception 'invalid header';
  end if;
  if p_header2 is not null and jsonb_typeof(p_header2) not in ('array', 'null') then
    raise exception 'invalid header2';
  end if;
  if p_expected_rows is null or p_expected_rows < 0 or p_expected_rows > 50000 then
    raise exception 'invalid expected_rows';
  end if;

  -- xlsx 로 올린 시트는 구글시트 동기화로 덮어쓰지 않음 (오류 대신 건너뛰도록 전용 메시지)
  if exists (
    select 1 from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where sc.sheet_name = p_sheet_name and b.source = 'xlsx'
  ) then
    raise exception 'sheet % is managed by xlsx upload', p_sheet_name using errcode = 'P0001';
  end if;

  delete from kcue_private.sync_batches b
  where b.sheet_name = p_sheet_name
    and b.status = 'staging'
    and b.source = 'gas'
    and b.created_at < now() - interval '1 hour';

  insert into kcue_private.sync_batches (sheet_name, spreadsheet_id, mode, header, header2, expected_rows, year, source)
  values (p_sheet_name, p_spreadsheet_id, p_mode, p_header,
          case when p_header2 is null or jsonb_typeof(p_header2) = 'null' then null else p_header2 end,
          p_expected_rows, substring(p_sheet_name from '^[0-9]{4}'), 'gas')
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.kcue_sync_retire(p_token text, p_spreadsheet_id text, p_keep_sheet_names text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_retired text[];
begin
  perform kcue_private.check_sync_token(p_token);
  perform kcue_private.check_source(p_spreadsheet_id);

  if p_keep_sheet_names is null or coalesce(array_length(p_keep_sheet_names, 1), 0) = 0 then
    raise exception 'keep list must not be empty';
  end if;

  -- xlsx 로 올린 시트는 구글시트에 없어도 정리하지 않음
  select coalesce(array_agg(sc.sheet_name), '{}') into v_retired
  from kcue_private.sheet_current sc
  join kcue_private.sync_batches b on b.id = sc.batch_id
  where not (sc.sheet_name = any (p_keep_sheet_names))
    and b.source = 'gas';

  if coalesce(array_length(v_retired, 1), 0) > 0 then
    delete from kcue_private.sheet_current sc where sc.sheet_name = any (v_retired);
    delete from kcue_private.sync_batches b where b.sheet_name = any (v_retired);
    insert into kcue_private.audit_log (action, detail)
    values ('sync_retire', jsonb_build_object('sheets', to_jsonb(v_retired)));
  end if;

  return jsonb_build_object('retired', to_jsonb(v_retired));
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 시트에서 읽힌 합불 입력의 시각 = 파일 기준 시각(as_of)
-- ---------------------------------------------------------------------
create or replace function kcue_private.sheet_entry_asof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asof timestamptz;
begin
  if new.source = 'sheet_susi' then
    select b.as_of into v_asof
    from kcue_private.applications a
    join kcue_private.sheet_current sc on sc.sheet_name = kcue_private.apps_sheet_name(a.year, 'susi')
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where a.app_key = new.app_key;
    if v_asof is not null and v_asof < new.at then
      new.at := v_asof;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_kcue_sheet_entry_asof on kcue_private.result_entries;
create trigger trg_kcue_sheet_entry_asof
  before insert on kcue_private.result_entries
  for each row execute function kcue_private.sheet_entry_asof();

-- ---------------------------------------------------------------------
-- 4. 업로드 RPC (교사·관리자 허용 목록 사용자만)
-- ---------------------------------------------------------------------

-- 등록된 시트 목록 (학년도 · 출처 · 기준 시각)
create or replace function public.kcue_staff_sheet_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'sheet_name', sc.sheet_name, 'year', b.year, 'source', b.source,
             'committed_at', sc.committed_at, 'as_of', b.as_of, 'file_name', b.file_name,
             'rows', (select count(*) from kcue_private.sync_rows r where r.batch_id = b.id)
           ) order by b.year desc nulls last, sc.sheet_name)
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where sc.sheet_name ~ '수시$'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.kcue_staff_sheet_upload_begin(
  p_year          text,
  p_header        jsonb,
  p_expected_rows integer,
  p_file_name     text,
  p_as_of         timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := kcue_private.require_staff();
  v_sheet text;
  v_id    uuid;
  v_cur_asof timestamptz;
begin
  if p_year is null or p_year !~ '^[0-9]{4}$' or p_year::int not between 2000 and 2100 then
    raise exception '학년도 형식이 올바르지 않습니다';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'array' or jsonb_array_length(p_header) > 500 then
    raise exception 'invalid header';
  end if;
  if p_expected_rows is null or p_expected_rows < 1 or p_expected_rows > 20000 then
    raise exception 'invalid expected_rows';
  end if;
  if p_as_of is null or p_as_of > now() + interval '1 day' then
    raise exception '파일 기준 시각이 올바르지 않습니다';
  end if;

  v_sheet := p_year || '수시';
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || v_sheet));

  -- 현재 xlsx 배치보다 오래된 파일은 막음
  select b.as_of into v_cur_asof
  from kcue_private.sheet_current sc join kcue_private.sync_batches b on b.id = sc.batch_id
  where sc.sheet_name = v_sheet and b.source = 'xlsx';
  if v_cur_asof is not null and p_as_of < v_cur_asof then
    raise exception '이미 반영된 파일(기준 %)보다 오래된 파일입니다', to_char(v_cur_asof at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
  end if;

  delete from kcue_private.sync_batches b
  where b.sheet_name = v_sheet and b.status = 'staging' and b.created_at < now() - interval '1 hour';

  insert into kcue_private.sync_batches
    (sheet_name, spreadsheet_id, mode, header, header2, expected_rows, year, source, as_of, file_name, uploaded_by)
  values
    (v_sheet, 'xlsx-upload', 'object', p_header, null, p_expected_rows, p_year, 'xlsx', p_as_of,
     left(coalesce(p_file_name, ''), 200), v_uid)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.kcue_staff_sheet_upload_push(p_batch_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status  text;
  v_source  text;
  v_uid     uuid := kcue_private.require_staff();
  v_owner   uuid;
  v_created timestamptz;
  v_count   integer;
begin
  select b.status, b.source, b.uploaded_by, b.created_at into v_status, v_source, v_owner, v_created
  from kcue_private.sync_batches b where b.id = p_batch_id;
  if v_status is null or v_status <> 'staging' or v_source <> 'xlsx' or v_owner is distinct from v_uid
     or v_created < now() - interval '1 hour' then
    raise exception 'batch is not open';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500
     or octet_length(p_rows::text) > 8 * 1024 * 1024 then
    raise exception 'invalid rows payload';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'r') is distinct from 'number'
       or jsonb_typeof(e -> 'c') is distinct from 'array'
       or jsonb_typeof(e -> 'o') is distinct from 'object'
  ) then
    raise exception 'invalid row shape';
  end if;

  insert into kcue_private.sync_rows (batch_id, row_no, c, o, d)
  select p_batch_id, (e ->> 'r')::integer, e -> 'c', e -> 'o', null
  from jsonb_array_elements(p_rows) e
  on conflict (batch_id, row_no) do update set c = excluded.c, o = excluded.o;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 미리보기: 확정 전에 현재 시트와 비교 (DB 변경 없음)
create or replace function public.kcue_staff_sheet_upload_preview(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := kcue_private.require_staff();
  b      record;
  cb     record;
  v_new_hdr text[];
  v_cur_hdr text[];
  v_hard text[] := array['반', '번호', '이름', '대학명', '1단계', '최종단계', '불합격사유', '최초후보순위', '등록여부'];
  v_missing_hard text[];
  v_rows_new int; v_rows_cur int;
  v_added int; v_removed int;
  v_filled int; v_changed int; v_cleared int;
  v_samples jsonb;
begin
  select * into b from kcue_private.sync_batches where id = p_batch_id and source = 'xlsx';
  if b.id is null or b.uploaded_by is distinct from v_uid then
    raise exception 'batch not found';
  end if;

  select coalesce(array_agg(btrim(x)), '{}') into v_new_hdr from jsonb_array_elements_text(b.header) x;
  select bb.* into cb
  from kcue_private.sheet_current sc join kcue_private.sync_batches bb on bb.id = sc.batch_id
  where sc.sheet_name = b.sheet_name;
  if cb.id is not null then
    select coalesce(array_agg(btrim(x)), '{}') into v_cur_hdr from jsonb_array_elements_text(cb.header) x;
  else
    v_cur_hdr := '{}';
  end if;

  select coalesce(array_agg(h), '{}') into v_missing_hard from unnest(v_hard) h where not (h = any (v_new_hdr));

  create temp table _pv_n on commit drop as
  select r.o, concat_ws('|', coalesce(btrim(r.o ->> '반'), ''), coalesce(btrim(r.o ->> '번호'), ''), coalesce(btrim(r.o ->> '이름'), ''),
                coalesce(btrim(r.o ->> '대학명'), ''), coalesce(btrim(r.o ->> '모집단위'), ''), coalesce(btrim(r.o ->> '세부유형'), '')) as k,
         r.row_no
  from kcue_private.sync_rows r
  where r.batch_id = b.id and r.o is not null and btrim(coalesce(r.o ->> '이름', '')) <> '';
  create temp table _pv_c on commit drop as
  select r.o, concat_ws('|', coalesce(btrim(r.o ->> '반'), ''), coalesce(btrim(r.o ->> '번호'), ''), coalesce(btrim(r.o ->> '이름'), ''),
                coalesce(btrim(r.o ->> '대학명'), ''), coalesce(btrim(r.o ->> '모집단위'), ''), coalesce(btrim(r.o ->> '세부유형'), '')) as k,
         r.row_no
  from kcue_private.sync_rows r
  where cb.id is not null and r.batch_id = cb.id and r.o is not null and btrim(coalesce(r.o ->> '이름', '')) <> '';

  -- 같은 키가 여럿이면 순번을 붙여 짝짓기
  create temp table _pv_n2 on commit drop as
  select *, k || '#' || row_number() over (partition by k order by row_no) as kk from _pv_n;
  create temp table _pv_c2 on commit drop as
  select *, k || '#' || row_number() over (partition by k order by row_no) as kk from _pv_c;

  select count(*) into v_rows_new from _pv_n2;
  select count(*) into v_rows_cur from _pv_c2;
  select count(*) into v_added   from _pv_n2 n where not exists (select 1 from _pv_c2 c where c.kk = n.kk);
  select count(*) into v_removed from _pv_c2 c where not exists (select 1 from _pv_n2 n where n.kk = c.kk);

  create temp table _pv_diff on commit drop as
  select n.kk,
         n.o ->> '반' as class_no, n.o ->> '번호' as student_no, n.o ->> '이름' as name,
         n.o ->> '대학명' as univ, n.o ->> '모집단위' as dept,
         jsonb_build_object('1단계', btrim(coalesce(c.o ->> '1단계', '')), '최종', btrim(coalesce(c.o ->> '최종단계', '')),
                            '사유', btrim(coalesce(c.o ->> '불합격사유', '')), '후보', btrim(coalesce(c.o ->> '최초후보순위', '')),
                            '번호', btrim(coalesce(c.o ->> 'col_25', '')), '등록', btrim(coalesce(c.o ->> '등록여부', ''))) as old_v,
         jsonb_build_object('1단계', btrim(coalesce(n.o ->> '1단계', '')), '최종', btrim(coalesce(n.o ->> '최종단계', '')),
                            '사유', btrim(coalesce(n.o ->> '불합격사유', '')), '후보', btrim(coalesce(n.o ->> '최초후보순위', '')),
                            '번호', btrim(coalesce(n.o ->> 'col_25', '')), '등록', btrim(coalesce(n.o ->> '등록여부', ''))) as new_v,
         (c.kk is not null) as existed
  from _pv_n2 n left join _pv_c2 c on c.kk = n.kk;

  -- 합불 변경: 빈칸→값(신규) / 값→다른 값(변경) / 값→빈칸(무시됨: 기존 값 유지)
  select count(*) into v_filled from _pv_diff d where d.existed and d.old_v <> d.new_v
    and not exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '');
  select count(*) into v_cleared from _pv_diff d where d.existed and d.old_v <> d.new_v
    and exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '')
    and not exists (select 1 from jsonb_each_text(d.new_v) e where e.value <> '');
  select count(*) into v_changed from _pv_diff d where d.existed and d.old_v <> d.new_v
    and exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '')
    and exists (select 1 from jsonb_each_text(d.new_v) e where e.value <> '');

  select coalesce(jsonb_agg(s), '[]'::jsonb) into v_samples from (
    select jsonb_build_object('반', d.class_no, '번호', d.student_no, '이름', d.name, '대학', d.univ, '모집단위', d.dept,
                              '이전', d.old_v, '이후', d.new_v) as s
    from _pv_diff d where d.existed and d.old_v <> d.new_v
    order by d.kk limit 40
  ) q;

  return jsonb_build_object(
    'sheet_name', b.sheet_name, 'year', b.year, 'as_of', b.as_of, 'file_name', b.file_name,
    'rows_new', v_rows_new, 'rows_current', v_rows_cur,
    'has_current', cb.id is not null, 'current_source', cb.source, 'current_as_of', cb.as_of,
    'missing_required', to_jsonb(v_missing_hard),
    'columns_missing_vs_current', coalesce((select jsonb_agg(h) from unnest(v_cur_hdr) h where h <> '' and not (h = any (v_new_hdr))), '[]'::jsonb),
    'columns_added_vs_current',   coalesce((select jsonb_agg(h) from unnest(v_new_hdr) h where h <> '' and not (h = any (v_cur_hdr))), '[]'::jsonb),
    'rows_added', v_added, 'rows_removed', v_removed,
    'result_filled', v_filled, 'result_changed', v_changed, 'result_cleared_ignored', v_cleared,
    'samples', v_samples
  );
end;
$$;

-- 확정: 필수 열이 있고 행 수가 맞을 때만 현재 시트로 교체
create or replace function public.kcue_staff_sheet_upload_commit(p_batch_id uuid)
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

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = b.sheet_name for update;
  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;
  update kcue_private.sync_batches set status = 'committed', committed_at = now() where id = b.id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (b.sheet_name, b.id, now())
  on conflict (sheet_name) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 현재 + 직전(되돌리기용) 배치만 남김
  delete from kcue_private.sync_batches x
  where x.sheet_name = b.sheet_name and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'xlsx_upload_commit', b.sheet_name,
          jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name, 'as_of', b.as_of));

  return jsonb_build_object('sheet', b.sheet_name, 'rows', v_received, 'year', b.year);
end;
$$;

create or replace function public.kcue_staff_sheet_upload_cancel(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  delete from kcue_private.sync_batches b
  where b.id = p_batch_id and b.status = 'staging' and b.source = 'xlsx' and b.uploaded_by = v_uid;
end;
$$;

-- 직전 업로드로 되돌리기 (시트 데이터만 되돌림 · 이미 기록된 합불 입력 이력은 유지)
create or replace function public.kcue_staff_sheet_upload_rollback(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;
  return kcue_private.rollback_sheet(p_year || '수시');
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 권한: 로그인 사용자(내부에서 허용 목록 재확인)에게만
-- ---------------------------------------------------------------------
revoke execute on function public.kcue_staff_sheet_list()                                              from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_begin(text, jsonb, integer, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_push(uuid, jsonb)                            from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_preview(uuid)                                from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_commit(uuid)                                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_cancel(uuid)                                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_rollback(text)                               from public, anon, authenticated;
grant  execute on function public.kcue_staff_sheet_list()                                              to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_begin(text, jsonb, integer, text, timestamptz) to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_push(uuid, jsonb)                            to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_preview(uuid)                                to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_commit(uuid)                                 to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_cancel(uuid)                                 to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_rollback(text)                               to authenticated;

-- (begin / retire 는 CREATE OR REPLACE 로 기존 권한(anon 허용 · 토큰 검증)이 그대로 유지됨)

commit;
