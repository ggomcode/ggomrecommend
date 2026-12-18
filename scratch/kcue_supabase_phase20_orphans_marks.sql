-- =====================================================================
-- KCUE 대입통계 Supabase · 20단계: 연결 끊긴 앱 입력 점검·다시 연결 / '*' 구분 / 미반영 목록 자료
-- ---------------------------------------------------------------------
-- [1] 연결 끊긴 앱 입력
--   · 담임 입력에만 있는 지원(전송 기록 없음)은 시트 행 글자(대학·전형·모집단위)로 식별하므로,
--     대교협 파일을 다시 받으며 글자가 바뀌면 지원 건 키가 바뀌어 학생·교사 입력이 지원 건과 떨어짐 (오류 없이 통계에서 사라짐)
--   · 지원 건 정보를 기록해 두는 장부(app_registry)를 새로 두어, 떨어진 입력이 누구의 어느 지원이었는지 알 수 있게 함
--     (이 단계 실행 시점부터 기록. 그 이전에 이미 떨어진 입력은 학번만 알 수 있음)
--   · kcue_staff_orphan_results(year)  : 떨어진 입력 목록 + 다시 붙일 후보(같은 학생·같은 대학, 아직 앱 입력 없는 지원)
--   · kcue_staff_orphan_attach(old, new): 떨어진 입력을 새 지원 건으로 옮김 (학생·교사 입력만, 기록 남김)
-- [2] '*' 구분 — kcue_staff_result_marks 에 'x'(대교협 수시 파일에 없는 지원), 'b'/'a'(마지막 앱 입력자·시각) 추가
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 선행: 17·18·19단계
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 지원 건 장부 (지원 건 키 → 학생·대학·전형·모집단위). 지원 건이 만들어질 때마다 자동 기록
-- ---------------------------------------------------------------------
create table if not exists kcue_private.app_registry (
  app_key      text primary key,
  year         text,
  student_type text,
  student_code text,
  name_hash    text,
  name         text,
  class_no     integer,
  student_no   integer,
  univ_name    text,
  univ_base    text,
  label_track  text,
  label_dept   text,
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now()
);
alter table kcue_private.app_registry enable row level security;
revoke all on kcue_private.app_registry from public, anon, authenticated;

create or replace function kcue_private.app_registry_touch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into kcue_private.app_registry (app_key, year, student_type, student_code, name_hash, name, class_no, student_no,
                                         univ_name, univ_base, label_track, label_dept)
  values (new.app_key, new.year, new.student_type, new.student_code, new.name_hash, new.name, new.class_no, new.student_no,
          new.univ_name, new.univ_base, new.label_track, new.label_dept)
  on conflict (app_key) do update set
    year = excluded.year, student_type = excluded.student_type, student_code = excluded.student_code,
    name_hash = excluded.name_hash, name = excluded.name, class_no = excluded.class_no, student_no = excluded.student_no,
    univ_name = excluded.univ_name, univ_base = excluded.univ_base,
    label_track = excluded.label_track, label_dept = excluded.label_dept, last_seen = now();
  return null;
end;
$$;

drop trigger if exists trg_kcue_app_registry on kcue_private.applications;
create trigger trg_kcue_app_registry
  after insert on kcue_private.applications
  for each row execute function kcue_private.app_registry_touch();

-- 지금 있는 지원 건 채우기
insert into kcue_private.app_registry (app_key, year, student_type, student_code, name_hash, name, class_no, student_no,
                                       univ_name, univ_base, label_track, label_dept)
select a.app_key, a.year, a.student_type, a.student_code, a.name_hash, a.name, a.class_no, a.student_no,
       a.univ_name, a.univ_base, a.label_track, a.label_dept
from kcue_private.applications a
on conflict (app_key) do nothing;

-- ---------------------------------------------------------------------
-- 2. 떨어진 앱 입력 목록
--   · 학생·교사 화면 입력이 있는데 지원 건이 없는 키 (지운 추가입력 지원은 제외)
--   · 현재 값이 비어 있으면(지운 결과) 잃을 것이 없으므로 제외
--   · 학년도: 장부의 학년도 → 키 앞머리('2028:') → 앞머리 없으면 2027
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_orphan_results(p_year text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;

  return coalesce((
    with o as (
      select e.app_key,
             max(e.at) as last_at,
             (array_agg(e.actor_label order by e.at desc, e.id desc))[1] as last_by,
             (array_agg(e.actor_id order by e.at desc, e.id desc) filter (where e.source = 'student'))[1] as student_code
      from kcue_private.result_entries e
      where e.source in ('student', 'staff')
        and not exists (select 1 from kcue_private.applications a where a.app_key = e.app_key)
        and not exists (select 1 from kcue_private.manual_apps m where m.app_key = e.app_key)
      group by e.app_key
    ), o2 as (
      select o.*, g.year as g_year, g.student_type, coalesce(g.student_code, o.student_code) as code, g.name_hash,
             g.name, g.class_no, g.student_no, g.univ_name, g.univ_base, g.label_track, g.label_dept,
             kcue_private.eff_plain(kcue_private.effective_values(o.app_key)) as cur
      from o
      left join kcue_private.app_registry g on g.app_key = o.app_key
    )
    select jsonb_agg(jsonb_build_object(
             'app_key', x.app_key,
             'known', x.univ_name is not null,
             'student_code', x.code, 'name', x.name, 'class_no', x.class_no, 'student_no', x.student_no,
             'univ', x.univ_name, 'track', x.label_track, 'dept', x.label_dept,
             'result', kcue_private.result_shown_label(kcue_private.result_shown(x.cur)),
             'by', x.last_by, 'at', x.last_at,
             'candidates', coalesce((
               select jsonb_agg(jsonb_build_object('app_key', c.app_key, 'univ', c.univ_name,
                                                   'track', c.label_track, 'dept', c.label_dept)
                                order by (coalesce(c.label_dept, '') = coalesce(x.label_dept, '')) desc,
                                         (coalesce(c.label_track, '') = coalesce(x.label_track, '')) desc, c.app_key)
               from kcue_private.applications c
               where c.year = p_year
                 and c.student_code = x.code
                 and (x.name_hash is null or c.name_hash = x.name_hash)
                 and (x.univ_base is null or c.univ_base = x.univ_base)
                 and not exists (select 1 from kcue_private.result_entries e2
                                 where e2.app_key = c.app_key and e2.source in ('student', 'staff'))
             ), '[]'::jsonb))
           order by x.class_no nulls last, x.student_no nulls last, x.code, x.univ_name)
    from o2 x
    where coalesce(x.g_year,
                   case when x.app_key ~ '^[0-9]{4}:' then left(x.app_key, 4) else '2027' end) = p_year
      and kcue_private.result_shown(x.cur) not like 'pending|%'
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 떨어진 입력을 새 지원 건으로 옮기기 (학생·교사 입력만. 새 지원 건에 앱 입력이 이미 있으면 막음)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_orphan_attach(p_old_key text, p_new_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_n   integer;
begin
  if exists (select 1 from kcue_private.applications a where a.app_key = p_old_key) then
    raise exception '이 입력은 지원 건과 연결되어 있습니다';
  end if;
  if not exists (select 1 from kcue_private.applications a where a.app_key = p_new_key) then
    raise exception '옮길 지원 건을 찾지 못했습니다';
  end if;
  if exists (select 1 from kcue_private.result_entries e where e.app_key = p_new_key and e.source in ('student', 'staff')) then
    raise exception '그 지원 건에는 이미 앱 입력이 있습니다';
  end if;

  update kcue_private.result_entries
     set app_key = p_new_key
   where app_key = p_old_key and source in ('student', 'staff');
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '옮길 입력이 없습니다'; end if;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'orphan_attach', jsonb_build_object('from', p_old_key, 'to', p_new_key, 'entries', v_n));

  insert into kcue_private.settings (key, value, updated_at)
  values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

  return jsonb_build_object('status', 'saved', 'entries', v_n,
                            'effective', kcue_private.effective_values(p_new_key));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. '*' 표시 자료 (18단계 교체): x = 대교협 수시 파일에 없는 지원, b/a = 마지막 앱 입력자·시각
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_result_marks(p_year text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'k', a.app_key,
             's', case when a.susi_sig is null then '{}'::jsonb else coalesce(so.vals, '{}'::jsonb) end,
             'x', a.susi_sig is null,
             't', le.at is not null,
             'b', le.actor_label,
             'a', le.at))
    from kcue_private.applications a
    left join kcue_private.sheet_observed so on so.app_key = a.app_key and so.source = 'sheet_susi'
    left join lateral (
      select e.actor_label, e.at
      from kcue_private.result_entries e
      where e.app_key = a.app_key and e.source in ('student', 'staff')
      order by e.at desc, e.id desc limit 1
    ) le on true
    where a.year = p_year
  ), '[]'::jsonb);
end;
$$;

revoke execute on function kcue_private.app_registry_touch()                 from public, anon, authenticated;
revoke execute on function public.kcue_staff_orphan_results(text)            from public, anon, authenticated;
revoke execute on function public.kcue_staff_orphan_attach(text, text)       from public, anon, authenticated;
revoke execute on function public.kcue_staff_result_marks(text)              from public, anon, authenticated;
grant  execute on function public.kcue_staff_orphan_results(text)            to authenticated;
grant  execute on function public.kcue_staff_orphan_attach(text, text)       to authenticated;
grant  execute on function public.kcue_staff_result_marks(text)              to authenticated;

commit;
