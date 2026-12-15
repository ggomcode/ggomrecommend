-- =====================================================================
-- 학년도 보관함 (학교장추천 · 농어촌) · 6단계
-- ---------------------------------------------------------------------
-- 전제   : kcue_supabase_phase1.sql 실행 완료 (kcue_private 스키마 · staff 허용 목록 · audit_log)
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 기존 영향: 없음. 기존 테이블·정책은 건드리지 않고, 보관용 테이블과 함수만 추가합니다.
--
-- [동작]
--  - 초기화 직전에 해당 시스템의 테이블 전체를 '그 학년도 자료'로 통째 복사해 둡니다.
--    (행을 JSON 그대로 저장하므로 나중에 칸이 바뀌어도 보관본은 그대로 남음)
--  - 학교장추천(principal): applications, universities, regional_recommendations, timeline_rounds,
--                           enrolled_students, config(키·토큰·비밀번호 항목 제외), audit_logs
--  - 농어촌(rural)        : rural_applications, rural_tracks, student_rural_eligibility,
--                           student_rural_addresses, student_academic_records, rural_signatures,
--                           enrolled_students
--  - 화면은 보관 실패 시 초기화를 진행하지 않습니다(보관 → 성공해야 삭제).
--
-- [보안]
--  - 보관 자료는 API 비노출 스키마 kcue_private 에만 저장 (anon/authenticated 권한 회수 + RLS 전면 차단)
--  - 만들기·조회·삭제는 kcue_private.staff 허용 목록 계정만 (require_staff)
--  - config 의 API 키·토큰·비밀번호 류는 보관하지 않음
--  - 만들기·삭제는 kcue_private.audit_log 에 기록
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------
create table if not exists kcue_private.year_archives (
  id            uuid primary key default gen_random_uuid(),
  module        text not null check (module in ('principal', 'rural')),
  academic_year text not null check (academic_year ~ '^[0-9]{4}$'),
  reason        text check (reason is null or char_length(reason) <= 200),
  created_at    timestamptz not null default now(),
  created_by    uuid,
  counts        jsonb not null default '{}'::jsonb
);
create index if not exists idx_kcue_year_archives_module on kcue_private.year_archives (module, academic_year, created_at desc);

create table if not exists kcue_private.year_archive_rows (
  archive_id uuid    not null references kcue_private.year_archives(id) on delete cascade,
  table_name text    not null,
  row_no     integer not null,
  row        jsonb   not null,
  primary key (archive_id, table_name, row_no)
);

revoke all on kcue_private.year_archives     from public, anon, authenticated;
revoke all on kcue_private.year_archive_rows from public, anon, authenticated;
alter table kcue_private.year_archives     enable row level security;
alter table kcue_private.year_archive_rows enable row level security;

-- ---------------------------------------------------------------------
-- 2. 내부 함수
-- ---------------------------------------------------------------------
create or replace function kcue_private.year_archive_tables(p_module text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_module
    when 'principal' then array['applications', 'universities', 'regional_recommendations', 'timeline_rounds',
                                'enrolled_students', 'config', 'audit_logs']
    when 'rural'     then array['rural_applications', 'rural_tracks', 'student_rural_eligibility',
                                'student_rural_addresses', 'student_academic_records', 'rural_signatures',
                                'enrolled_students']
  end;
$$;

-- 보관 실행 (화면에서는 public.kcue_year_archive_create 로만 호출)
create or replace function kcue_private.year_archive_snapshot(p_module text, p_year text, p_reason text, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tables text[] := kcue_private.year_archive_tables(p_module);
  v_id     uuid;
  v_counts jsonb := '{}'::jsonb;
  t        text;
  n        integer;
begin
  if v_tables is null then raise exception 'invalid module'; end if;
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;

  -- 같은 시스템 보관이 동시에 두 번 돌지 않게
  perform pg_advisory_xact_lock(hashtext('kcue_year_archive:' || p_module));

  insert into kcue_private.year_archives (module, academic_year, reason, created_by)
  values (p_module, p_year, left(nullif(btrim(coalesce(p_reason, '')), ''), 200), p_actor)
  returning id into v_id;

  foreach t in array v_tables loop
    if to_regclass('public.' || t) is null then
      v_counts := v_counts || jsonb_build_object(t, null);
      continue;
    end if;
    if t = 'config' then
      execute format(
        'insert into kcue_private.year_archive_rows (archive_id, table_name, row_no, row)
         select $1, %L, row_number() over (order by x.key), to_jsonb(x)
         from public.config x
         where x.key !~* %L', t, '(api[_-]?key|key$|token|secret|password|passwd|credential)')
      using v_id;
    else
      execute format(
        'insert into kcue_private.year_archive_rows (archive_id, table_name, row_no, row)
         select $1, %L, row_number() over (), to_jsonb(x) from public.%I x', t, t)
      using v_id;
    end if;
    get diagnostics n = row_count;
    v_counts := v_counts || jsonb_build_object(t, n);
  end loop;

  update kcue_private.year_archives set counts = v_counts where id = v_id;

  insert into kcue_private.audit_log (actor, action, detail)
  values (p_actor, 'year_archive_create',
          jsonb_build_object('id', v_id, 'module', p_module, 'year', p_year, 'reason', p_reason, 'counts', v_counts));

  return jsonb_build_object('id', v_id, 'module', p_module, 'academic_year', p_year, 'counts', v_counts);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 화면용 RPC (허용 목록 교사만)
-- ---------------------------------------------------------------------

-- 지금 보관
create or replace function public.kcue_year_archive_create(p_module text, p_year text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
begin
  return kcue_private.year_archive_snapshot(p_module, p_year, p_reason, v_uid);
end;
$$;

-- 보관 목록 (자료 본문은 내려주지 않음)
create or replace function public.kcue_year_archive_list(p_module text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  if kcue_private.year_archive_tables(p_module) is null then raise exception 'invalid module'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', a.id, 'module', a.module, 'academic_year', a.academic_year, 'reason', a.reason,
             'created_at', a.created_at, 'counts', a.counts) order by a.academic_year desc, a.created_at desc), '[]'::jsonb)
    from kcue_private.year_archives a
    where a.module = p_module
  );
end;
$$;

-- 보관본의 한 테이블 행 전체
create or replace function public.kcue_year_archive_rows(p_archive_id uuid, p_table text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_module text;
begin
  perform kcue_private.require_staff();
  select a.module into v_module from kcue_private.year_archives a where a.id = p_archive_id;
  if v_module is null then raise exception '보관본을 찾을 수 없습니다'; end if;
  if not (p_table = any (kcue_private.year_archive_tables(v_module))) then raise exception 'invalid table'; end if;

  insert into kcue_private.audit_log (actor, action, detail)
  values (auth.uid(), 'year_archive_read', jsonb_build_object('id', p_archive_id, 'table', p_table));

  return (
    select coalesce(jsonb_agg(r.row order by r.row_no), '[]'::jsonb)
    from kcue_private.year_archive_rows r
    where r.archive_id = p_archive_id and r.table_name = p_table
  );
end;
$$;

-- 보관본 삭제 (보존 기간이 지난 자료 정리용)
create or replace function public.kcue_year_archive_delete(p_archive_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  a record;
begin
  select * into a from kcue_private.year_archives where id = p_archive_id;
  if a.id is null then raise exception '보관본을 찾을 수 없습니다'; end if;
  delete from kcue_private.year_archives where id = p_archive_id;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'year_archive_delete',
          jsonb_build_object('id', a.id, 'module', a.module, 'year', a.academic_year, 'created_at', a.created_at, 'counts', a.counts));
  return jsonb_build_object('status', 'deleted');
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.year_archive_tables(text)                   from public, anon, authenticated;
revoke execute on function kcue_private.year_archive_snapshot(text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.kcue_year_archive_create(text, text, text)       from public, anon, authenticated;
revoke execute on function public.kcue_year_archive_list(text)                      from public, anon, authenticated;
revoke execute on function public.kcue_year_archive_rows(uuid, text)                from public, anon, authenticated;
revoke execute on function public.kcue_year_archive_delete(uuid)                    from public, anon, authenticated;
grant  execute on function public.kcue_year_archive_create(text, text, text)       to authenticated;
grant  execute on function public.kcue_year_archive_list(text)                      to authenticated;
grant  execute on function public.kcue_year_archive_rows(uuid, text)                to authenticated;
grant  execute on function public.kcue_year_archive_delete(uuid)                    to authenticated;

commit;

notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 후 확인]
-- (1) 지금 바로 2027 자료 첫 보관 (SQL Editor 에서는 허용 목록 검사 없이 내부 함수로)
--     select kcue_private.year_archive_snapshot('principal', '2027', '최초 보관(SQL Editor)', null);
--     select kcue_private.year_archive_snapshot('rural',     '2027', '최초 보관(SQL Editor)', null);
-- (2) 보관 목록
--     select module, academic_year, created_at, counts from kcue_private.year_archives order by created_at desc;
-- =====================================================================
