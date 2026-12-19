-- =====================================================================
-- ggom(예시 사이트) 전용: 꼼스카(sca) 학생 이름을 ggomsuite 의 바뀐 이름으로 맞추기
--
--  ggom_anonymize_student_names.sql 이 ggomsuite(public·kcue) 학생 이름만 바꾸고
--  꼼스카(sca 스키마)는 빠뜨렸던 것을 보완합니다.
--
--  ※ pogok 에서는 절대 실행하지 마세요. (학교 이름에 '포곡'이 있으면 멈춤)
--  ※ 되돌릴 수 없습니다. 실행 전에 Supabase 백업(Database > Backups)을 확인하세요.
--
--  - 바꾸는 것
--      sca.applicant_pool.name        (꼼스카 학생 명단)
--      sca.profiles_student.full_name (승인된 학생 프로필)
--      sca.attendance_daily.student_name (출석 일지에 찍혀 있는 이름)
--  - 이름을 정하는 방법
--      학번이 ggomsuite 재학생 명단에 있으면 → 그 학생의 (바뀐) 이름
--      없으면(졸업생·전출생 등) → 임의의 가짜 이름
--      같은 학번이 꼼스카 명단에 여러 줄이면 → 승인 > 대기 > 거절 순으로 한 줄만 명단 이름, 나머지는 가짜 이름
--        (이름+학번 중복 금지 규칙 때문)
--  - 그대로 두는 것: 학번·승인 상태·서약·서명·전화번호·출석 기록 등 나머지 전부
--  - Supabase SQL Editor 에서 이 파일 전체를 한 번에 실행하세요. 중간에 오류가 나면 아무것도 바뀌지 않습니다.
-- =====================================================================

begin;

-- 0. 학교 확인 -----------------------------------------------------------
do $$
declare v_name text;
begin
  select value into v_name from public.config where key = 'school_name';
  if coalesce(v_name, '') like '%포곡%' then
    raise exception '학교 이름이 "%" 입니다. 이 SQL은 ggom(예시 사이트)에서만 실행하세요.', v_name;
  end if;
  raise notice '학교 이름: % → 꼼스카 학생 이름을 맞춥니다.', coalesce(v_name, '(없음)');
end $$;

-- 1. 가짜 이름 만들기 (ggom_anonymize_student_names.sql 과 같은 방식) ----------
create temp table _sca_salt on commit drop as select gen_random_uuid()::text as s;

create function pg_temp.anon_name(seed text) returns text language plpgsql volatile as $$
declare
  sur  text[] := array['김','이','박','최','정','강','조','윤','장','임','한','오','서','신','권','황','안','송','전','홍',
                       '유','고','문','양','손','배','백','허','남','심','노','하','곽','성','차','주','우','구','민','류'];
  g1   text[] := array['가','건','경','다','도','동','민','서','수','시','아','예','유','윤','은','재','정','주','준','지',
                       '진','하','현','혜','호','태','소','세','승','채','나','라','미','보','상','성','연','영','우','원',
                       '이','인','한','해','희','규','기','나','루','온'];
  g2   text[] := array['빈','연','윤','진','현','아','은','우','원','민','서','준','호','희','율','린','혁','훈','영','경',
                       '수','성','하','후','람','솔','온','슬','결','담','별','찬','환','석','혜','인','유','주','나','미',
                       '정','재','기','규','설','안','완','균','도','예'];
  h    bytea;
begin
  h := decode(md5((select s from _sca_salt) || ':' || coalesce(seed, gen_random_uuid()::text)), 'hex');
  return sur[1 + get_byte(h, 0) % array_length(sur, 1)]
      || g1[1 + get_byte(h, 1) % array_length(g1, 1)]
      || g2[1 + get_byte(h, 2) % array_length(g2, 1)];
end $$;

-- 2. 재학생 명단: 학번 → (바뀐) 이름. 암호화된 이름(enc:)은 쓰지 않음 -------------
create temp table _sca_roster on commit drop as
  select distinct on (code) code, name
    from (
      select regexp_replace(coalesce(student_code::text, ''), '[^0-9]', '', 'g') as code,
             btrim(name) as name
        from public.enrolled_students
       where is_enrolled = true
         and coalesce(btrim(name), '') <> ''
         and btrim(name) not like 'enc:%'
    ) r
   where code <> ''
   order by code, name;

-- 3. 꼼스카 명단 각 줄의 새 이름 정하기 ---------------------------------------
create temp table _sca_new on commit drop as
  select p.id,
         p.student_id,
         p.name as old_name,
         case when r.name is not null and p.rn = 1 then r.name
              else pg_temp.anon_name(p.id::text) end as new_name
    from (
      select a.*,
             regexp_replace(coalesce(a.student_id, ''), '[^0-9]', '', 'g') as code,
             row_number() over (
               partition by regexp_replace(coalesce(a.student_id, ''), '[^0-9]', '', 'g')
               order by case a.status when 'approved' then 0 when 'rejected' then 2 else 1 end, a.updated_at desc nulls last, a.created_at desc nulls last, a.id
             ) as rn
        from sca.applicant_pool a
       where coalesce(a.role, 'student') = 'student'
    ) p
    left join _sca_roster r on r.code = p.code;

-- 가짜 이름이 우연히 같은 학번의 다른 줄과 겹치면 다시 뽑음
do $$
declare n int; tries int := 0;
begin
  loop
    with d as (
      select id, row_number() over (partition by student_id, new_name order by id) as k from _sca_new
    )
    update _sca_new t set new_name = pg_temp.anon_name(null)
      from d where d.id = t.id and d.k > 1;
    get diagnostics n = row_count;
    exit when n = 0;
    tries := tries + 1;
    if tries > 20 then raise exception '이름 중복을 풀지 못했습니다. 다시 실행해 주세요.'; end if;
  end loop;
end $$;

-- 4. 바꾸기 --------------------------------------------------------------
-- 이름+학번 중복 금지 규칙에 잠시 걸리지 않도록, 먼저 임시 이름으로 바꾼 뒤 새 이름으로
update sca.applicant_pool a set name = '__tmp__' || a.id::text
  from _sca_new n where n.id = a.id and a.name is distinct from n.new_name;

update sca.applicant_pool a set name = n.new_name, updated_at = now()
  from _sca_new n where n.id = a.id and a.name = '__tmp__' || a.id::text;

-- 승인된 학생 프로필 (트리거가 승인된 학생은 이미 맞추지만, 승인 취소·반려 학생까지 모두)
update sca.profiles_student s set full_name = a.name, updated_at = now()
  from sca.applicant_pool a
 where a.id = s.id and s.full_name is distinct from a.name;

-- 꼼스카 명단에 없는 옛 프로필(명단에서 지운 학생)은 가짜 이름
update sca.profiles_student s set full_name = pg_temp.anon_name(s.id::text), updated_at = now()
 where not exists (select 1 from sca.applicant_pool a where a.id = s.id)
   and coalesce(s.full_name, '') <> '';

-- 출석 일지에 찍혀 있는 이름
update sca.attendance_daily d set student_name = s.full_name
  from sca.profiles_student s
 where s.id = d.student_id and d.student_name is distinct from s.full_name;

update sca.attendance_daily d set student_name = pg_temp.anon_name(d.student_id::text)
 where not exists (select 1 from sca.profiles_student s where s.id = d.student_id)
   and coalesce(d.student_name, '') <> '';

-- 키오스크가 마지막으로 보고한 화면 상태(JSON)에 이름이 남아 있을 수 있어 비움 (다음 보고 때 새로 채워짐)
update sca.kiosks set last_status = null where last_status is not null;

-- 5. 결과 ----------------------------------------------------------------
select count(*) filter (where n.old_name is distinct from n.new_name)                         as "바뀐 명단 줄",
       count(*) filter (where r.code is not null and n.new_name = r.name)                     as "재학생 이름으로",
       count(*) filter (where r.code is null or n.new_name is distinct from r.name)           as "가짜 이름으로"
  from _sca_new n
  left join _sca_roster r on r.code = regexp_replace(coalesce(n.student_id, ''), '[^0-9]', '', 'g');

commit;

-- 확인용 (실행 후 따로): 3학년 1반 앞 5명이 ggomsuite 와 같은 이름인지
-- select a.student_id, a.name as sca_name, e.name as ggomsuite_name
--   from sca.applicant_pool a
--   left join public.enrolled_students e on e.student_code::text = a.student_id and e.is_enrolled
--  order by a.student_id limit 5;
