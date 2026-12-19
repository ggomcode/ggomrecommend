-- =====================================================================
-- ggom(예시 사이트) 전용: 학생 이름을 모두 임의의 이름으로 바꾸기
--
--  ※ pogok 에서는 절대 실행하지 마세요. (학교 이름에 '포곡'이 있으면 멈춤)
--  ※ 되돌릴 수 없습니다. 실행 전에 Supabase 백업(Database > Backups)을 확인하세요.
--
--  - 바꾸는 것: 학생 이름(재학생·졸업생), 이름 해시, 보관함·설정 JSON 안의 학생 이름
--  - 그대로 두는 것: 학번·학년·반·번호·성적·신청·전화번호·학부모 이름·교사 이름 등 나머지 전부
--  - 같은 학생은 모든 표에서 같은 가짜 이름이 됩니다 (학번·학생 ID·이름 해시로 연결)
--  - 가짜 이름은 실행할 때마다 새로 만드는 비밀값을 섞어서 정하므로, 가짜 이름으로 진짜 이름을 되짚을 수 없습니다
--  - 앱은 'enc:' 로 시작하지 않는 이름을 그대로 보여 주므로, 가짜 이름은 평문으로 넣습니다
--    (학생 로그인은 가짜 이름 + 기존 전화번호로 됩니다)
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
  raise notice '학교 이름: % → 학생 이름을 임의로 바꿉니다.', coalesce(v_name, '(없음)');
end $$;

-- 1. 준비: 비밀값, 바꾸기 전 학생 이름 해시 -----------------------------------
create temp table _anon_salt on commit drop as select gen_random_uuid()::text as s;

-- 바꾸기 전 재학생·졸업생의 학생 ID·학번 → 이름 해시 (다른 표의 암호화된 이름을 같은 학생과 잇는 데 씀)
create temp table _anon_old on commit drop as
  select id::text as id, student_code::text as code, nullif(btrim(name_hash), '') as h
    from public.enrolled_students;
create index on _anon_old (id);
create index on _anon_old (code);

-- 평문 이름의 해시 (앱 hashText 와 같음: 앞뒤 공백 제거 후 SHA-256 16진수). 암호화된 값·빈 값은 null
create function pg_temp.anon_plain_hash(v text) returns text language sql immutable as $$
  select case when v is null or btrim(v) = '' or btrim(v) like 'enc:%' then null
              else encode(sha256(convert_to(btrim(v), 'UTF8')), 'hex') end
$$;

-- 가짜 이름: seed 가 같으면 같은 이름, seed 가 없으면 무작위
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
  h := decode(md5((select s from _anon_salt) || ':' || coalesce(seed, gen_random_uuid()::text)), 'hex');
  return sur[1 + get_byte(h, 0) % array_length(sur, 1)]
      || g1[1 + get_byte(h, 1) % array_length(g1, 1)]
      || g2[1 + get_byte(h, 2) % array_length(g2, 1)];
end $$;

create function pg_temp.anon_hash(v text) returns text language sql immutable as $$
  select encode(sha256(convert_to(btrim(v), 'UTF8')), 'hex')
$$;

-- 한 칸 바꾸기: 학생 ID → 이름 해시 칸 → 평문 이름 → 학번 순서로 같은 학생을 찾아 같은 가짜 이름을 넣음
--   (학번은 진급하면 다른 학생에게 넘어가므로 마지막에만 씀: 암호화된 이름에 다른 연결 고리가 없을 때)
--   p_hash: 이름 해시 칸(있으면 새 이름의 해시로 같이 바꿈), p_id/p_code: 학생 ID·학번 칸, p_where: 추가 조건
create function pg_temp.anon_col(p_tbl text, p_col text, p_hash text, p_id text, p_code text, p_where text)
returns void language plpgsql as $$
declare
  v_schema text := split_part(p_tbl, '.', 1);
  v_table  text := split_part(p_tbl, '.', 2);
  v_seed   text := '';
  v_sql    text;
  n        bigint;
begin
  if to_regclass(p_tbl) is null then
    raise notice '건너뜀(표 없음): %', p_tbl; return;
  end if;
  if not exists (select 1 from information_schema.columns c
                  where c.table_schema = v_schema and c.table_name = v_table and c.column_name = p_col) then
    raise notice '건너뜀(칸 없음): %.%', p_tbl, p_col; return;
  end if;
  if p_hash is not null and not exists (select 1 from information_schema.columns c
                  where c.table_schema = v_schema and c.table_name = v_table and c.column_name = p_hash) then p_hash := null; end if;
  if p_id is not null and not exists (select 1 from information_schema.columns c
                  where c.table_schema = v_schema and c.table_name = v_table and c.column_name = p_id) then p_id := null; end if;
  if p_code is not null and not exists (select 1 from information_schema.columns c
                  where c.table_schema = v_schema and c.table_name = v_table and c.column_name = p_code) then p_code := null; end if;

  v_seed := 'coalesce('
    || case when p_id   is not null then format('(select o.h from _anon_old o where o.id = t.%I::text limit 1), ', p_id) else '' end
    || case when p_hash is not null then format('nullif(btrim(t.%I), ''''), ', p_hash) else '' end
    || format('pg_temp.anon_plain_hash(t.%I)', p_col)
    || case when p_code is not null then format(', (select o.h from _anon_old o where o.code = t.%I::text limit 1)', p_code) else '' end
    || ')';

  v_sql := format('update %s t set %I = pg_temp.anon_name(%s)', p_tbl, p_col, v_seed)
        || format(' where t.%I is not null and btrim(t.%I) <> ''''', p_col, p_col)
        || coalesce(' and (' || p_where || ')', '');
  execute v_sql;
  get diagnostics n = row_count;

  if p_hash is not null then
    execute format('update %s t set %I = pg_temp.anon_hash(t.%I) where t.%I is not null and btrim(t.%I) <> ''''',
                   p_tbl, p_hash, p_col, p_col, p_col)
            || coalesce(' and (' || p_where || ')', '');
  end if;
  raise notice '%.% : %줄', p_tbl, p_col, n;
end $$;

-- 글자를 JSON 으로 읽기 (JSON 이 아니면 null)
create function pg_temp.try_jsonb(v text) returns jsonb language plpgsql immutable as $$
begin
  return v::jsonb;
exception when others then
  return null;
end $$;

-- JSON 안의 학생 이름 (보관함 행, 설정값). 이름 칸 옆에 name_hash 가 있으면 같이 바꿈
create function pg_temp.anon_json(j jsonb) returns jsonb language plpgsql as $$
declare
  r    jsonb := j;
  k    text;
  seed text;
  nm   text;
begin
  if j is null then return j; end if;
  if jsonb_typeof(j) = 'array' then
    return (select coalesce(jsonb_agg(pg_temp.anon_json(e) order by i), '[]'::jsonb)
              from jsonb_array_elements(j) with ordinality a(e, i));
  end if;
  if jsonb_typeof(j) <> 'object' then return j; end if;

  for k in select jsonb_object_keys(j) loop
    if k in ('name', 'student_name', 'studentName', 'old_name', 'new_name')
       and jsonb_typeof(j -> k) = 'string' and btrim(j ->> k) <> '' then
      seed := coalesce(
        (select o.h from _anon_old o where o.id = j ->> 'student_id' limit 1),
        case when k = 'name' then nullif(btrim(j ->> 'name_hash'), '') end,
        pg_temp.anon_plain_hash(j ->> k),
        (select o.h from _anon_old o where o.code = j ->> 'student_code' limit 1));
      nm := pg_temp.anon_name(seed);
      r := jsonb_set(r, array[k], to_jsonb(nm));
      if k = 'name' and jsonb_typeof(j -> 'name_hash') = 'string' and btrim(j ->> 'name_hash') <> '' then
        r := jsonb_set(r, '{name_hash}', to_jsonb(pg_temp.anon_hash(nm)));
      end if;
    elsif jsonb_typeof(j -> k) in ('object', 'array') then
      r := jsonb_set(r, array[k], pg_temp.anon_json(j -> k));
    end if;
  end loop;
  return r;
end $$;


-- 2. 학생 이름 칸 바꾸기 ----------------------------------------------------
--                       표                                    이름 칸          해시 칸       학생ID칸      학번 칸         조건
select pg_temp.anon_col('public.enrolled_students',           'name',          'name_hash',  'id',         'student_code', null);
select pg_temp.anon_col('public.profiles',                    'name',          null,         'id',         'student_code', $w$role = 'student'$w$);
select pg_temp.anon_col('public.csat_registration_records',   'name',          'name_hash',  null,         'student_code', null);
select pg_temp.anon_col('public.junior_college_recommendations','student_name', null,         'student_id', 'student_code', null);
select pg_temp.anon_col('public.counsel_logs',                'student_name',  null,         null,         'student_code', null);
select pg_temp.anon_col('public.disciplinary_students',       'name',          null,         null,         'student_code', null);
select pg_temp.anon_col('public.student_academic_records',    'student_name',  null,         'student_id', null,           null);
select pg_temp.anon_col('public.student_rural_addresses',     'student_name',  null,         'student_id', null,           null);
select pg_temp.anon_col('public.rollbook_records',            'name',          null,         'student_id', null,           null);
select pg_temp.anon_col('public.rollbook_student_notes',      'student_name',  null,         'student_id', null,           null);
select pg_temp.anon_col('public.rollbook_timetables',         'name',          null,         'student_id', null,           null);
select pg_temp.anon_col('kcue_private.applications',          'name',          'name_hash',  null,         'student_code', null);
select pg_temp.anon_col('kcue_private.app_registry',          'name',          'name_hash',  null,         'student_code', null);
select pg_temp.anon_col('kcue_private.manual_apps',           'name',          null,         null,         'student_code', null);
select pg_temp.anon_col('kcue_private.promotion_roster',      'old_name',      null,         null,         null,           null);
select pg_temp.anon_col('kcue_private.promotion_roster',      'new_name',      null,         null,         null,           null);

-- 학생이 쓴 기록의 작성자 이름 (교사 이름은 두고, 예전 학생 이름과 같은 것만)
do $$
begin
  if to_regclass('public.student_intent_history') is not null and exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'student_intent_history' and column_name = 'actor_name') then
    update public.student_intent_history t
       set actor_name = pg_temp.anon_name(pg_temp.anon_plain_hash(t.actor_name))
     where pg_temp.anon_plain_hash(t.actor_name) in (select h from _anon_old where h is not null);
  end if;
end $$;


-- 3. 대교협 결과 로그인 세션의 이름 해시: 같은 학생의 새 이름 해시로 ----------------
do $$
begin
  if to_regclass('kcue_private.student_sessions') is not null and exists (
       select 1 from information_schema.columns
        where table_schema = 'kcue_private' and table_name = 'student_sessions' and column_name = 'name_hash') then
    update kcue_private.student_sessions t
       set name_hash = pg_temp.anon_hash(pg_temp.anon_name(coalesce(
             (select o.h from _anon_old o where o.code = t.student_code::text limit 1),
             nullif(btrim(t.name_hash), ''))))
     where t.name_hash is not null;
  end if;
end $$;


-- 4. JSON 안의 학생 이름 -----------------------------------------------------
-- 4-1. 영역별 평가 자료(설정값): [{student_code, name, value}, ...]
update public.config c
   set value = pg_temp.anon_json(pg_temp.try_jsonb(c.value))::text
 where c.key like 'eval_base_data_%'
   and pg_temp.try_jsonb(c.value) is not null;

-- 4-2. 연도별 보관함(학추·농어촌)에 들어 있는 학생 명단·주소·학적 행과 설정값
do $$
begin
  if to_regclass('kcue_private.year_archive_rows') is not null then
    update kcue_private.year_archive_rows r
       set row = pg_temp.anon_json(r.row)
     where r.table_name in ('enrolled_students', 'student_rural_addresses', 'student_academic_records');

    update kcue_private.year_archive_rows r
       set row = jsonb_set(r.row, '{value}', to_jsonb(pg_temp.anon_json(pg_temp.try_jsonb(r.row ->> 'value'))::text))
     where r.table_name = 'config'
       and r.row ->> 'key' like 'eval_base_data_%'
       and pg_temp.try_jsonb(r.row ->> 'value') is not null;
  end if;
end $$;

-- 브라우저에 남은 예전 이름 캐시는 각자 다시 불러오면 새 이름으로 바뀝니다.

commit;


-- 5. 확인 -----------------------------------------------------------------
-- 5-1. 암호화된(=예전) 학생 이름이 남은 줄 수: 모두 0 이어야 함 (표가 없으면 빈칸)
create function pg_temp.count_enc(p_tbl text, p_col text, p_where text) returns bigint language plpgsql as $$
declare n bigint;
begin
  if to_regclass(p_tbl) is null or not exists (select 1 from information_schema.columns c
       where c.table_schema = split_part(p_tbl, '.', 1) and c.table_name = split_part(p_tbl, '.', 2) and c.column_name = p_col) then
    return null;
  end if;
  execute format('select count(*) from %s where %I like ''enc:%%''', p_tbl, p_col) || coalesce(' and (' || p_where || ')', '') into n;
  return n;
end $$;

select t, c, pg_temp.count_enc(t, c, w) as enc_left
  from (values ('public.enrolled_students', 'name', null),
               ('public.profiles', 'name', $w$role = 'student'$w$),
               ('public.csat_registration_records', 'name', null),
               ('public.junior_college_recommendations', 'student_name', null),
               ('public.counsel_logs', 'student_name', null),
               ('public.student_academic_records', 'student_name', null),
               ('public.student_rural_addresses', 'student_name', null),
               ('public.rollbook_records', 'name', null),
               ('public.rollbook_student_notes', 'student_name', null),
               ('public.rollbook_timetables', 'name', null),
               ('kcue_private.applications', 'name', null)) v(t, c, w);
-- 5-2. 예시: 3학년 1반 앞 5명
select student_code, name from public.enrolled_students where grade = 3 and class_no = 1 order by student_no limit 5;

-- 5-3. 이 SQL이 다루지 않은 '이름' 칸 목록 (학생 이름이 들어 있는지 눈으로 확인)
select table_schema, table_name, column_name
  from information_schema.columns
 where table_schema in ('public', 'kcue_private', 'app_private')
   and column_name ~* '(^|_)(name|student_name|actor_name)$'
   and (table_schema || '.' || table_name || '.' || column_name) not in (
     'public.enrolled_students.name', 'public.profiles.name', 'public.csat_registration_records.name',
     'public.junior_college_recommendations.student_name', 'public.counsel_logs.student_name',
     'public.disciplinary_students.name', 'public.student_academic_records.student_name',
     'public.student_rural_addresses.student_name', 'public.rollbook_records.name',
     'public.rollbook_student_notes.student_name', 'public.rollbook_timetables.name',
     'kcue_private.applications.name', 'kcue_private.app_registry.name', 'kcue_private.manual_apps.name',
     'kcue_private.promotion_roster.old_name', 'kcue_private.promotion_roster.new_name',
     'public.student_intent_history.actor_name')
 order by 1, 2, 3;
