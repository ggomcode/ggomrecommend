-- =====================================================================
-- KCUE 대입통계 Supabase · 22단계: 구글 시트 대신 xlsx 로 관리하는 자료 (모의결과 등)
-- ---------------------------------------------------------------------
-- 대상 (학년도별 YYYY):
--   YYYY대입전형자료전송 · YYYY모의결과 · YYYY모의가채점 · YYYY모의등급컷 · YYYY수능최저 · 수능최저충족률
-- 방식
--   · 지금까지 Apps Script 가 구글 시트를 Supabase 로 복사해 두던 그 자리(sheet_current / sync_batches / sync_rows)를
--     그대로 쓰되, 앞으로는 관리자 화면에서 xlsx 로 올림 (source = 'xlsx')
--   · 이 SQL 을 실행하면 지금 Supabase 에 있는 위 시트들의 현재본을 'xlsx 관리'로 넘겨받음
--     → 그 뒤로는 구글 시트 동기화(Apps Script)가 덮어쓰지 못함 (2027수시 xlsx 업로드와 같은 규칙)
--   · 올리기: begin → push(여러 번) → commit. 직전 본 하나를 남겨 [되돌리기] 가능
--   · 화면은 이 자료를 kcue_get_sheet / kcue_guest_get_sheet 로 읽음 (구글 시트를 읽지 않음)
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 선행: 11단계(xlsx 업로드)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. xlsx 로 관리하는 시트 이름 규칙
-- ---------------------------------------------------------------------
insert into kcue_private.settings (key, value, updated_at)
values ('sheets:managed_pattern',
        '^([0-9]{4}(대입전형자료전송|모의결과|모의가채점|모의등급컷|수능최저)|수능최저충족률)$', now())
on conflict (key) do update set value = excluded.value, updated_at = now();

create or replace function kcue_private.is_managed_sheet(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_name, '') ~ coalesce((select s.value from kcue_private.settings s where s.key = 'sheets:managed_pattern'), '^$');
$$;
revoke execute on function kcue_private.is_managed_sheet(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 지금 Supabase 에 있는 현재본을 xlsx 관리로 넘겨받기 (구글 시트 동기화가 더는 못 덮어씀)
-- ---------------------------------------------------------------------
update kcue_private.sync_batches b
   set source = 'xlsx',
       year = coalesce(b.year, substring(b.sheet_name from '^[0-9]{4}')),
       as_of = coalesce(b.as_of, b.committed_at),
       file_name = coalesce(b.file_name, '(구글 시트에서 넘겨받음)')
  from kcue_private.sheet_current sc
 where sc.batch_id = b.id
   and kcue_private.is_managed_sheet(sc.sheet_name)
   and b.source = 'gas';

-- ---------------------------------------------------------------------
-- 3. 목록 (관리 화면용)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_tab_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'sheet_name', sc.sheet_name, 'mode', b.mode, 'source', b.source,
             'rows', (select count(*) from kcue_private.sync_rows r where r.batch_id = b.id),
             'committed_at', sc.committed_at, 'file_name', b.file_name,
             'has_prev', exists (select 1 from kcue_private.sync_batches x
                                 where x.sheet_name = sc.sheet_name and x.status = 'superseded' and x.id <> b.id))
           order by sc.sheet_name)
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where kcue_private.is_managed_sheet(sc.sheet_name)
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 올리기: begin
--    p_mode: 모의·가채점 계열은 'object'(행 객체 o 포함), 그 밖은 'plain'(표시값 d 포함)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_tab_upload_begin(
  p_sheet_name    text,
  p_header        jsonb,
  p_header2       jsonb,
  p_expected_rows integer,
  p_file_name     text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := kcue_private.require_staff();
  v_id   uuid;
  v_mode text;
begin
  if not kcue_private.is_managed_sheet(p_sheet_name) then
    raise exception '올릴 수 없는 자료 이름입니다: %', p_sheet_name;
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'array' or jsonb_array_length(p_header) = 0 or jsonb_array_length(p_header) > 500 then
    raise exception '머리글이 올바르지 않습니다';
  end if;
  if p_header2 is not null and jsonb_typeof(p_header2) not in ('array', 'null') then
    raise exception '두 번째 머리글이 올바르지 않습니다';
  end if;
  if p_expected_rows is null or p_expected_rows < 1 or p_expected_rows > 30000 then
    raise exception '행 수가 올바르지 않습니다 (1~30000)';
  end if;

  v_mode := case when p_sheet_name ~ '(모의결과|모의가채점)' then 'object' else 'plain' end;
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || p_sheet_name));

  -- 1시간 넘게 방치된 내 올리기 정리
  delete from kcue_private.sync_batches b
  where b.sheet_name = p_sheet_name and b.status = 'staging' and b.created_at < now() - interval '1 hour';

  insert into kcue_private.sync_batches
    (sheet_name, spreadsheet_id, mode, header, header2, expected_rows, year, source, as_of, file_name, uploaded_by)
  values
    (p_sheet_name, 'xlsx-upload', v_mode, p_header,
     case when p_header2 is null or jsonb_typeof(p_header2) = 'null' then null else p_header2 end,
     p_expected_rows, substring(p_sheet_name from '^[0-9]{4}'), 'xlsx', now(),
     left(coalesce(p_file_name, ''), 200), v_uid)
  returning id into v_id;
  return v_id;
end;
$$;

-- push: [{r, c:[...], o:{...}|null, d:[...]|null}, ...] (500줄 이내씩)
create or replace function public.kcue_staff_tab_upload_push(p_batch_id uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  b     record;
  v_n   integer;
begin
  select * into b from kcue_private.sync_batches x where x.id = p_batch_id;
  if b.id is null or b.status <> 'staging' or b.source <> 'xlsx' or b.uploaded_by is distinct from v_uid
     or b.created_at < now() - interval '1 hour' or not kcue_private.is_managed_sheet(b.sheet_name) then
    raise exception 'batch is not open';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500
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
  select p_batch_id, (e ->> 'r')::integer, e -> 'c',
         case when jsonb_typeof(e -> 'o') = 'object' then e -> 'o' end,
         case when jsonb_typeof(e -> 'd') = 'array' then e -> 'd' end
  from jsonb_array_elements(p_rows) e
  on conflict (batch_id, row_no) do update set c = excluded.c, o = excluded.o, d = excluded.d;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- commit: 행 수가 맞으면 현재본 교체 (직전 본 하나만 남김)
create or replace function public.kcue_staff_tab_upload_commit(p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := kcue_private.require_staff();
  b          record;
  v_prev     uuid;
  v_received integer;
begin
  select * into b from kcue_private.sync_batches where id = p_batch_id and source = 'xlsx';
  if b.id is null or b.uploaded_by is distinct from v_uid or not kcue_private.is_managed_sheet(b.sheet_name) then
    raise exception 'batch not found';
  end if;
  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || b.sheet_name));
  select * into b from kcue_private.sync_batches where id = p_batch_id for update;
  if b.status <> 'staging' then raise exception 'batch is not open'; end if;

  select count(*) into v_received from kcue_private.sync_rows r where r.batch_id = b.id;
  if v_received <> b.expected_rows then
    raise exception '받은 행 수가 다릅니다: 예상 %, 받음 %', b.expected_rows, v_received;
  end if;

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = b.sheet_name for update;
  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;
  update kcue_private.sync_batches set status = 'committed', committed_at = now() where id = b.id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (b.sheet_name, b.id, now())
  on conflict (sheet_name) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 현재 + 직전(되돌리기용)만 남김
  delete from kcue_private.sync_batches x
  where x.sheet_name = b.sheet_name and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'tab_upload_commit', b.sheet_name, jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name));

  -- 지원 건·통계 다시 계산 (전송자료가 바뀌면 지원 건이, 모의 성적이 바뀌면 최저 판정 자료가 바뀜)
  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

  return jsonb_build_object('sheet', b.sheet_name, 'rows', v_received);
end;
$$;

create or replace function public.kcue_staff_tab_upload_cancel(p_batch_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := kcue_private.require_staff();
begin
  delete from kcue_private.sync_batches b
  where b.id = p_batch_id and b.status = 'staging' and b.source = 'xlsx' and b.uploaded_by = v_uid;
end;
$$;

-- 되돌리기: 직전 본으로
create or replace function public.kcue_staff_tab_upload_rollback(p_sheet_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_res jsonb;
begin
  if not kcue_private.is_managed_sheet(p_sheet_name) then raise exception '되돌릴 수 없는 자료 이름입니다'; end if;
  v_res := kcue_private.rollback_sheet(p_sheet_name);
  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return coalesce(v_res, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 권한
-- ---------------------------------------------------------------------
revoke execute on function public.kcue_staff_tab_list()                                        from public, anon, authenticated;
revoke execute on function public.kcue_staff_tab_upload_begin(text, jsonb, jsonb, integer, text) from public, anon, authenticated;
revoke execute on function public.kcue_staff_tab_upload_push(uuid, jsonb)                      from public, anon, authenticated;
revoke execute on function public.kcue_staff_tab_upload_commit(uuid)                           from public, anon, authenticated;
revoke execute on function public.kcue_staff_tab_upload_cancel(uuid)                           from public, anon, authenticated;
revoke execute on function public.kcue_staff_tab_upload_rollback(text)                         from public, anon, authenticated;
grant  execute on function public.kcue_staff_tab_list()                                        to authenticated;
grant  execute on function public.kcue_staff_tab_upload_begin(text, jsonb, jsonb, integer, text) to authenticated;
grant  execute on function public.kcue_staff_tab_upload_push(uuid, jsonb)                      to authenticated;
grant  execute on function public.kcue_staff_tab_upload_commit(uuid)                           to authenticated;
grant  execute on function public.kcue_staff_tab_upload_cancel(uuid)                           to authenticated;
grant  execute on function public.kcue_staff_tab_upload_rollback(text)                         to authenticated;

commit;
