-- 대입 통계: 학급을 골랐을 때 '○반 재학생' 인원
--  1) 학교 설정에서 입력한 반별 학생 수 (학교 학년도·학년·반)  → 있으면 이것만 씀
--  2) 없고, 지금 학년도면 학생 관리 명단(enrolled_students)의 재학생을 반별로 셈
--  돌려주는 값은 반 번호와 숫자뿐 (이름·학번 없음)
-- 두 DB(ggomrecommend, pogokrecommend)에서 각각 실행하세요. 마지막 확인 결과 3행이면 정상.

create table if not exists public.school_class_student_counts (
  school_year   int  not null check (school_year between 2000 and 2100),
  grade         int  not null check (grade between 1 and 3),
  class_no      int  not null check (class_no between 1 and 30),
  student_count int  not null check (student_count between 0 and 100),
  updated_at    timestamptz not null default now(),
  primary key (school_year, grade, class_no)
);
alter table public.school_class_student_counts enable row level security;
revoke all on public.school_class_student_counts from anon, authenticated;

-- 읽기 (대입 통계 · 학교 설정 공용). p_allow_roster = 지금 학년도일 때만 true
create or replace function public.school_class_student_counts_get(
  p_school_year int, p_grade int default 3, p_allow_roster boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_manual jsonb;
  v_roster jsonb;
begin
  select coalesce(jsonb_object_agg(c.class_no::text, c.student_count), '{}'::jsonb)
    into v_manual
    from public.school_class_student_counts c
   where c.school_year = p_school_year and c.grade = p_grade;

  v_roster := '{}'::jsonb;
  if p_allow_roster then
    select coalesce(jsonb_object_agg(t.class_no::text, t.n), '{}'::jsonb)
      into v_roster
      from (
        select e.class_no, count(*)::int as n
          from public.enrolled_students e
         where e.is_enrolled = true
           and e.grade = p_grade
           and e.class_no between 1 and 30
           and coalesce(e.status, 'approved') <> 'rejected'
         group by e.class_no
      ) t;
  end if;

  return jsonb_build_object(
    'manual', v_manual,
    'roster', v_roster,
    'source', case when v_manual <> '{}'::jsonb then 'manual'
                   when v_roster <> '{}'::jsonb then 'roster'
                   else 'none' end
  );
end $$;

-- 저장 (관리자만). p_counts = {"1": 28, "2": 27, ...}  비운 반은 빼고 보내면 지워짐. {} = 그 학년 전부 지움
create or replace function public.school_class_student_counts_save(
  p_school_year int, p_grade int, p_counts jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k text;
  v int;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin') then
    raise exception 'forbidden';
  end if;
  if p_grade not between 1 and 3 then raise exception 'bad grade'; end if;

  delete from public.school_class_student_counts where school_year = p_school_year and grade = p_grade;
  for k in select jsonb_object_keys(coalesce(p_counts, '{}'::jsonb)) loop
    if k ~ '^[0-9]{1,2}$' and (p_counts ->> k) ~ '^[0-9]{1,3}$' then
      v := (p_counts ->> k)::int;
      insert into public.school_class_student_counts (school_year, grade, class_no, student_count)
      values (p_school_year, p_grade, k::int, v);
    end if;
  end loop;

  return public.school_class_student_counts_get(p_school_year, p_grade, false);
end $$;

revoke all on function public.school_class_student_counts_get(int, int, boolean) from public;
revoke all on function public.school_class_student_counts_save(int, int, jsonb) from public;
grant execute on function public.school_class_student_counts_get(int, int, boolean) to anon, authenticated;
grant execute on function public.school_class_student_counts_save(int, int, jsonb) to authenticated;

-- 확인: 3행이면 정상
select 'table' as kind, 'school_class_student_counts' as name
 where to_regclass('public.school_class_student_counts') is not null
union all
select 'function', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('school_class_student_counts_get', 'school_class_student_counts_save');
