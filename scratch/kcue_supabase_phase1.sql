-- =====================================================================
-- KCUE 대입통계 Supabase 이전 · 1단계: 원본 시트 미러 + 보안 기반
-- ---------------------------------------------------------------------
-- 실행 위치 : Supabase Dashboard > SQL Editor (postgres 권한) 에서 전체 실행
-- 재실행    : 안전 (IF NOT EXISTS / CREATE OR REPLACE / 권한 재적용)
-- 기존 영향 : 없음. 기존 테이블·정책·함수는 전혀 건드리지 않습니다.
--
-- [보안 설계 요약]
--  1) 데이터는 API에 노출되지 않는 전용 스키마 kcue_private 에만 저장합니다.
--     - anon / authenticated 의 스키마·테이블 권한을 모두 회수하고 RLS도 켭니다(정책 없음 = 전면 차단).
--     - Dashboard > Settings > API > Exposed schemas 에 kcue_private 를 절대 추가하지 마세요.
--  2) 외부에서 접근하는 통로는 public 의 SECURITY DEFINER 함수(RPC)뿐입니다.
--     - 동기화 함수(kcue_sync_*) : 64자리 동기화 토큰(SHA-256 해시만 DB에 저장)이 있어야 실행.
--       Apps Script 에 service_role 키를 넣지 않습니다(유출 시 DB 전체 장악 위험 차단).
--     - 조회 함수(kcue_get_sheet 등) : kcue_private.staff 허용 목록에 있는 Supabase Auth 사용자만.
--       profiles.role / user_metadata 는 사용자가 스스로 바꿀 수 있으므로 권한 판단에 쓰지 않습니다.
--  3) 모든 함수는 search_path = '' 로 고정하고 객체를 스키마까지 명시합니다(검색경로 하이재킹 차단).
--  4) 함수 EXECUTE 권한은 PUBLIC 에서 회수한 뒤 필요한 역할에만 다시 부여합니다.
--  5) 동기화·조회 이력은 kcue_private.audit_log 에 남습니다.
--  6) 게스트(Secret) 링크는 서버 발급 무작위 토큰 + 서버측 만료/회수 판정 + 서버측 신원정보 가림(6절).
-- =====================================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 0. 전용 스키마 (API 비노출)
-- ---------------------------------------------------------------------
create schema if not exists kcue_private;
revoke all on schema kcue_private from public;
revoke all on schema kcue_private from anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------

-- 설정값 (동기화 토큰 해시, 허용된 원본 스프레드시트 ID 등)
create table if not exists kcue_private.settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

-- 통계 데이터 조회 허용 목록 (SQL Editor 에서만 관리)
create table if not exists kcue_private.staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  label      text,
  created_at timestamptz not null default now()
);

-- 시트 단위 동기화 배치
create table if not exists kcue_private.sync_batches (
  id             uuid primary key default gen_random_uuid(),
  sheet_name     text not null check (char_length(sheet_name) between 1 and 100),
  spreadsheet_id text not null,
  mode           text not null check (mode in ('object', 'plain')),
  header         jsonb not null default '[]'::jsonb,
  header2        jsonb,
  expected_rows  integer not null check (expected_rows between 0 and 50000),
  status         text not null default 'staging'
                 check (status in ('staging', 'committed', 'superseded')),
  created_at     timestamptz not null default now(),
  committed_at   timestamptz
);
create index if not exists idx_kcue_sync_batches_sheet_status
  on kcue_private.sync_batches (sheet_name, status, committed_at desc);

-- 시트 행
--  c : 정규화한 원값 배열 (날짜는 yyyy-MM-dd) — 모든 시트
--  o : 기존 암호화 배포가 암호화하던 것과 동일한 행 객체 — 수시/모의 계열 시트(mode = 'object')
--  d : 화면 표시값 배열 — 그 외 평문 시트(mode = 'plain')
create table if not exists kcue_private.sync_rows (
  batch_id uuid    not null references kcue_private.sync_batches(id) on delete cascade,
  row_no   integer not null check (row_no >= 1),
  c        jsonb   not null check (jsonb_typeof(c) = 'array'),
  o        jsonb   check (o is null or jsonb_typeof(o) = 'object'),
  d        jsonb   check (d is null or jsonb_typeof(d) = 'array'),
  primary key (batch_id, row_no)
);

-- 시트별 현재(확정) 배치 포인터
create table if not exists kcue_private.sheet_current (
  sheet_name   text primary key,
  batch_id     uuid not null references kcue_private.sync_batches(id),
  committed_at timestamptz not null
);

-- 감사 로그
create table if not exists kcue_private.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  action     text not null,
  sheet_name text,
  detail     jsonb
);
create index if not exists idx_kcue_audit_log_at on kcue_private.audit_log (at desc);

-- 이중 잠금: 권한 회수 + RLS 활성화(정책 없음)
revoke all on all tables    in schema kcue_private from public, anon, authenticated;
revoke all on all sequences in schema kcue_private from public, anon, authenticated;
alter table kcue_private.settings      enable row level security;
alter table kcue_private.staff         enable row level security;
alter table kcue_private.sync_batches  enable row level security;
alter table kcue_private.sync_rows     enable row level security;
alter table kcue_private.sheet_current enable row level security;
alter table kcue_private.audit_log     enable row level security;

-- 허용된 원본 스프레드시트(대입진학관리 원본)만 동기화 가능
insert into kcue_private.settings (key, value)
values ('source_spreadsheet_id', '1hkgi-WKdbh_cIK1Ctzv3BBxqKLe50DCKAT8cmT9wbWg')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 2. 내부 함수 (kcue_private · API 비노출 · SQL Editor 전용)
-- ---------------------------------------------------------------------

-- 동기화 토큰 검증
create or replace function kcue_private.check_sync_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  select s.value into v_hash from kcue_private.settings s where s.key = 'sync_token_sha256';
  if v_hash is null then
    raise exception 'sync token is not configured' using errcode = '42501';
  end if;
  if p_token is null
     or p_token !~ '^[0-9a-f]{64}$'
     or encode(extensions.digest(p_token, 'sha256'), 'hex') <> v_hash then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
end;
$$;

-- 원본 스프레드시트 ID 검증
create or replace function kcue_private.check_source(p_spreadsheet_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_src text;
begin
  select s.value into v_src from kcue_private.settings s where s.key = 'source_spreadsheet_id';
  if v_src is null or p_spreadsheet_id is null or p_spreadsheet_id <> v_src then
    raise exception 'spreadsheet is not allowed' using errcode = '42501';
  end if;
end;
$$;

-- 허용 목록 사용자 확인 (아니면 예외)
create or replace function kcue_private.require_staff()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not exists (select 1 from kcue_private.staff st where st.user_id = v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- 동기화 토큰 발급/교체 : 평문 토큰은 이 호출 결과로 한 번만 보이고 DB에는 해시만 저장
--   사용: select kcue_private.rotate_sync_token();
create or replace function kcue_private.rotate_sync_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into kcue_private.settings (key, value, updated_at)
  values ('sync_token_sha256', encode(extensions.digest(v_token, 'sha256'), 'hex'), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into kcue_private.audit_log (action, detail)
  values ('rotate_sync_token', jsonb_build_object('note', 'sync token rotated'));
  return v_token;
end;
$$;

-- 시트를 직전 배치로 되돌리기 (문제 발생 시)
--   사용: select kcue_private.rollback_sheet('2027수시');
create or replace function kcue_private.rollback_sheet(p_sheet_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cur  uuid;
  v_prev uuid;
begin
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || p_sheet_name));

  select sc.batch_id into v_cur from kcue_private.sheet_current sc where sc.sheet_name = p_sheet_name;
  if v_cur is null then
    raise exception 'no current batch for %', p_sheet_name;
  end if;

  select b.id into v_prev
  from kcue_private.sync_batches b
  where b.sheet_name = p_sheet_name and b.status = 'superseded' and b.id <> v_cur
  order by b.committed_at desc nulls last
  limit 1;
  if v_prev is null then
    raise exception 'no previous batch for %', p_sheet_name;
  end if;

  update kcue_private.sync_batches set status = 'superseded' where id = v_cur;
  update kcue_private.sync_batches set status = 'committed'  where id = v_prev;
  update kcue_private.sheet_current
     set batch_id = v_prev,
         committed_at = (select b.committed_at from kcue_private.sync_batches b where b.id = v_prev)
   where sheet_name = p_sheet_name;

  insert into kcue_private.audit_log (action, sheet_name, detail)
  values ('rollback', p_sheet_name, jsonb_build_object('from', v_cur, 'to', v_prev));

  return jsonb_build_object('sheet', p_sheet_name, 'from', v_cur, 'to', v_prev);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 동기화 RPC (Apps Script 전용 · anon 키 + 동기화 토큰)
-- ---------------------------------------------------------------------

-- 연결 테스트
create or replace function public.kcue_sync_ping(p_token text, p_spreadsheet_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform kcue_private.check_sync_token(p_token);
  perform kcue_private.check_source(p_spreadsheet_id);
  return jsonb_build_object(
    'ok', true,
    'server_time', now(),
    'synced_sheets', (select count(*) from kcue_private.sheet_current)
  );
end;
$$;

-- 배치 시작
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

  -- 1시간 넘게 확정되지 않은 이 시트의 잔여 staging 배치 정리
  delete from kcue_private.sync_batches b
  where b.sheet_name = p_sheet_name
    and b.status = 'staging'
    and b.created_at < now() - interval '1 hour';

  insert into kcue_private.sync_batches (sheet_name, spreadsheet_id, mode, header, header2, expected_rows)
  values (p_sheet_name, p_spreadsheet_id, p_mode, p_header,
          case when p_header2 is null or jsonb_typeof(p_header2) = 'null' then null else p_header2 end,
          p_expected_rows)
  returning id into v_id;

  return v_id;
end;
$$;

-- 행 전송 (재시도에 안전: 같은 행 번호는 덮어씀)
create or replace function public.kcue_sync_push(p_token text, p_batch_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status  text;
  v_created timestamptz;
  v_count   integer;
begin
  perform kcue_private.check_sync_token(p_token);

  select b.status, b.created_at into v_status, v_created
  from kcue_private.sync_batches b where b.id = p_batch_id;
  if v_status is null or v_status <> 'staging' or v_created < now() - interval '1 hour' then
    raise exception 'batch is not open';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 1000
     or octet_length(p_rows::text) > 8 * 1024 * 1024 then
    raise exception 'invalid rows payload';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'r') is distinct from 'number'
       or jsonb_typeof(e -> 'c') is distinct from 'array'
       or (e ? 'o' and jsonb_typeof(e -> 'o') not in ('object', 'null'))
       or (e ? 'd' and jsonb_typeof(e -> 'd') not in ('array', 'null'))
  ) then
    raise exception 'invalid row shape';
  end if;

  insert into kcue_private.sync_rows (batch_id, row_no, c, o, d)
  select p_batch_id,
         (e ->> 'r')::integer,
         e -> 'c',
         case when jsonb_typeof(e -> 'o') = 'object' then e -> 'o' else null end,
         case when jsonb_typeof(e -> 'd') = 'array'  then e -> 'd' else null end
  from jsonb_array_elements(p_rows) e
  on conflict (batch_id, row_no) do update
    set c = excluded.c, o = excluded.o, d = excluded.d;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 배치 확정 (행 수가 정확히 맞을 때만 교체 → 중간 실패 시 이전 데이터 유지)
create or replace function public.kcue_sync_commit(p_token text, p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sheet    text;
  v_status   text;
  v_expected integer;
  v_received integer;
  v_prev     uuid;
  v_deleted  integer;
begin
  perform kcue_private.check_sync_token(p_token);

  select b.sheet_name into v_sheet from kcue_private.sync_batches b where b.id = p_batch_id;
  if v_sheet is null then
    raise exception 'batch not found';
  end if;

  -- 같은 시트의 동시 확정 직렬화
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || v_sheet));

  select b.status, b.expected_rows into v_status, v_expected
  from kcue_private.sync_batches b where b.id = p_batch_id for update;
  if v_status <> 'staging' then
    raise exception 'batch is not open';
  end if;

  select count(*) into v_received from kcue_private.sync_rows r where r.batch_id = p_batch_id;
  if v_received <> v_expected then
    raise exception 'row count mismatch: expected %, received %', v_expected, v_received;
  end if;

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = v_sheet for update;

  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;

  update kcue_private.sync_batches
     set status = 'committed', committed_at = now()
   where id = p_batch_id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (v_sheet, p_batch_id, now())
  on conflict (sheet_name) do update
    set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 현재 + 직전(롤백용) 배치만 남기고 정리
  delete from kcue_private.sync_batches b
  where b.sheet_name = v_sheet
    and b.id <> p_batch_id
    and (v_prev is null or b.id <> v_prev)
    and (b.status <> 'staging' or b.created_at < now() - interval '1 hour');
  get diagnostics v_deleted = row_count;

  insert into kcue_private.audit_log (action, sheet_name, detail)
  values ('sync_commit', v_sheet, jsonb_build_object('batch', p_batch_id, 'rows', v_received, 'pruned_batches', v_deleted));

  return jsonb_build_object('sheet', v_sheet, 'rows', v_received);
end;
$$;

-- 배치 취소 (전송 중 오류 시)
create or replace function public.kcue_sync_abort(p_token text, p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform kcue_private.check_sync_token(p_token);
  delete from kcue_private.sync_batches b where b.id = p_batch_id and b.status = 'staging';
end;
$$;

-- 원본에서 삭제된 시트 정리 (전체 동기화가 모두 성공했을 때만 Apps Script 가 호출)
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

  select coalesce(array_agg(sc.sheet_name), '{}') into v_retired
  from kcue_private.sheet_current sc
  where not (sc.sheet_name = any (p_keep_sheet_names));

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
-- 4. 조회 RPC (앱 전용 · 허용 목록의 Supabase Auth 사용자만)
-- ---------------------------------------------------------------------

-- 현재 사용자가 허용 목록에 있는지 (화면 분기용 · 정보 노출 없음)
create or replace function public.kcue_is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (select 1 from kcue_private.staff st where st.user_id = auth.uid());
$$;

-- 동기화된 시트 목록
create or replace function public.kcue_list_sheets()
returns table (sheet_name text, mode text, row_count integer, committed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform kcue_private.require_staff();
  return query
    select sc.sheet_name, b.mode, b.expected_rows, sc.committed_at
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    order by sc.sheet_name;
end;
$$;

-- 시트 데이터 조회
create or replace function public.kcue_get_sheet(p_sheet_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_result jsonb;
begin
  v_uid := kcue_private.require_staff();

  select jsonb_build_object(
           'sheet_name',   b.sheet_name,
           'mode',         b.mode,
           'committed_at', b.committed_at,
           'header',       b.header,
           'header2',      b.header2,
           'rows', coalesce((
             select jsonb_agg(jsonb_build_object('r', r.row_no, 'c', r.c, 'o', r.o, 'd', r.d) order by r.row_no)
             from kcue_private.sync_rows r
             where r.batch_id = b.id
           ), '[]'::jsonb)
         )
    into v_result
  from kcue_private.sheet_current sc
  join kcue_private.sync_batches b on b.id = sc.batch_id
  where sc.sheet_name = p_sheet_name;

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'read_sheet', p_sheet_name, jsonb_build_object('found', v_result is not null));

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 실행 권한 (PUBLIC 회수 → 필요한 역할에만 부여)
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.check_sync_token(text)      from public, anon, authenticated;
revoke execute on function kcue_private.check_source(text)          from public, anon, authenticated;
revoke execute on function kcue_private.require_staff()             from public, anon, authenticated;
revoke execute on function kcue_private.rotate_sync_token()         from public, anon, authenticated;
revoke execute on function kcue_private.rollback_sheet(text)        from public, anon, authenticated;

revoke execute on function public.kcue_sync_ping(text, text)                                    from public, anon, authenticated;
revoke execute on function public.kcue_sync_begin(text, text, text, text, jsonb, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.kcue_sync_push(text, uuid, jsonb)                             from public, anon, authenticated;
revoke execute on function public.kcue_sync_commit(text, uuid)                                  from public, anon, authenticated;
revoke execute on function public.kcue_sync_abort(text, uuid)                                   from public, anon, authenticated;
revoke execute on function public.kcue_sync_retire(text, text, text[])                          from public, anon, authenticated;
grant  execute on function public.kcue_sync_ping(text, text)                                    to anon;
grant  execute on function public.kcue_sync_begin(text, text, text, text, jsonb, jsonb, integer) to anon;
grant  execute on function public.kcue_sync_push(text, uuid, jsonb)                             to anon;
grant  execute on function public.kcue_sync_commit(text, uuid)                                  to anon;
grant  execute on function public.kcue_sync_abort(text, uuid)                                   to anon;
grant  execute on function public.kcue_sync_retire(text, text, text[])                          to anon;

revoke execute on function public.kcue_is_staff()            from public, anon, authenticated;
revoke execute on function public.kcue_list_sheets()         from public, anon, authenticated;
revoke execute on function public.kcue_get_sheet(text)       from public, anon, authenticated;
grant  execute on function public.kcue_is_staff()            to authenticated;
grant  execute on function public.kcue_list_sheets()         to authenticated;
grant  execute on function public.kcue_get_sheet(text)       to authenticated;

-- =====================================================================
-- 6. 게스트(Secret) 링크
-- ---------------------------------------------------------------------
--  - 링크 토큰은 서버가 무작위 32바이트로 발급합니다(위조 불가). 만료·회수도 서버가 판정합니다.
--  - 게스트에게는 서버에서 신원정보를 가린 데이터만 보냅니다(브라우저에 실명이 전달되지 않음).
--      stat        (학교 관리자) : 이름 1단계 가림(**동), 반·번호 유지
--      stat_simple (합격자 간단) : 이름 '***', 반 '*'(졸업생 표기는 유지), 번호는 학생별 가명 번호
--      공통                       : 연락처·주소·생년월일·학번·수험번호 등은 빈 값으로 제거
--  - 모듈별로 볼 수 있는 시트를 정규식으로 제한합니다(settings 'guest_sheet_pattern:모듈').
--  - 링크 발급·목록·회수는 허용 목록(staff) 계정만 가능합니다.
--    (토큰 원문은 링크 재복사를 위해 비노출 스키마에 보관하며 staff 만 조회 가능)
-- =====================================================================

create table if not exists kcue_private.guest_links (
  id           uuid primary key default gen_random_uuid(),
  token        text not null,
  token_hash   text not null unique,
  module       text not null check (module in ('stat', 'stat_simple')),
  expires_at   timestamptz not null,
  note         text,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  revoked_by   uuid,
  last_used_at timestamptz,
  use_count    integer not null default 0
);
create index if not exists idx_kcue_guest_links_module on kcue_private.guest_links (module, revoked_at, expires_at);

revoke all on kcue_private.guest_links from public, anon, authenticated;
alter table kcue_private.guest_links enable row level security;

-- 가명 번호용 비밀 salt (설치 시 1회 무작위 생성)
insert into kcue_private.settings (key, value)
values ('guest_pseudonym_salt', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

-- 모듈별 허용 시트 (필요 시 SQL Editor 에서 value 수정)
insert into kcue_private.settings (key, value) values
  ('guest_sheet_pattern:stat',        '.*'),
  ('guest_sheet_pattern:stat_simple', '^[0-9]{4}수시$')
on conflict (key) do nothing;

-- 헤더 → 민감정보 종류 (name / class / num / drop / null)
create or replace function kcue_private.field_kind(p_header text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when h = '' then null
    when h in ('이름', '성명', '학생명', '학생이름', '이전이름', '이전성명', '변경이름', '새이름') then 'name'
    when h in ('학번', '수험번호')
      or h ~ '(전화|연락처|휴대|핸드폰|주소|생년월일|주민|이메일|메일|보호자|학부모|계좌)' then 'drop'
    when h in ('반', '학급', '이전반') then 'class'
    when h in ('번호', '출석번호', '이전번호') then 'num'
    else null
  end
  from (select regexp_replace(coalesce(p_header, ''), '\s+', '', 'g') as h) x;
$$;

-- 학생별 가명 번호 (salt 없이는 역산 불가, 같은 학생은 시트가 달라도 같은 번호)
create or replace function kcue_private.guest_pseudo(p_ident text, p_salt text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select 1000000 + (('x' || substr(encode(extensions.hmac(p_ident, p_salt, 'sha256'), 'hex'), 1, 7))::bit(28))::integer;
$$;

-- 값 1개 가림
create or replace function kcue_private.guest_mask_value(p_kind text, p_val jsonb, p_level text, p_pseudo integer)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  s text;
begin
  if p_kind is null or p_val is null or jsonb_typeof(p_val) = 'null' then
    return p_val;
  end if;
  if p_kind = 'drop' then
    return to_jsonb(''::text);
  end if;

  s := btrim(p_val #>> '{}');
  if s = '' then
    return p_val;
  end if;

  if p_kind = 'name' then
    if p_level = 'full' then return to_jsonb('***'::text); end if;
    if char_length(s) <= 1 then return to_jsonb('*'::text); end if;
    if char_length(s) = 2 then return to_jsonb('**'::text); end if;
    return to_jsonb(repeat('*', char_length(s) - 1) || right(s, 1));
  end if;

  if p_level = 'full' then
    if p_kind = 'class' then
      if s like '%졸업%' then return p_val; end if;
      return to_jsonb('*'::text);
    end if;
    if p_kind = 'num' then
      return to_jsonb(p_pseudo);
    end if;
  end if;

  return p_val;
end;
$$;

-- 행 1개 가림
--  p_keys / p_key_kinds : 객체(o)에서 가릴 키와 종류
--  p_idx  / p_idx_kinds : 배열(o.__row, d)에서 가릴 열 위치(0부터)와 종류
create or replace function kcue_private.guest_mask_row(
  p_o jsonb, p_d jsonb,
  p_keys text[], p_key_kinds text[],
  p_idx integer[], p_idx_kinds text[],
  p_level text, p_salt text,
  out o jsonb, out d jsonb
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  i        integer;
  v_ident  text := '';
  v_pseudo integer := 0;
  v_len    integer;
begin
  o := p_o;
  d := p_d;

  -- 가명 번호용 신원 문자열 (반|번호|이름 순)
  if p_level = 'full' then
    if o is not null then
      for i in 1 .. coalesce(array_length(p_keys, 1), 0) loop
        if p_key_kinds[i] in ('class', 'num', 'name') and o ? p_keys[i] then
          v_ident := v_ident || p_key_kinds[i] || '=' || coalesce(btrim(o ->> p_keys[i]), '') || '|';
        end if;
      end loop;
    elsif d is not null then
      for i in 1 .. coalesce(array_length(p_idx, 1), 0) loop
        if p_idx_kinds[i] in ('class', 'num', 'name') then
          v_ident := v_ident || p_idx_kinds[i] || '=' || coalesce(btrim(d ->> p_idx[i]), '') || '|';
        end if;
      end loop;
    end if;
    v_pseudo := kcue_private.guest_pseudo(v_ident, p_salt);
  end if;

  -- 객체 키 가림
  if o is not null then
    for i in 1 .. coalesce(array_length(p_keys, 1), 0) loop
      if o ? p_keys[i] then
        o := jsonb_set(o, array[p_keys[i]],
                       kcue_private.guest_mask_value(p_key_kinds[i], o -> p_keys[i], p_level, v_pseudo));
      end if;
    end loop;

    -- 모의고사 계열 __row 배열 가림
    if jsonb_typeof(o -> '__row') = 'array' then
      v_len := jsonb_array_length(o -> '__row');
      for i in 1 .. coalesce(array_length(p_idx, 1), 0) loop
        if p_idx[i] < v_len then
          o := jsonb_set(o, array['__row', p_idx[i]::text],
                         kcue_private.guest_mask_value(p_idx_kinds[i], o -> '__row' -> p_idx[i], p_level, v_pseudo));
        end if;
      end loop;
    end if;
  end if;

  -- 표시값 배열 가림 (평문 시트)
  if d is not null and jsonb_typeof(d) = 'array' then
    v_len := jsonb_array_length(d);
    for i in 1 .. coalesce(array_length(p_idx, 1), 0) loop
      if p_idx[i] < v_len then
        d := jsonb_set(d, array[p_idx[i]::text],
                       kcue_private.guest_mask_value(p_idx_kinds[i], d -> p_idx[i], p_level, v_pseudo));
      end if;
    end loop;
  end if;
end;
$$;

-- 게스트 토큰 확인 (유효하지 않으면 예외)
create or replace function kcue_private.guest_link_for(
  p_token text,
  out link_id uuid, out link_module text, out link_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid guest link' using errcode = '42501';
  end if;

  select g.id, g.module, g.expires_at
    into link_id, link_module, link_expires_at
  from kcue_private.guest_links g
  where g.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and g.revoked_at is null
    and g.expires_at > now();

  if link_id is null then
    raise exception 'invalid guest link' using errcode = '42501';
  end if;
end;
$$;

-- [staff] 링크 발급 (기본: 같은 모듈의 기존 링크는 자동 회수)
create or replace function public.kcue_guest_link_create(
  p_module text,
  p_expires_at timestamptz,
  p_note text default null,
  p_revoke_others boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_token text;
  v_id    uuid;
begin
  v_uid := kcue_private.require_staff();

  if p_module is null or p_module not in ('stat', 'stat_simple') then
    raise exception 'invalid module';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '90 days' then
    raise exception 'expires_at must be within 90 days from now';
  end if;

  if coalesce(p_revoke_others, true) then
    update kcue_private.guest_links
       set revoked_at = now(), revoked_by = v_uid
     where module = p_module and revoked_at is null;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into kcue_private.guest_links (token, token_hash, module, expires_at, note, created_by)
  values (v_token, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_module, p_expires_at, left(p_note, 200), v_uid)
  returning id into v_id;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'guest_link_create', jsonb_build_object('link', v_id, 'module', p_module, 'expires_at', p_expires_at));

  return jsonb_build_object('id', v_id, 'token', v_token, 'module', p_module, 'expires_at', p_expires_at);
end;
$$;

-- [staff] 링크 목록 (URL 재복사용)
create or replace function public.kcue_guest_link_list()
returns table (
  id uuid, module text, token text, expires_at timestamptz, note text,
  created_at timestamptz, revoked_at timestamptz, last_used_at timestamptz, use_count integer, is_active boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform kcue_private.require_staff();
  return query
    select g.id, g.module, g.token, g.expires_at, g.note,
           g.created_at, g.revoked_at, g.last_used_at, g.use_count,
           (g.revoked_at is null and g.expires_at > now())
    from kcue_private.guest_links g
    order by g.created_at desc
    limit 200;
end;
$$;

-- [staff] 링크 1개 회수
create or replace function public.kcue_guest_link_revoke(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_n   integer;
begin
  v_uid := kcue_private.require_staff();
  update kcue_private.guest_links
     set revoked_at = now(), revoked_by = v_uid
   where id = p_id and revoked_at is null;
  get diagnostics v_n = row_count;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'guest_link_revoke', jsonb_build_object('link', p_id, 'revoked', v_n));
  return v_n > 0;
end;
$$;

-- [staff] 모듈의 모든 링크 회수 (관리자 화면에서 Secret 토글 OFF 시 호출)
create or replace function public.kcue_guest_link_revoke_module(p_module text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_n   integer;
begin
  v_uid := kcue_private.require_staff();
  update kcue_private.guest_links
     set revoked_at = now(), revoked_by = v_uid
   where module = p_module and revoked_at is null;
  get diagnostics v_n = row_count;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'guest_link_revoke_module', jsonb_build_object('module', p_module, 'revoked', v_n));
  return v_n;
end;
$$;

-- [게스트] 링크 확인 (라우터 진입 시)
create or replace function public.kcue_guest_verify(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_module  text;
  v_expires timestamptz;
  v_revoked timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  select g.module, g.expires_at, g.revoked_at
    into v_module, v_expires, v_revoked
  from kcue_private.guest_links g
  where g.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if v_module is null then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  elsif v_revoked is not null then
    return jsonb_build_object('valid', false, 'reason', 'revoked');
  elsif v_expires <= now() then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;

  return jsonb_build_object('valid', true, 'module', v_module, 'expires_at', v_expires);
end;
$$;

-- [게스트] 볼 수 있는 시트 목록
create or replace function public.kcue_guest_list_sheets(p_token text)
returns table (sheet_name text, mode text, committed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link    record;
  v_pattern text;
begin
  select * into v_link from kcue_private.guest_link_for(p_token);
  select s.value into v_pattern from kcue_private.settings s where s.key = 'guest_sheet_pattern:' || v_link.link_module;
  v_pattern := coalesce(v_pattern, '^$');

  return query
    select sc.sheet_name, b.mode, sc.committed_at
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where sc.sheet_name ~ v_pattern
    order by sc.sheet_name;
end;
$$;

-- [게스트] 시트 데이터 (서버에서 가린 값만)
create or replace function public.kcue_guest_get_sheet(p_token text, p_sheet_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link      record;
  v_pattern   text;
  v_level     text;
  v_salt      text;
  v_batch     record;
  v_keys      text[]    := '{}';
  v_key_kinds text[]    := '{}';
  v_idx       integer[] := '{}';
  v_idx_kinds text[]    := '{}';
  v_rows      jsonb;
  h           record;
  v_kind      text;
  v_top       text;
  v_sub       text;
begin
  select * into v_link from kcue_private.guest_link_for(p_token);

  select s.value into v_pattern from kcue_private.settings s where s.key = 'guest_sheet_pattern:' || v_link.link_module;
  v_pattern := coalesce(v_pattern, '^$');
  if p_sheet_name is null or p_sheet_name !~ v_pattern then
    raise exception 'sheet not allowed' using errcode = '42501';
  end if;

  v_level := case when v_link.link_module = 'stat_simple' then 'full' else 'last' end;
  select s.value into v_salt from kcue_private.settings s where s.key = 'guest_pseudonym_salt';
  if v_salt is null then
    raise exception 'guest salt is not configured';
  end if;

  select b.id, b.sheet_name, b.mode, b.header, b.header2, b.committed_at
    into v_batch
  from kcue_private.sheet_current sc
  join kcue_private.sync_batches b on b.id = sc.batch_id
  where sc.sheet_name = p_sheet_name;

  if v_batch.id is null then
    return null;
  end if;

  -- 헤더에서 가릴 열/키 목록을 1회 계산
  for h in
    select (x.ord - 1)::integer as idx, btrim(x.value #>> '{}') as top
    from jsonb_array_elements(v_batch.header) with ordinality x(value, ord)
  loop
    v_kind := kcue_private.field_kind(h.top);
    if v_kind is not null then
      v_idx       := v_idx || h.idx;
      v_idx_kinds := v_idx_kinds || v_kind;
      v_top := h.top;
      v_keys      := v_keys || v_top;
      v_key_kinds := v_key_kinds || v_kind;
      if v_batch.header2 is not null and jsonb_typeof(v_batch.header2) = 'array' then
        v_sub := btrim(coalesce(v_batch.header2 ->> h.idx, ''));
        if v_sub <> '' then
          v_keys      := v_keys || (v_top || '_' || v_sub);
          v_key_kinds := v_key_kinds || v_kind;
        end if;
      end if;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('r', r.row_no, 'o', m.o, 'd', m.d) order by r.row_no), '[]'::jsonb)
    into v_rows
  from kcue_private.sync_rows r
  cross join lateral kcue_private.guest_mask_row(
    case when v_batch.mode = 'object' then r.o else null end,
    case when v_batch.mode = 'plain'  then r.d else null end,
    v_keys, v_key_kinds, v_idx, v_idx_kinds, v_level, v_salt
  ) m
  where r.batch_id = v_batch.id;

  update kcue_private.guest_links
     set last_used_at = now(), use_count = use_count + 1
   where id = v_link.link_id;

  insert into kcue_private.audit_log (action, sheet_name, detail)
  values ('guest_read', p_sheet_name, jsonb_build_object('link', v_link.link_id, 'module', v_link.link_module));

  return jsonb_build_object(
    'sheet_name',   v_batch.sheet_name,
    'mode',         v_batch.mode,
    'committed_at', v_batch.committed_at,
    'header',       v_batch.header,
    'header2',      v_batch.header2,
    'rows',         v_rows
  );
end;
$$;

-- 게스트 링크 실행 권한
revoke execute on function kcue_private.field_kind(text)                                         from public, anon, authenticated;
revoke execute on function kcue_private.guest_pseudo(text, text)                                 from public, anon, authenticated;
revoke execute on function kcue_private.guest_mask_value(text, jsonb, text, integer)             from public, anon, authenticated;
revoke execute on function kcue_private.guest_mask_row(jsonb, jsonb, text[], text[], integer[], text[], text, text) from public, anon, authenticated;
revoke execute on function kcue_private.guest_link_for(text)                                     from public, anon, authenticated;

revoke execute on function public.kcue_guest_link_create(text, timestamptz, text, boolean) from public, anon, authenticated;
revoke execute on function public.kcue_guest_link_list()                                   from public, anon, authenticated;
revoke execute on function public.kcue_guest_link_revoke(uuid)                             from public, anon, authenticated;
revoke execute on function public.kcue_guest_link_revoke_module(text)                      from public, anon, authenticated;
grant  execute on function public.kcue_guest_link_create(text, timestamptz, text, boolean) to authenticated;
grant  execute on function public.kcue_guest_link_list()                                   to authenticated;
grant  execute on function public.kcue_guest_link_revoke(uuid)                             to authenticated;
grant  execute on function public.kcue_guest_link_revoke_module(text)                      to authenticated;

revoke execute on function public.kcue_guest_verify(text)               from public, anon, authenticated;
revoke execute on function public.kcue_guest_list_sheets(text)          from public, anon, authenticated;
revoke execute on function public.kcue_guest_get_sheet(text, text)      from public, anon, authenticated;
grant  execute on function public.kcue_guest_verify(text)               to anon, authenticated;
grant  execute on function public.kcue_guest_list_sheets(text)          to anon, authenticated;
grant  execute on function public.kcue_guest_get_sheet(text, text)      to anon, authenticated;

commit;

-- PostgREST 스키마 캐시 갱신
notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 후 SQL Editor 에서 1회 수행]
--
-- (1) 동기화 토큰 발급 — 결과 64자리 값을 Apps Script '연결 설정'에 입력. 다시 볼 수 없으니 바로 복사.
--     select kcue_private.rotate_sync_token();
--
-- (2) 통계 조회 허용 계정 등록 — 실제 사용하는 관리자/교사 이메일로 바꿔서 실행
--     insert into kcue_private.staff (user_id, label)
--     select id, '관리자' from auth.users where email = 'admin@ggomrecommend.ggomcode'
--     on conflict (user_id) do nothing;
--
--     등록 확인:  select s.label, u.email from kcue_private.staff s join auth.users u on u.id = s.user_id;
--     권한 회수:  delete from kcue_private.staff where user_id = (select id from auth.users where email = '...');
--
-- (3) 점검 쿼리
--     select sheet_name, committed_at from kcue_private.sheet_current order by 1;
--     select at, action, sheet_name, detail from kcue_private.audit_log order by at desc limit 50;
--
-- (4) 문제 시 특정 시트를 직전 동기화본으로 되돌리기
--     select kcue_private.rollback_sheet('2027수시');
--
-- (5) 토큰 유출이 의심되면 즉시 (1)을 다시 실행해 교체 → 이전 토큰은 바로 무효
--
-- (6) 게스트(Secret) 링크 — 평소에는 앱의 관리자 화면에서 발급/회수합니다(앱 연동은 다음 단계).
--     SQL Editor 에서 직접 확인·회수할 때:
--     select id, module, expires_at, revoked_at, last_used_at, use_count from kcue_private.guest_links order by created_at desc;
--     update kcue_private.guest_links set revoked_at = now() where module = 'stat_simple' and revoked_at is null;  -- 모듈 전체 회수
--
--     게스트가 볼 수 있는 시트 범위 변경 (정규식):
--     update kcue_private.settings set value = '^[0-9]{4}수시$' where key = 'guest_sheet_pattern:stat_simple';
--     update kcue_private.settings set value = '.*'             where key = 'guest_sheet_pattern:stat';
--
--     가림 결과 미리보기 (실제 게스트가 받는 값 확인용, SQL Editor 에서만):
--     select r.row_no, m.o
--     from kcue_private.sheet_current sc
--     join kcue_private.sync_batches b on b.id = sc.batch_id
--     join kcue_private.sync_rows r on r.batch_id = b.id
--     cross join lateral kcue_private.guest_mask_row(r.o, null,
--          array['이름','반','번호'], array['name','class','num'], '{}', '{}', 'full',
--          (select value from kcue_private.settings where key = 'guest_pseudonym_salt')) m
--     where sc.sheet_name = '2027수시' and r.o is not null
--     limit 5;
-- =====================================================================
