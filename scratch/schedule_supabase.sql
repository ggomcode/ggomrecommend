-- =====================================================================
-- 대입 일정 · 학사일정을 구글 시트 대신 Supabase 에 (xlsx 로 학년도별 관리)
-- ---------------------------------------------------------------------
--  public.admission_schedule : 대입 일정 (예전 대입 일정 시트의 주요일정·원서접수마감·4년제일정·전문대일정 4개 탭을 한 형식으로)
--      한 줄 = 일정 하나. 분류(category) = 주요일정 | 원서접수마감 | 4년제 | 전문대
--      admission_year = 대입 학년도 (2027 = 2026.3 ~ 2027.2 고3)
--  public.school_events      : 학사일정 (예전 출석부 시트 '행사및휴일' A:I 와 같은 칸) — 학교마다 다름
--      school_year = 학사 학년도 (2026 = 2026.3.1 ~ 2027.2.말)
--
--  · 읽기: 누구나 (로그인 화면 캘린더·출석부가 읽음, 공개 정보)
--  · 쓰기: 대입통계 허용 목록(kcue_private.staff) 교사·관리자만, 아래 함수로만
--  · 올릴 때마다 바뀌기 전 내용 하나를 남겨 [되돌리기] 가능
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 전체 실행 (재실행 안전)
-- 선행: kcue_private.require_staff() (대교협 1단계 SQL)
-- =====================================================================

begin;

create schema if not exists sched_private;
revoke all on schema sched_private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- [1] 표
-- ---------------------------------------------------------------------
create table if not exists public.admission_schedule (
  id             bigint generated always as identity primary key,
  admission_year integer not null,
  category       text    not null check (category in ('주요일정', '원서접수마감', '4년제', '전문대')),
  sort_no        integer not null default 0,
  kind           text,      -- 구분 (주요일정: 공통/일반대/전문대, 4년제: 면접/실기/원서접수마감…, 전문대: 원서접수/면접/실기/합격자발표/등록/충원)
  title          text,      -- 일정명 (주요일정)
  univ_name      text,
  track          text,      -- 전형 (4년제) / 모집시기 (전문대: 수시1차 등)
  region         text,
  start_date     date,
  end_date       date,
  time_text      text,
  note           text,
  updated_at     timestamptz not null default now(),
  check (start_date is not null or end_date is not null)
);
create index if not exists admission_schedule_year_cat on public.admission_schedule (admission_year, category, sort_no);

create table if not exists public.school_events (
  id           bigint generated always as identity primary key,
  school_year  integer not null,
  sort_no      integer not null default 0,
  event_date   date    not null,
  grade        text,      -- 학년 (빈칸 = 전체, 3, 1,2 …)
  period       text,      -- 교시 (빈칸 = 종일)
  event_name   text,      -- 행사 (등교일)
  class_change text,      -- 창체/변경수업 (자율·동아리·봉사·진로 / 시험 / X=수업 없음 / 금6=금요일 6교시 수업 / 목=목요일 시간표)
  placement    text,      -- 원적/선택 (원적 = 원적학급 수업)
  holiday_name text,      -- 휴일 (비등교)
  lunch        text,      -- 급식 (빈칸 = 자동, O/X)
  updated_at   timestamptz not null default now()
);
create index if not exists school_events_year_date on public.school_events (school_year, event_date, sort_no);

-- 바뀌기 전 내용 (되돌리기용, 하나씩)
create table if not exists sched_private.admission_schedule_prev (
  admission_year integer not null,
  category       text    not null,
  rows           jsonb   not null,
  saved_at       timestamptz not null default now(),
  primary key (admission_year, category)
);
create table if not exists sched_private.school_events_prev (
  school_year integer primary key,
  rows        jsonb   not null,
  saved_at    timestamptz not null default now()
);

-- 읽기는 누구나, 쓰기는 함수로만
alter table public.admission_schedule enable row level security;
alter table public.school_events      enable row level security;
drop policy if exists admission_schedule_read on public.admission_schedule;
create policy admission_schedule_read on public.admission_schedule for select to anon, authenticated using (true);
drop policy if exists school_events_read on public.school_events;
create policy school_events_read on public.school_events for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.admission_schedule from anon, authenticated;
revoke insert, update, delete, truncate on public.school_events      from anon, authenticated;
grant select on public.admission_schedule to anon, authenticated;
grant select on public.school_events      to anon, authenticated;

-- ---------------------------------------------------------------------
-- [2] 대입 일정 함수
-- ---------------------------------------------------------------------

-- 학년도·분류별 현황
create or replace function public.staff_admission_schedule_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(x order by x->>'year' desc, x->>'category')
    from (
      select jsonb_build_object(
               'year', k.y, 'category', k.c,
               'rows', (select count(*) from public.admission_schedule s where s.admission_year = k.y and s.category = k.c),
               'updated_at', (select max(s.updated_at) from public.admission_schedule s where s.admission_year = k.y and s.category = k.c),
               'has_prev', exists (select 1 from sched_private.admission_schedule_prev p where p.admission_year = k.y and p.category = k.c),
               'prev_rows', (select jsonb_array_length(p.rows) from sched_private.admission_schedule_prev p where p.admission_year = k.y and p.category = k.c)
             ) as x
      from (
        select distinct admission_year as y, category as c from public.admission_schedule
        union
        select admission_year, category from sched_private.admission_schedule_prev
      ) k
    ) t
  ), '[]'::jsonb);
end;
$$;

-- 올리기: 그 학년도에서 p_categories 에 든 분류만 파일 내용으로 바꿈 (다른 분류는 그대로)
--  p_rows: [{category, kind, title, univ_name, track, region, start_date, end_date, time_text, note}, ...] (날짜는 YYYY-MM-DD)
create or replace function public.staff_admission_schedule_replace(p_year integer, p_categories text[], p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cat text;
  v_bad text;
  v_count integer := 0;
  v_n integer;
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year < 2000 or p_year > 2100 then raise exception '학년도가 올바르지 않습니다'; end if;
  if p_categories is null or cardinality(p_categories) = 0 then raise exception '바꿀 분류가 없습니다'; end if;
  select c into v_bad from unnest(p_categories) c where c not in ('주요일정', '원서접수마감', '4년제', '전문대') limit 1;
  if v_bad is not null then raise exception '알 수 없는 분류: %', v_bad; end if;
  select e->>'category' into v_bad from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e
   where coalesce(e->>'category', '') <> all (p_categories) limit 1;
  if found then raise exception '분류가 맞지 않는 줄이 있습니다: %', coalesce(v_bad, '(빈칸)'); end if;
  if jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 20000 then raise exception '줄이 너무 많습니다'; end if;

  foreach v_cat in array p_categories loop
    -- 바뀌기 전 내용 남기기 (지금 내용이 있을 때만)
    if exists (select 1 from public.admission_schedule s where s.admission_year = p_year and s.category = v_cat) then
      insert into sched_private.admission_schedule_prev (admission_year, category, rows, saved_at)
      select p_year, v_cat, jsonb_agg(to_jsonb(s) - 'id' - 'updated_at' order by s.sort_no, s.id), now()
        from public.admission_schedule s where s.admission_year = p_year and s.category = v_cat
      on conflict (admission_year, category) do update set rows = excluded.rows, saved_at = excluded.saved_at;
    end if;
    delete from public.admission_schedule s where s.admission_year = p_year and s.category = v_cat;

    insert into public.admission_schedule
      (admission_year, category, sort_no, kind, title, univ_name, track, region, start_date, end_date, time_text, note)
    select p_year, v_cat, x.ord::integer,
           nullif(trim(x.e->>'kind'), ''), nullif(trim(x.e->>'title'), ''), nullif(trim(x.e->>'univ_name'), ''),
           nullif(trim(x.e->>'track'), ''), nullif(trim(x.e->>'region'), ''),
           nullif(x.e->>'start_date', '')::date, nullif(x.e->>'end_date', '')::date,
           nullif(trim(x.e->>'time_text'), ''), nullif(trim(x.e->>'note'), '')
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as x(e, ord)
     where x.e->>'category' = v_cat;
    get diagnostics v_n = row_count;
    v_count := v_count + v_n;
  end loop;
  return jsonb_build_object('rows', v_count);
end;
$$;

-- 되돌리기: 지금 내용 ↔ 직전 내용 맞바꿈 (한 번 더 누르면 다시 돌아옴)
create or replace function public.staff_admission_schedule_rollback(p_year integer, p_category text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb;
  v_cur  jsonb;
begin
  perform kcue_private.require_staff();
  select p.rows into v_prev from sched_private.admission_schedule_prev p
   where p.admission_year = p_year and p.category = p_category;
  if v_prev is null then raise exception '되돌릴 직전 내용이 없습니다'; end if;

  select jsonb_agg(to_jsonb(s) - 'id' - 'updated_at' order by s.sort_no, s.id) into v_cur
    from public.admission_schedule s where s.admission_year = p_year and s.category = p_category;

  delete from public.admission_schedule s where s.admission_year = p_year and s.category = p_category;
  insert into public.admission_schedule
    (admission_year, category, sort_no, kind, title, univ_name, track, region, start_date, end_date, time_text, note)
  select p_year, p_category, coalesce((e->>'sort_no')::integer, 0),
         e->>'kind', e->>'title', e->>'univ_name', e->>'track', e->>'region',
         (e->>'start_date')::date, (e->>'end_date')::date, e->>'time_text', e->>'note'
    from jsonb_array_elements(v_prev) e;

  if v_cur is null then
    delete from sched_private.admission_schedule_prev p where p.admission_year = p_year and p.category = p_category;
  else
    update sched_private.admission_schedule_prev p set rows = v_cur, saved_at = now()
     where p.admission_year = p_year and p.category = p_category;
  end if;
  return jsonb_build_object('rows', jsonb_array_length(v_prev));
end;
$$;

-- ---------------------------------------------------------------------
-- [3] 학사일정 함수
-- ---------------------------------------------------------------------
create or replace function public.staff_school_events_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(x order by (x->>'year')::integer desc)
    from (
      select jsonb_build_object(
               'year', k.y,
               'rows', (select count(*) from public.school_events s where s.school_year = k.y),
               'first_date', (select min(s.event_date) from public.school_events s where s.school_year = k.y),
               'last_date', (select max(s.event_date) from public.school_events s where s.school_year = k.y),
               'updated_at', (select max(s.updated_at) from public.school_events s where s.school_year = k.y),
               'has_prev', exists (select 1 from sched_private.school_events_prev p where p.school_year = k.y),
               'prev_rows', (select jsonb_array_length(p.rows) from sched_private.school_events_prev p where p.school_year = k.y)
             ) as x
      from (
        select distinct school_year as y from public.school_events
        union
        select school_year from sched_private.school_events_prev
      ) k
    ) t
  ), '[]'::jsonb);
end;
$$;

-- 올리기: 그 학년도 학사일정 전체를 파일 내용으로 바꿈
--  p_rows: [{event_date, grade, period, event_name, class_change, placement, holiday_name, lunch}, ...]
create or replace function public.staff_school_events_replace(p_year integer, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_bad text;
  v_n integer;
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year < 2000 or p_year > 2100 then raise exception '학년도가 올바르지 않습니다'; end if;
  if jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) = 0 then raise exception '올릴 줄이 없습니다'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception '줄이 너무 많습니다'; end if;
  select e->>'event_date' into v_bad from jsonb_array_elements(p_rows) e
   where (e->>'event_date') is null
      or (e->>'event_date')::date < make_date(p_year, 3, 1)
      or (e->>'event_date')::date >= make_date(p_year + 1, 3, 1)
   limit 1;
  if found then raise exception '%학년도(%.3.1 ~ %.2월 말) 밖의 날짜가 있습니다: %', p_year, p_year, p_year + 1, coalesce(v_bad, '(빈칸)'); end if;

  if exists (select 1 from public.school_events s where s.school_year = p_year) then
    insert into sched_private.school_events_prev (school_year, rows, saved_at)
    select p_year, jsonb_agg(to_jsonb(s) - 'id' - 'updated_at' order by s.sort_no, s.id), now()
      from public.school_events s where s.school_year = p_year
    on conflict (school_year) do update set rows = excluded.rows, saved_at = excluded.saved_at;
  end if;
  delete from public.school_events s where s.school_year = p_year;

  insert into public.school_events
    (school_year, sort_no, event_date, grade, period, event_name, class_change, placement, holiday_name, lunch)
  select p_year, x.ord::integer, (x.e->>'event_date')::date,
         nullif(trim(x.e->>'grade'), ''), nullif(trim(x.e->>'period'), ''), nullif(trim(x.e->>'event_name'), ''),
         nullif(trim(x.e->>'class_change'), ''), nullif(trim(x.e->>'placement'), ''),
         nullif(trim(x.e->>'holiday_name'), ''), nullif(trim(x.e->>'lunch'), '')
    from jsonb_array_elements(p_rows) with ordinality as x(e, ord);
  get diagnostics v_n = row_count;
  return jsonb_build_object('rows', v_n);
end;
$$;

create or replace function public.staff_school_events_rollback(p_year integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb;
  v_cur  jsonb;
begin
  perform kcue_private.require_staff();
  select p.rows into v_prev from sched_private.school_events_prev p where p.school_year = p_year;
  if v_prev is null then raise exception '되돌릴 직전 내용이 없습니다'; end if;

  select jsonb_agg(to_jsonb(s) - 'id' - 'updated_at' order by s.sort_no, s.id) into v_cur
    from public.school_events s where s.school_year = p_year;

  delete from public.school_events s where s.school_year = p_year;
  insert into public.school_events
    (school_year, sort_no, event_date, grade, period, event_name, class_change, placement, holiday_name, lunch)
  select p_year, coalesce((e->>'sort_no')::integer, 0), (e->>'event_date')::date,
         e->>'grade', e->>'period', e->>'event_name', e->>'class_change', e->>'placement', e->>'holiday_name', e->>'lunch'
    from jsonb_array_elements(v_prev) e;

  if v_cur is null then
    delete from sched_private.school_events_prev p where p.school_year = p_year;
  else
    update sched_private.school_events_prev p set rows = v_cur, saved_at = now() where p.school_year = p_year;
  end if;
  return jsonb_build_object('rows', jsonb_array_length(v_prev));
end;
$$;

-- ---------------------------------------------------------------------
-- [4] 권한
-- ---------------------------------------------------------------------
revoke execute on function public.staff_admission_schedule_list()                          from public, anon;
revoke execute on function public.staff_admission_schedule_replace(integer, text[], jsonb) from public, anon;
revoke execute on function public.staff_admission_schedule_rollback(integer, text)         from public, anon;
revoke execute on function public.staff_school_events_list()                               from public, anon;
revoke execute on function public.staff_school_events_replace(integer, jsonb)              from public, anon;
revoke execute on function public.staff_school_events_rollback(integer)                    from public, anon;
grant  execute on function public.staff_admission_schedule_list()                          to authenticated;
grant  execute on function public.staff_admission_schedule_replace(integer, text[], jsonb) to authenticated;
grant  execute on function public.staff_admission_schedule_rollback(integer, text)         to authenticated;
grant  execute on function public.staff_school_events_list()                               to authenticated;
grant  execute on function public.staff_school_events_replace(integer, jsonb)              to authenticated;
grant  execute on function public.staff_school_events_rollback(integer)                    to authenticated;

commit;

-- 확인
select 'admission_schedule' as t, admission_year as y, category, count(*) from public.admission_schedule group by 2, 3
union all
select 'school_events', school_year, '', count(*) from public.school_events group by 2
order by 1, 2, 3;

-- ---------------------------------------------------------------------
-- [5] (앱에서 두 자료를 올리고 캘린더·출석부 확인 뒤) 예전 대입 일정 시트 ID 설정 지우기
-- ---------------------------------------------------------------------
-- delete from public.config where key = 'admission_calendar_sheet_id';
