-- =====================================================================
-- 학교 설정: 학년도별 1·2·3학년 학급 수·학생 수 + 대입학년도별 졸업생 학급
-- ---------------------------------------------------------------------
-- 1) public.school_grade_stats (학사 학년도, 학년) → 학급 수, 학생 수
--      · 읽기: 누구나 (인원수뿐, 개인정보 없음. 교사 화면의 반 목록에 씀)
--      · 쓰기: school_grade_stats_save(학사학년도, [{grade, class_count, student_count}]) — 허용 목록 교사·관리자
--      · 3학년 값은 대입 통계(kcue_private.school_year_stats, 대입 학년도 = 학사 학년도 + 1)에 같이 저장
--      · 반 목록: 그 학년도·학년의 학급 수까지만 보임 (예: 2027학년도 2학년 10반 → 2학년 11반은 안 보임)
-- 2) public.graduate_class_members (대입 학년도, 학생 id)
--      · 졸업생이 로그인(세션 사용)할 때마다 그때의 대입 학년도 졸업생 학급에 넣음
--      · 예전 대입 학년도 학급에서는 빠지지 않음 (중복 배치)
--      · 읽기: 교사·관리자만 / 쓰기: 서버 트리거만
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 필요: 21단계(school_year_stats), 24단계(app_private.student_sessions, app_is_staff) 실행된 상태
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 학년도별 1·2·3학년 학급 수·학생 수
-- ---------------------------------------------------------------------
create table if not exists public.school_grade_stats (
  school_year   integer not null check (school_year between 2000 and 2100),
  grade         integer not null check (grade between 1 and 3),
  class_count   integer check (class_count is null or class_count between 0 and 30),
  student_count integer check (student_count is null or student_count between 0 and 5000),
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  primary key (school_year, grade)
);
alter table public.school_grade_stats enable row level security;
revoke all on public.school_grade_stats from public, anon, authenticated;
grant select on public.school_grade_stats to anon, authenticated;
drop policy if exists school_grade_stats_read on public.school_grade_stats;
create policy school_grade_stats_read on public.school_grade_stats for select to anon, authenticated using (true);

-- 정보공시 학생 수 (3학년 줄만 씀. 비우면 3학년 학생 수를 정보공시 학생 수로 씀 → % 인원제한 환산 기준)
alter table public.school_grade_stats add column if not exists disclosure_count integer;
alter table public.school_grade_stats drop constraint if exists school_grade_stats_disclosure_chk;
alter table public.school_grade_stats add constraint school_grade_stats_disclosure_chk
  check (disclosure_count is null or (grade = 3 and disclosure_count between 0 and 5000));

-- 처음 한 번: 대입 통계의 3학년 값을 옮겨 옴 (대입 2027 → 학사 2026)
insert into public.school_grade_stats (school_year, grade, class_count, student_count, updated_at)
select s.year::int - 1, 3, least(s.class_count, 30), s.student_count, s.updated_at
  from kcue_private.school_year_stats s
 where s.year ~ '^[0-9]{4}$' and s.year::int between 2001 and 2100
on conflict (school_year, grade) do nothing;

create or replace function public.school_grade_stats_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'school_year', s.school_year, 'grade', s.grade,
           'class_count', s.class_count, 'student_count', s.student_count,
           'disclosure_count', s.disclosure_count, 'updated_at', s.updated_at)
         order by s.school_year, s.grade), '[]'::jsonb)
  from public.school_grade_stats s;
$$;

-- p_rows = [{ "grade": 3, "class_count": 11, "student_count": 334, "disclosure_count": 330 }, ...]
--   (학급 수·학생 수·정보공시 학생 수 모두 비우면 그 학년 줄 지움. disclosure_count 는 3학년만)
create or replace function public.school_grade_stats_save(p_school_year integer, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_staff();
  r     jsonb;
  g     integer;
  cc    integer;
  sc    integer;
  dc    integer;
  v_kcue_year text;
begin
  if p_school_year is null or p_school_year not between 2000 and 2099 then
    raise exception '학년도 형식이 올바르지 않습니다';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 3 then
    raise exception '저장할 학년 값이 올바르지 않습니다';
  end if;
  v_kcue_year := (p_school_year + 1)::text;

  for r in select x from jsonb_array_elements(p_rows) as t(x) loop
    if coalesce(r ->> 'grade', '') !~ '^[1-3]$' then raise exception '학년은 1~3 입니다'; end if;
    if coalesce(r ->> 'class_count', '') !~ '^[0-9]{0,3}$' or coalesce(r ->> 'student_count', '') !~ '^[0-9]{0,4}$' then
      raise exception '학급 수·학생 수는 숫자로 입력하세요';
    end if;
    if coalesce(r ->> 'disclosure_count', '') !~ '^[0-9]{0,4}$' then raise exception '정보공시 학생 수는 숫자로 입력하세요'; end if;
    g  := (r ->> 'grade')::int;
    cc := nullif(r ->> 'class_count', '')::int;
    sc := nullif(r ->> 'student_count', '')::int;
    dc := case when g = 3 then nullif(r ->> 'disclosure_count', '')::int end;
    if cc is not null and cc not between 0 and 30 then raise exception '학급 수는 0~30 사이로 입력하세요'; end if;
    if sc is not null and sc not between 0 and 5000 then raise exception '학생 수는 0~5000 사이로 입력하세요'; end if;
    if dc is not null and dc not between 0 and 5000 then raise exception '정보공시 학생 수는 0~5000 사이로 입력하세요'; end if;

    if cc is null and sc is null and dc is null then
      delete from public.school_grade_stats where school_year = p_school_year and grade = g;
      if g = 3 then delete from kcue_private.school_year_stats where year = v_kcue_year; end if;
    else
      -- 대입 통계(3학년) 먼저: 그쪽 트리거가 이 표를 고치므로, 이 표는 맨 뒤에 최종 값으로 저장
      if g = 3 then
        if cc is null and sc is null then
          delete from kcue_private.school_year_stats where year = v_kcue_year;
        else
          insert into kcue_private.school_year_stats (year, class_count, student_count, updated_at, updated_by)
          values (v_kcue_year, cc, sc, now(), v_uid)
          on conflict (year) do update set class_count = excluded.class_count, student_count = excluded.student_count,
                                           updated_at = now(), updated_by = v_uid;
        end if;
      end if;
      insert into public.school_grade_stats (school_year, grade, class_count, student_count, disclosure_count, updated_at, updated_by)
      values (p_school_year, g, cc, sc, dc, now(), v_uid)
      on conflict (school_year, grade) do update
        set class_count = excluded.class_count, student_count = excluded.student_count,
            disclosure_count = excluded.disclosure_count,
            updated_at = now(), updated_by = v_uid;
    end if;
  end loop;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'school_grade_stats_save', jsonb_build_object('school_year', p_school_year, 'rows', p_rows));
  return public.school_grade_stats_list();
end;
$$;

-- 대입 통계 화면(KcueYearStatsPanel 예전 방식)에서 3학년 값을 고쳐도 학교 설정 표와 맞춤
create or replace function kcue_private.mirror_year_stats_to_grade_stats()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.year ~ '^[0-9]{4}$' then
      delete from public.school_grade_stats where school_year = old.year::int - 1 and grade = 3;
    end if;
    return null;
  end if;
  if new.year ~ '^[0-9]{4}$' and new.year::int between 2001 and 2100 then
    insert into public.school_grade_stats (school_year, grade, class_count, student_count, updated_at, updated_by)
    values (new.year::int - 1, 3, least(new.class_count, 30), new.student_count, now(), new.updated_by)
    on conflict (school_year, grade) do update
      set class_count = excluded.class_count, student_count = excluded.student_count,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by
      where public.school_grade_stats.class_count is distinct from excluded.class_count
         or public.school_grade_stats.student_count is distinct from excluded.student_count;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_mirror_year_stats on kcue_private.school_year_stats;
create trigger trg_mirror_year_stats
  after insert or update or delete on kcue_private.school_year_stats
  for each row execute function kcue_private.mirror_year_stats_to_grade_stats();

-- ---------------------------------------------------------------------
-- 2. 대입 학년도별 졸업생 학급
-- ---------------------------------------------------------------------
-- 날짜 → 대입 학년도 (화면 getCurrentAcademicYear 와 같은 규칙: 한국 시각 3월부터 다음 해)
--   화면의 '최소 2027' 은 넣지 않음 → 예전 로그인 기록도 그때의 대입 학년도로 들어감
create or replace function app_private.admission_year_of(p_at timestamptz)
returns integer language sql stable set search_path = '' as $$
  select case when extract(month from (p_at at time zone 'Asia/Seoul')) >= 3
              then extract(year from (p_at at time zone 'Asia/Seoul'))::int + 1
              else extract(year from (p_at at time zone 'Asia/Seoul'))::int end;
$$;

create table if not exists public.graduate_class_members (
  admission_year integer not null check (admission_year between 2000 and 2100),
  student_id     uuid not null references public.enrolled_students(id) on delete cascade,
  placed_at      timestamptz not null default now(),
  primary key (admission_year, student_id)
);
create index if not exists idx_graduate_class_members_student on public.graduate_class_members (student_id);
alter table public.graduate_class_members enable row level security;
revoke all on public.graduate_class_members from public, anon, authenticated;
grant select on public.graduate_class_members to authenticated;
drop policy if exists graduate_class_members_staff_read on public.graduate_class_members;
create policy graduate_class_members_staff_read on public.graduate_class_members
  for select to authenticated using (public.app_is_staff());

-- 세션이 만들어지거나 쓰일 때(= 로그인 상태로 접속) 졸업생이면 그때의 대입 학년도 학급에 넣음
create or replace function app_private.place_graduate_on_session()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.enrolled_students e where e.id = new.student_id and e.is_enrolled = false) then
    insert into public.graduate_class_members (admission_year, student_id)
    values (app_private.admission_year_of(now()), new.student_id)
    on conflict (admission_year, student_id) do nothing;
  end if;
  return null;
exception when others then
  -- 배치에 실패해도 로그인은 막지 않음
  raise warning 'place_graduate_on_session: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists trg_place_graduate on app_private.student_sessions;
create trigger trg_place_graduate
  after insert or update of last_used_at on app_private.student_sessions
  for each row execute function app_private.place_graduate_on_session();

-- 처음 한 번: 남아 있는 로그인 기록으로 채움 (로그인한 날짜·마지막 접속 날짜의 대입 학년도)
insert into public.graduate_class_members (admission_year, student_id, placed_at)
select y, student_id, min(at)
  from (
    select app_private.admission_year_of(s.created_at) as y, s.student_id, s.created_at as at
      from app_private.student_sessions s
    union all
    select app_private.admission_year_of(s.last_used_at), s.student_id, s.last_used_at
      from app_private.student_sessions s
  ) x
 where exists (select 1 from public.enrolled_students e where e.id = x.student_id and e.is_enrolled = false)
 group by y, student_id
on conflict (admission_year, student_id) do nothing;

-- ---------------------------------------------------------------------
-- 3. 새 교사 계정 초기 비밀번호 (관리자만 읽고 씀)
--    config 표는 누구나 읽을 수 있어 넣지 않음. 값은 화면(학교 설정)에서 관리자가 한 번 입력
-- ---------------------------------------------------------------------
create table if not exists kcue_private.school_secrets (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table kcue_private.school_secrets enable row level security;
revoke all on kcue_private.school_secrets from public, anon, authenticated;

create or replace function kcue_private.require_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not coalesce(v_uid is not null and exists (
       select 1 from public.profiles p where p.id = v_uid and lower(p.role) = 'admin'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public.school_teacher_initial_password_get()
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_admin();
  return (select s.value from kcue_private.school_secrets s where s.key = 'teacher_initial_password');
end;
$$;

create or replace function public.school_teacher_initial_password_set(p_password text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := kcue_private.require_admin();
  v_pw  text := btrim(coalesce(p_password, ''));
begin
  if char_length(v_pw) < 4 or char_length(v_pw) > 64 then
    raise exception '초기 비밀번호는 4~64자로 입력하세요';
  end if;
  insert into kcue_private.school_secrets (key, value, updated_at, updated_by)
  values ('teacher_initial_password', v_pw, now(), v_uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = v_uid;
  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'teacher_initial_password_set', '{}'::jsonb);   -- 비밀번호 자체는 기록하지 않음
  return v_pw;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 권한
-- ---------------------------------------------------------------------
revoke execute on function public.school_grade_stats_list()                 from public, anon, authenticated;
revoke execute on function public.school_grade_stats_save(integer, jsonb)    from public, anon, authenticated;
revoke execute on function kcue_private.mirror_year_stats_to_grade_stats()  from public, anon, authenticated;
revoke execute on function app_private.admission_year_of(timestamptz)        from public, anon, authenticated;
revoke execute on function app_private.place_graduate_on_session()           from public, anon, authenticated;
grant  execute on function public.school_grade_stats_list()                 to anon, authenticated;
grant  execute on function public.school_grade_stats_save(integer, jsonb)    to authenticated;
revoke execute on function kcue_private.require_admin()                      from public, anon, authenticated;
revoke execute on function public.school_teacher_initial_password_get()      from public, anon, authenticated;
revoke execute on function public.school_teacher_initial_password_set(text)  from public, anon, authenticated;
grant  execute on function public.school_teacher_initial_password_get()      to authenticated;
grant  execute on function public.school_teacher_initial_password_set(text)  to authenticated;

commit;

-- 확인
-- select * from public.school_grade_stats order by school_year desc, grade desc;
-- select admission_year, count(*) from public.graduate_class_members group by 1 order by 1;
