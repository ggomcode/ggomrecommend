-- =====================================================================
-- 출석부 개인별 시간표 · 개인별 출결특기사항 (구글 시트 '시간표'·'출결사항' 탭 대신 Supabase)
-- ---------------------------------------------------------------------
--  public.rollbook_timetables    : 학교 배포 개인별 시간표 xlsx(B:H 블록)를 학생당 한 줄로 (학사 학년도별)
--      slots = {"월1":{"s":"영독","t":"이재철","r":"3-1"}, ...}  s 과목, t 교사, r 교실
--  public.rollbook_student_notes : 학적변동·특수·순회·위탁·파스·현체·학교행사·정기출결·메모 (기간별)
--
--  · 학생 이름·특수교육 대상 등 민감 정보 → 표를 직접 읽을 수 없음 (RLS, 정책 없음)
--  · 읽기: rollbook_get_roster — 출석부와 같은 권한(로그인 교사·관리자 또는 출석부 Secret 링크) 또는 관리 계정
--  · 쓰기: 대입통계 허용 목록(kcue_private.staff) 관리 계정만
--  · 시간표 올리기는 그 학년도 전체 교체, 직전 본 하나를 남겨 되돌리기 가능
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 전체 실행 (재실행 안전)
-- 선행: kcue_private.require_staff(), public._is_rollbook_authorized(text) (rollbook_records_supabase.sql)
-- =====================================================================

begin;

create schema if not exists rollbook_private;
revoke all on schema rollbook_private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- [1] 표
-- ---------------------------------------------------------------------
create table if not exists public.rollbook_timetables (
  school_year integer not null,
  student_id  text    not null check (student_id ~ '^\d{5}$'),
  ban         integer,
  num         integer,
  name        text,
  slots       jsonb   not null default '{}'::jsonb,
  sort_no     integer not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (school_year, student_id)
);

create table if not exists public.rollbook_student_notes (
  id           bigint generated always as identity primary key,
  school_year  integer not null,
  student_id   text    not null check (student_id ~ '^\d{5}$'),
  student_name text,
  kind         text    not null check (kind in ('학적변동', '특수', '순회', '위탁', '파스', '현체', '학교행사', '정기출결', '메모')),
  sub_type     text,      -- 학적변동: 자퇴·전출·유예·전입·재입학 … / 정기출결: 미인정·질병·기타·인정(체험)·인정(공결)·생리
  start_date   date,
  end_date     date,
  weekdays     text,      -- 정기출결: '월,수'
  time_text    text,      -- 정기출결: '결석' | '5교시 조퇴' | '2교시 지각'
  lunch        text,      -- 정기출결: 'X' = 그날 급식 안 먹음
  memo         text,
  updated_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists rollbook_student_notes_year on public.rollbook_student_notes (school_year, student_id);

create table if not exists rollbook_private.timetables_prev (
  school_year integer primary key,
  rows        jsonb   not null,
  saved_at    timestamptz not null default now()
);

alter table public.rollbook_timetables    enable row level security;
alter table public.rollbook_student_notes enable row level security;
revoke all on public.rollbook_timetables    from anon, authenticated;
revoke all on public.rollbook_student_notes from anon, authenticated;

-- ---------------------------------------------------------------------
-- [2] 출석부 읽기 (출석부와 같은 권한)
-- ---------------------------------------------------------------------
create or replace function public.rollbook_get_roster(p_year integer default null, p_secret_token text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_year integer;
begin
  -- NULL 이 나와도 막히도록 coalesce (if not NULL 은 통과돼 버림)
  if not coalesce(
    exists (select 1 from kcue_private.staff st where st.user_id = auth.uid())
    or public._is_rollbook_authorized(p_secret_token), false
  ) then
    raise exception 'rollbook_unauthorized' using errcode = '42501';
  end if;
  v_year := coalesce(p_year, (select max(t.school_year) from public.rollbook_timetables t));
  if v_year is null then
    return jsonb_build_object('year', null, 'timetables', '[]'::jsonb, 'notes', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'year', v_year,
    'timetables', coalesce((
      select jsonb_agg(jsonb_build_object('student_id', t.student_id, 'ban', t.ban, 'num', t.num, 'name', t.name, 'slots', t.slots)
                       order by t.student_id)
        from public.rollbook_timetables t where t.school_year = v_year), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'student_id', n.student_id, 'student_name', n.student_name, 'kind', n.kind, 'sub_type', n.sub_type,
               'start_date', n.start_date, 'end_date', n.end_date, 'weekdays', n.weekdays,
               'time_text', n.time_text, 'lunch', n.lunch, 'memo', n.memo) order by n.student_id, n.start_date nulls first, n.id)
        from public.rollbook_student_notes n where n.school_year = v_year and n.kind <> '메모'), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- [3] 시간표 관리 (관리 계정)
-- ---------------------------------------------------------------------
create or replace function public.rollbook_staff_timetable_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(x order by (x->>'year')::integer desc)
    from (
      select jsonb_build_object(
               'year', k.y,
               'rows', (select count(*) from public.rollbook_timetables t where t.school_year = k.y),
               'updated_at', (select max(t.updated_at) from public.rollbook_timetables t where t.school_year = k.y),
               'has_prev', exists (select 1 from rollbook_private.timetables_prev p where p.school_year = k.y),
               'prev_rows', (select jsonb_array_length(p.rows) from rollbook_private.timetables_prev p where p.school_year = k.y),
               'notes', (select count(*) from public.rollbook_student_notes n where n.school_year = k.y)
             ) as x
      from (
        select distinct school_year as y from public.rollbook_timetables
        union select school_year from rollbook_private.timetables_prev
        union select school_year from public.rollbook_student_notes
      ) k
    ) t
  ), '[]'::jsonb);
end;
$$;

create or replace function public.rollbook_staff_timetable_rows(p_year integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object('student_id', t.student_id, 'ban', t.ban, 'num', t.num, 'name', t.name, 'slots', t.slots)
                     order by t.student_id)
      from public.rollbook_timetables t where t.school_year = p_year), '[]'::jsonb);
end;
$$;

-- p_rows: [{student_id, ban, num, name, slots}, ...]
create or replace function public.rollbook_staff_timetable_replace(p_year integer, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_dup text;
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year < 2000 or p_year > 2100 then raise exception '학년도가 올바르지 않습니다'; end if;
  if jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) = 0 then raise exception '올릴 학생이 없습니다'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception '학생이 너무 많습니다'; end if;
  select e->>'student_id' into v_dup from jsonb_array_elements(p_rows) e
   group by e->>'student_id' having count(*) > 1 limit 1;
  if found then raise exception '같은 학번이 두 번 있습니다: %', v_dup; end if;

  if exists (select 1 from public.rollbook_timetables t where t.school_year = p_year) then
    insert into rollbook_private.timetables_prev (school_year, rows, saved_at)
    select p_year, jsonb_agg(to_jsonb(t) - 'updated_at' order by t.sort_no, t.student_id), now()
      from public.rollbook_timetables t where t.school_year = p_year
    on conflict (school_year) do update set rows = excluded.rows, saved_at = excluded.saved_at;
  end if;
  delete from public.rollbook_timetables t where t.school_year = p_year;
  insert into public.rollbook_timetables (school_year, student_id, ban, num, name, slots, sort_no)
  select p_year, x.e->>'student_id', nullif(x.e->>'ban', '')::integer, nullif(x.e->>'num', '')::integer,
         nullif(trim(x.e->>'name'), ''), coalesce(x.e->'slots', '{}'::jsonb), x.ord::integer
    from jsonb_array_elements(p_rows) with ordinality as x(e, ord);
  get diagnostics v_n = row_count;
  return jsonb_build_object('rows', v_n);
end;
$$;

create or replace function public.rollbook_staff_timetable_rollback(p_year integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb;
  v_cur  jsonb;
begin
  perform kcue_private.require_staff();
  select p.rows into v_prev from rollbook_private.timetables_prev p where p.school_year = p_year;
  if v_prev is null then raise exception '되돌릴 직전 내용이 없습니다'; end if;
  select jsonb_agg(to_jsonb(t) - 'updated_at' order by t.sort_no, t.student_id) into v_cur
    from public.rollbook_timetables t where t.school_year = p_year;
  delete from public.rollbook_timetables t where t.school_year = p_year;
  insert into public.rollbook_timetables (school_year, student_id, ban, num, name, slots, sort_no)
  select p_year, e->>'student_id', (e->>'ban')::integer, (e->>'num')::integer, e->>'name',
         coalesce(e->'slots', '{}'::jsonb), coalesce((e->>'sort_no')::integer, 0)
    from jsonb_array_elements(v_prev) e;
  if v_cur is null then
    delete from rollbook_private.timetables_prev p where p.school_year = p_year;
  else
    update rollbook_private.timetables_prev p set rows = v_cur, saved_at = now() where p.school_year = p_year;
  end if;
  return jsonb_build_object('rows', jsonb_array_length(v_prev));
end;
$$;

-- ---------------------------------------------------------------------
-- [4] 개인별 출결특기사항 (관리 계정)
-- ---------------------------------------------------------------------
create or replace function public.rollbook_staff_notes_list(p_year integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(to_jsonb(n) - 'updated_by' order by n.student_id, n.kind, n.start_date nulls first, n.id)
      from public.rollbook_student_notes n where n.school_year = p_year), '[]'::jsonb);
end;
$$;

-- p_note: {id?, school_year, student_id, student_name, kind, sub_type, start_date, end_date, weekdays, time_text, lunch, memo}
create or replace function public.rollbook_staff_note_save(p_note jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_id bigint;
  v_kind text := p_note->>'kind';
  v_sub text := nullif(trim(p_note->>'sub_type'), '');
  v_start date := nullif(p_note->>'start_date', '')::date;
  v_end date := nullif(p_note->>'end_date', '')::date;
  v_year integer := (p_note->>'school_year')::integer;
begin
  v_uid := kcue_private.require_staff();
  if v_year is null then raise exception '학년도가 없습니다'; end if;
  if coalesce(p_note->>'student_id', '') !~ '^\d{5}$' then raise exception '학번(5자리)이 올바르지 않습니다'; end if;
  if v_kind = '학적변동' and (v_sub is null or v_start is null) then raise exception '학적변동은 사유와 변동일이 필요합니다'; end if;
  if v_kind = '정기출결' and coalesce(trim(p_note->>'weekdays'), '') = '' then raise exception '정기출결은 요일이 필요합니다'; end if;
  if v_kind in ('현체', '학교행사') and v_start is null then raise exception '시작일이 필요합니다'; end if;
  if v_kind = '학적변동' then v_end := null; end if;
  if v_start is not null and (v_start < make_date(v_year, 3, 1) or v_start >= make_date(v_year + 1, 3, 1)) then
    raise exception '시작일이 %학년도(%.3.1 ~ %.2월 말) 밖입니다', v_year, v_year, v_year + 1;
  end if;

  v_id := nullif(p_note->>'id', '')::bigint;
  if v_id is null then
    insert into public.rollbook_student_notes
      (school_year, student_id, student_name, kind, sub_type, start_date, end_date, weekdays, time_text, lunch, memo, updated_by)
    values (v_year, p_note->>'student_id', nullif(trim(p_note->>'student_name'), ''), v_kind, v_sub, v_start, v_end,
            nullif(trim(p_note->>'weekdays'), ''), nullif(trim(p_note->>'time_text'), ''), nullif(upper(trim(p_note->>'lunch')), ''),
            nullif(trim(p_note->>'memo'), ''), v_uid)
    returning id into v_id;
  else
    update public.rollbook_student_notes n set
      school_year = v_year, student_id = p_note->>'student_id', student_name = nullif(trim(p_note->>'student_name'), ''),
      kind = v_kind, sub_type = v_sub, start_date = v_start, end_date = v_end,
      weekdays = nullif(trim(p_note->>'weekdays'), ''), time_text = nullif(trim(p_note->>'time_text'), ''),
      lunch = nullif(upper(trim(p_note->>'lunch')), ''), memo = nullif(trim(p_note->>'memo'), ''),
      updated_by = v_uid, updated_at = now()
     where n.id = v_id;
    if not found then raise exception '없는 특기사항입니다'; end if;
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.rollbook_staff_note_delete(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  delete from public.rollbook_student_notes n where n.id = p_id;
  return jsonb_build_object('deleted', found);
end;
$$;

-- ---------------------------------------------------------------------
-- [5] 권한
-- ---------------------------------------------------------------------
revoke execute on function public.rollbook_get_roster(integer, text)             from public;
revoke execute on function public.rollbook_staff_timetable_list()                from public, anon;
revoke execute on function public.rollbook_staff_timetable_rows(integer)         from public, anon;
revoke execute on function public.rollbook_staff_timetable_replace(integer, jsonb) from public, anon;
revoke execute on function public.rollbook_staff_timetable_rollback(integer)     from public, anon;
revoke execute on function public.rollbook_staff_notes_list(integer)             from public, anon;
revoke execute on function public.rollbook_staff_note_save(jsonb)                from public, anon;
revoke execute on function public.rollbook_staff_note_delete(bigint)             from public, anon;
grant  execute on function public.rollbook_get_roster(integer, text)             to anon, authenticated;  -- Secret 링크 손님은 anon
grant  execute on function public.rollbook_staff_timetable_list()                to authenticated;
grant  execute on function public.rollbook_staff_timetable_rows(integer)         to authenticated;
grant  execute on function public.rollbook_staff_timetable_replace(integer, jsonb) to authenticated;
grant  execute on function public.rollbook_staff_timetable_rollback(integer)     to authenticated;
grant  execute on function public.rollbook_staff_notes_list(integer)             to authenticated;
grant  execute on function public.rollbook_staff_note_save(jsonb)                to authenticated;
grant  execute on function public.rollbook_staff_note_delete(bigint)             to authenticated;

commit;

-- 확인
select 'timetables' as t, school_year, count(*) from public.rollbook_timetables group by 2
union all
select 'notes', school_year, count(*) from public.rollbook_student_notes group by 2
order by 1, 2;
