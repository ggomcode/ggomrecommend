-- =====================================================================
-- KCUE 대입통계 Supabase · 3b단계: 전송 기록 행(졸업생·전문대 등)에 '지역'·'전형유형' 채우기
-- ---------------------------------------------------------------------
-- 전제   : phase3_stat 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
--
-- 문제   : '2027수시'에 없는 지원(전송 시트에서 만든 행)은 '지역'·'전형유형' 칸이 비어
--          수도권 지원 0%, 교과/종합 필터에서 빠지는 문제가 있었다.
-- 해결   : 0) 같은 학생이 '2027수시'에 적은 같은 대학 행(학과·전형이 가장 잘 맞는 행)의 '지역'
--          0-1) 직접 지정한 대학+학과 지역 (univ_dept_region_manual)
--          1) 수시·정시 시트 + 대입 경쟁률 자료(2025~2027, 이 파일에서 표 생성)에서 같은 대학명의 '지역'
--          1-0) 전문대학 목록(126개교, 이 파일에 수록)에서 이름이 같은 학교의 '지역'
--          1-1) 같은 대학 + 같은 학과(모집단위)(+전형) 행의 '지역' — 단국대 죽전/천안처럼 캠퍼스 구분
--          (위 모두 지역이 하나로만 나올 때만 사용)
--          2) 없으면 대학 기본명으로 찾되, 지역이 하나로만 나오는 대학만 사용
--          3) 그래도 없으면 아래 수도권 대학 기본표 사용 (캠퍼스가 여러 지역인 대학은 표에서 제외)
--          4) 끝내 모르면 빈칸 (수도권으로 세지 않음)
--          전형유형은 같은 대학·같은 전형명이 시트에 있으면 그 값을, 없으면 전형명 속 단어(교과/종합/논술/실기)로 추정.
--
-- 경쟁률 자동 매칭 (2026-12-15 추가): '2027수시' 시트의 CE:DR 열을 더 이상 쓰지 않는다.
--          통계 행을 만들 때 시트의 CE:DR 값을 지우고, 경쟁률 자료(comp_rows)와 자동으로 짝지은 결과를
--          같은 이름의 칸([2027_매칭]경쟁률(수치) 등)으로 붙인다 → 앱 코드는 그대로.
--          결과는 comp_match_cache 에 저장, 경쟁률 자료가 바뀌거나 이 파일을 실행하면 다시 계산.
-- =====================================================================

begin;

-- 행 객체에서 칸 읽기 (머리글의 공백·줄바꿈 무시)
create or replace function kcue_private.okey(p_o jsonb, p_key text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(
    nullif(btrim(p_o->>p_key), ''),
    (select nullif(btrim(e.value), '')
       from jsonb_each_text(p_o) e
      where regexp_replace(e.key, '\s+', '', 'g') = p_key
        and nullif(btrim(e.value), '') is not null
      limit 1));
$$;

-- 수도권 대학 기본표 (대학 기본명 = kcue_private.univ_base 결과)
create table if not exists kcue_private.univ_region_seed (
  base   text primary key,
  region text not null
);
alter table kcue_private.univ_region_seed enable row level security;
revoke all on kcue_private.univ_region_seed from public, anon, authenticated;

insert into kcue_private.univ_region_seed (base, region)
select b, '서울' from unnest(array[
  '서울','서강','이화여자','서울시립','숙명여자','국민','숭실','세종','광운','서울과학기술','서울여자',
  '덕성여자','동덕여자','성신여자','삼육','한성','서경','총신','감리교신학','한국체육','서울교육',
  '추계예술','장로회신학','한국성서','서울한영',
  '동양미래','명지전문','배화여자','삼육보건','서울여자간호','숭의여자','인덕','한양여자','서일',
  '정화예술','백석예술'
]) b
union all
select b, '경기' from unnest(array[
  '아주','수원','한신','평택','대진','신한','강남','용인','차의과학','안양','협성','루터','서울신학',
  '한국항공','한국공학','성결','칼빈',
  '경기과학기술','경민','경복','계원예술','국제','김포','농협','동남보건','동서울','동원','동아방송예술',
  '두원공과','부천','서정','수원과학','수원여자','신구','신안산','안산','여주','연성','오산',
  '용인예술과학','웅지세무','유한','장안','청강문화산업','한국관광','한국복지','대림','서울예술','한국철도'
]) b
union all
select b, '인천' from unnest(array[
  '인천','인하','인천가톨릭','경인교육','인하공업전문','경인여자','재능'
]) b
on conflict (base) do update set region = excluded.region;

-- 대학명(전송 시트 표기 그대로) → 지역 표 (기본명 표보다 우선)
--  - 전송 시트는 분교를 '고려대학교 세종캠퍼스'처럼 따로 적으므로, 캠퍼스 표기가 없는 이름은 본교로 본다.
--  - 단국대·상명대·홍익대·서영대·대경대·중부대처럼 같은 이름으로 수도권·지방 캠퍼스가 섞일 수 있는 대학은 넣지 않음.
create table if not exists kcue_private.univ_region_exact (
  name_key text primary key,   -- kcue_private.clean_text(대학명)
  region   text not null
);
alter table kcue_private.univ_region_exact enable row level security;
revoke all on kcue_private.univ_region_exact from public, anon, authenticated;

insert into kcue_private.univ_region_exact (name_key, region)
select kcue_private.clean_text(n), r from (values
  -- 본교 (분교는 별도 이름)
  ('고려대학교', '서울'), ('연세대학교', '서울'), ('건국대학교', '서울'), ('한양대학교', '서울'), ('동국대학교', '서울'),
  -- 캠퍼스가 모두 수도권
  ('경희대학교', '서울'), ('중앙대학교', '서울'), ('한국외국어대학교', '서울'), ('성균관대학교', '서울'),
  ('명지대학교', '서울'), ('가천대학교', '경기'), ('경기대학교', '경기'), ('가톨릭대학교', '경기'),
  -- 분교 표기
  ('고려대학교 세종캠퍼스', '세종'), ('연세대학교 미래캠퍼스', '강원'), ('건국대학교글로컬캠퍼스', '충북'),
  ('한양대학교ERICA캠퍼스', '경기'),
  -- 수도권
  ('한국폴리텍I성남대학', '경기'), ('서울기독대학교', '서울'),
  -- 비수도권 (전문대 등)
  ('혜전대학교', '충남'), ('백석문화대학교', '충남'), ('한국영상대학교', '세종'), ('대전과학기술대학교', '대전'),
  ('강동대학교', '충북'), ('전주비전대학교', '전북'), ('강릉영동대학', '강원'), ('강원도립대학교', '강원'),
  ('우송정보대학', '대전'), ('충청대학교', '충북'), ('대덕대학', '대전'), ('대원대학교', '충북'),
  ('한림성심대학', '강원'), ('건양대학교', '충남'), ('김천대학', '경북'), ('대전보건대학교', '대전'),
  ('경성대학교', '부산'), ('송호대학교', '강원'), ('신성대학교', '충남'), ('영진전문대학교', '대구'),
  ('경북전문대학', '경북'), ('충남도립대학교', '충남'), ('충북도립대학교', '충북'), ('충북보건과학대학교', '충북'),
  ('경북대학교', '대구'), ('호산대학교', '경북'), ('울산과학대학교', '울산'), ('유원대학교', '충북'),
  ('고신대학교', '부산'), ('경남정보대학교', '부산'), ('마산대학', '경남'), ('동의과학대학', '부산'),
  ('대구과학대학교', '대구'), ('수성대학교', '대구'), ('구미대학교', '경북'), ('아주자동차대학', '충남'),
  ('안동과학대학교', '경북'), ('선린대학', '경북'), ('가야대학교', '경남'), ('연암대학교', '충남'),
  ('영남이공대학교', '대구'), ('대구보건대학', '대구'), ('우석대학교', '전북'), ('부산보건대학교', '부산')
) v(n, r)
on conflict (name_key) do update set region = excluded.region;

-- 대학 + 학과로 직접 정한 지역 (자료로는 캠퍼스를 정할 수 없는 경우, 사용자 지정)
--  ub = kcue_private.univ_base(대학명), dc = kcue_private.dept_core(모집단위 학과 부분)
create table if not exists kcue_private.univ_dept_region_manual (
  ub     text not null,
  dc     text not null,
  region text not null,
  note   text,
  primary key (ub, dc)
);
alter table kcue_private.univ_dept_region_manual enable row level security;
revoke all on kcue_private.univ_dept_region_manual from public, anon, authenticated;

insert into kcue_private.univ_dept_region_manual (ub, dc, region, note)
select kcue_private.univ_base(u), kcue_private.dept_core(d), r, n from (values
  ('중부대학교', '연극영화학전공', '경기', '고양·금산 모두 연극·영화 있음 → 고양으로 지정 (2026-12-15)')
) v(u, d, r, n)
on conflict (ub, dc) do update set region = excluded.region, note = excluded.note;

-- ---------------------------------------------------------------------
-- 전문대학 목록 (스프레드시트 1BAQ4Ho7VrkYAZciG3Mu4Uvw00HAkmqV1, 126개교)
--  - 설립구분: 공립 / 사립 / 전공(전공대학, 모두 사립)
--  - 경쟁률 자료에는 전문대가 없어서, 전문대 지역은 이 표로 찾는다.
--  - 이름 비교는 '대학교'와 '대학'을 같게 본다 (전송 시트의 '강릉영동대학' = 목록의 '강릉영동대학교').
--  - 캠퍼스 표기가 붙은 이름('…파주캠퍼스' 등)은 이 표로 정하지 않는다 (본교 지역으로 잘못 붙는 것 방지).
-- ---------------------------------------------------------------------
create or replace function kcue_private.college_key(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(kcue_private.clean_text(p), '대학교$', '대학');
$$;

create table if not exists kcue_private.college_list (
  name_key   text primary key,   -- kcue_private.college_key(대학명)
  name       text not null,
  found_type text not null check (found_type in ('공립', '사립', '전공')),
  region     text not null
);
alter table kcue_private.college_list enable row level security;
revoke all on kcue_private.college_list from public, anon, authenticated;

insert into kcue_private.college_list (name_key, name, found_type, region)
select kcue_private.college_key(n), n, t, r from (values
  ('강원도립대학교', '공립', '강원'),
  ('충남도립대학교', '공립', '충남'),
  ('충북도립대학교', '공립', '충북'),
  ('강릉영동대학교', '사립', '강원'),
  ('세경대학교', '사립', '강원'),
  ('송곡대학교', '사립', '강원'),
  ('송호대학교', '사립', '강원'),
  ('한국골프과학기술대학교', '사립', '강원'),
  ('한림성심대학교', '사립', '강원'),
  ('경기과학기술대학교', '사립', '경기'),
  ('경민대학교', '사립', '경기'),
  ('경복대학교', '사립', '경기'),
  ('계원예술대학교', '사립', '경기'),
  ('국제대학교', '사립', '경기'),
  ('김포대학교', '사립', '경기'),
  ('농협대학교', '사립', '경기'),
  ('대림대학교', '사립', '경기'),
  ('동남보건대학교', '사립', '경기'),
  ('동서울대학교', '사립', '경기'),
  ('동아방송예술대학교', '사립', '경기'),
  ('동원대학교', '사립', '경기'),
  ('두원공과대학교', '사립', '경기'),
  ('부천대학교', '사립', '경기'),
  ('서울예술대학교', '사립', '경기'),
  ('서정대학교', '사립', '경기'),
  ('수원과학대학교', '사립', '경기'),
  ('수원여자대학교', '사립', '경기'),
  ('신구대학교', '사립', '경기'),
  ('신안산대학교', '사립', '경기'),
  ('안산대학교', '사립', '경기'),
  ('여주대학교', '사립', '경기'),
  ('연성대학교', '사립', '경기'),
  ('오산대학교', '사립', '경기'),
  ('용인예술과학대학교', '사립', '경기'),
  ('웅지세무대학교', '사립', '경기'),
  ('유한대학교', '사립', '경기'),
  ('장안대학교', '사립', '경기'),
  ('청강문화산업대학교', '사립', '경기'),
  ('한국관광대학교', '사립', '경기'),
  ('거제대학교', '사립', '경남'),
  ('김해대학교', '사립', '경남'),
  ('동원과학기술대학교', '사립', '경남'),
  ('마산대학교', '사립', '경남'),
  ('연암공과대학교', '사립', '경남'),
  ('진주보건대학교', '사립', '경남'),
  ('창원문성대학교', '사립', '경남'),
  ('한국승강기대학교', '사립', '경남'),
  ('가톨릭상지대학교', '사립', '경북'),
  ('경북과학대학교', '사립', '경북'),
  ('경북보건대학교', '사립', '경북'),
  ('경북전문대학교', '사립', '경북'),
  ('구미대학교', '사립', '경북'),
  ('대경대학교', '사립', '경북'),
  ('문경대학교', '사립', '경북'),
  ('선린대학교', '사립', '경북'),
  ('성운대학교', '사립', '경북'),
  ('안동과학대학교', '사립', '경북'),
  ('영남외국어대학', '사립', '경북'),
  ('포항대학교', '사립', '경북'),
  ('호산대학교', '사립', '경북'),
  ('광주보건대학교', '사립', '광주'),
  ('기독간호대학교', '사립', '광주'),
  ('동강대학교', '사립', '광주'),
  ('서영대학교', '사립', '광주'),
  ('조선이공대학교', '사립', '광주'),
  ('계명문화대학교', '사립', '대구'),
  ('대구공업대학교', '사립', '대구'),
  ('대구과학대학교', '사립', '대구'),
  ('대구보건대학교', '사립', '대구'),
  ('수성대학교', '사립', '대구'),
  ('영남이공대학교', '사립', '대구'),
  ('영진전문대학교', '사립', '대구'),
  ('대덕대학교', '사립', '대전'),
  ('대전과학기술대학교', '사립', '대전'),
  ('대전보건대학교', '사립', '대전'),
  ('우송정보대학', '사립', '대전'),
  ('경남정보대학교', '사립', '부산'),
  ('대동대학교', '사립', '부산'),
  ('동의과학대학교', '사립', '부산'),
  ('부산경상대학교', '사립', '부산'),
  ('부산과학기술대학교', '사립', '부산'),
  ('부산보건대학교', '사립', '부산'),
  ('부산여자대학교', '사립', '부산'),
  ('부산예술대학교', '사립', '부산'),
  ('동양미래대학교', '사립', '서울'),
  ('명지전문대학', '사립', '서울'),
  ('배화여자대학교', '사립', '서울'),
  ('삼육보건대학교', '사립', '서울'),
  ('서울여자간호대학교', '사립', '서울'),
  ('서일대학교', '사립', '서울'),
  ('숭의여자대학교', '사립', '서울'),
  ('인덕대학교', '사립', '서울'),
  ('한양여자대학교', '사립', '서울'),
  ('한국영상대학교', '사립', '세종'),
  ('울산과학대학교', '사립', '울산'),
  ('춘해보건대학교', '사립', '울산'),
  ('경인여자대학교', '사립', '인천'),
  ('인하공업전문대학', '사립', '인천'),
  ('재능대학교', '사립', '인천'),
  ('나주대학교', '사립', '전남'),
  ('동아보건대학교', '사립', '전남'),
  ('목포과학대학교', '사립', '전남'),
  ('순천제일대학교', '사립', '전남'),
  ('전남과학대학교', '사립', '전남'),
  ('청암대학교', '사립', '전남'),
  ('한영대학교', '사립', '전남'),
  ('군산간호대학교', '사립', '전북'),
  ('군장대학교', '사립', '전북'),
  ('백제예술대학교', '사립', '전북'),
  ('전북과학대학교', '사립', '전북'),
  ('전주기전대학', '사립', '전북'),
  ('전주비전대학교', '사립', '전북'),
  ('제주관광대학교', '사립', '제주'),
  ('제주한라대학교', '사립', '제주'),
  ('백석문화대학교', '사립', '충남'),
  ('신성대학교', '사립', '충남'),
  ('아주자동차대학교', '사립', '충남'),
  ('연암대학교', '사립', '충남'),
  ('혜전대학교', '사립', '충남'),
  ('강동대학교', '사립', '충북'),
  ('대원대학교', '사립', '충북'),
  ('충북보건과학대학교', '사립', '충북'),
  ('충청대학교', '사립', '충북'),
  ('정화예술대학교', '전공', '서울'),
  ('국제예술대학교', '전공', '서울'),
  ('백석예술대학교', '전공', '서울')
) v(n, t, r)
on conflict (name_key) do update
  set name = excluded.name, found_type = excluded.found_type, region = excluded.region;

revoke execute on function kcue_private.college_key(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 대입 경쟁률 자료 (진학사 수시 경쟁률 전수 조사: 2027·2026·2025 각 스프레드시트)
--  - 공개 자료지만 다른 표와 똑같이 kcue_private 에 두고 직접 조회는 막는다.
--  - 원본 시트의 Apps Script(SupabaseSync.gs '⑤ 경쟁률 자료 동기화')가 동기화 토큰으로 올린다.
--  - 학년도마다 허용된 스프레드시트 ID 가 정해져 있고, 행의 '학년도' 값이 다르면 거부한다.
--  - 행 수가 정확히 맞을 때만 교체 (중간 실패 시 이전 자료 유지)
-- ---------------------------------------------------------------------
insert into kcue_private.settings (key, value)
values ('comp_spreadsheet_ids',
        '2027:1Ca-XYbbwY0zYGfIlg-meGAe_Uz5x8MoL,2026:1ErHNAikfZntqvatkDXs6H6U4He_DRlek,2025:1xncObsqZabYoDbp-0NyucMDqlb1YfxyX')
on conflict (key) do update set value = excluded.value;

create table if not exists kcue_private.comp_batches (
  id             uuid primary key default gen_random_uuid(),
  year           integer not null check (year between 2000 and 2100),
  spreadsheet_id text not null,
  header         jsonb not null check (jsonb_typeof(header) = 'array'),
  expected_rows  integer not null check (expected_rows between 1 and 100000),
  status         text not null default 'staging' check (status in ('staging', 'committed')),
  created_at     timestamptz not null default now(),
  committed_at   timestamptz
);

create table if not exists kcue_private.comp_rows (
  batch_id    uuid    not null references kcue_private.comp_batches(id) on delete cascade,
  row_no      integer not null check (row_no >= 1),
  year_text   text,
  univ        text,      -- 대학명 (캠퍼스 포함: 단국대학교(죽전))
  region      text,      -- 지역
  track       text,      -- 전형명
  sel_type    text,      -- 선발유형
  group_name  text,      -- 통합그룹명
  field       text,      -- 계열
  dept        text,      -- 모집단위
  quota_text  text,      -- 모집인원(표시용)
  quota       numeric,   -- 모집인원(합산용)
  applicants  numeric,   -- 지원인원
  rate_text   text,      -- 경쟁률(표시용)
  rate        numeric,   -- 경쟁률(수치)
  dept_group  text,      -- 통합모집학과군
  nk          text,      -- 비교용: clean_text(대학명)
  ub          text,      -- 비교용: univ_base(대학명)
  dc          text,      -- 비교용: dept_core(모집단위)
  tk          text,      -- 비교용: clean_text(전형명)
  primary key (batch_id, row_no)
);

create table if not exists kcue_private.comp_current (
  year         integer primary key,
  batch_id     uuid not null references kcue_private.comp_batches(id),
  committed_at timestamptz not null
);

alter table kcue_private.comp_batches enable row level security;
alter table kcue_private.comp_rows    enable row level security;
alter table kcue_private.comp_current enable row level security;
revoke all on kcue_private.comp_batches, kcue_private.comp_rows, kcue_private.comp_current from public, anon, authenticated;

create or replace function kcue_private.to_num(p text)
returns numeric language sql immutable set search_path = '' as $$
  select case when replace(btrim(coalesce(p, '')), ',', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
              then replace(btrim(p), ',', '')::numeric end;
$$;

-- 학년도별 허용 스프레드시트 확인
create or replace function kcue_private.check_comp_source(p_spreadsheet_id text, p_year integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_list text;
begin
  select s.value into v_list from kcue_private.settings s where s.key = 'comp_spreadsheet_ids';
  if v_list is null or p_spreadsheet_id is null or p_year is null
     or not ((p_year::text || ':' || p_spreadsheet_id) = any (string_to_array(v_list, ','))) then
    raise exception 'spreadsheet is not allowed' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.kcue_comp_begin(
  p_token text, p_spreadsheet_id text, p_year integer, p_header jsonb, p_expected_rows integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform kcue_private.check_sync_token(p_token);
  perform kcue_private.check_comp_source(p_spreadsheet_id, p_year);

  if p_header is null or jsonb_typeof(p_header) <> 'array' or jsonb_array_length(p_header) > 200 then
    raise exception 'invalid header';
  end if;
  if kcue_private.col_idx(p_header, array['대학명']) is null
     or kcue_private.col_idx(p_header, array['지역']) is null
     or kcue_private.col_idx(p_header, array['모집단위']) is null then
    raise exception 'header must contain 대학명, 지역, 모집단위';
  end if;
  if p_expected_rows is null or p_expected_rows < 1 or p_expected_rows > 100000 then
    raise exception 'invalid expected_rows';
  end if;

  delete from kcue_private.comp_batches b
  where b.year = p_year and b.status = 'staging' and b.created_at < now() - interval '1 hour';

  insert into kcue_private.comp_batches (year, spreadsheet_id, header, expected_rows)
  values (p_year, p_spreadsheet_id, p_header, p_expected_rows)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.kcue_comp_push(p_token text, p_batch_id uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_status text; v_created timestamptz; v_year integer; h jsonb;
  i_year int; i_univ int; i_reg int; i_track int; i_sel int; i_grp int; i_field int; i_dept int;
  i_qt int; i_q int; i_app int; i_rt int; i_r int; i_dg int;
  v_count integer;
begin
  perform kcue_private.check_sync_token(p_token);

  select b.status, b.created_at, b.year, b.header into v_status, v_created, v_year, h
  from kcue_private.comp_batches b where b.id = p_batch_id;
  if v_status is null or v_status <> 'staging' or v_created < now() - interval '1 hour' then
    raise exception 'batch is not open';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 3000
     or octet_length(p_rows::text) > 4 * 1024 * 1024 then
    raise exception 'invalid rows payload';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'r') is distinct from 'number'
       or (e ->> 'r') !~ '^[0-9]{1,6}$'
       or jsonb_typeof(e -> 'c') is distinct from 'array'
       or jsonb_array_length(e -> 'c') > 200
  ) then
    raise exception 'invalid row shape';
  end if;

  i_year  := kcue_private.col_idx(h, array['학년도']);
  i_univ  := kcue_private.col_idx(h, array['대학명']);
  i_reg   := kcue_private.col_idx(h, array['지역']);
  i_track := kcue_private.col_idx(h, array['전형명']);
  i_sel   := kcue_private.col_idx(h, array['선발유형']);
  i_grp   := kcue_private.col_idx(h, array['통합그룹명']);
  i_field := kcue_private.col_idx(h, array['계열']);
  i_dept  := kcue_private.col_idx(h, array['모집단위']);
  i_qt    := kcue_private.col_idx(h, array['모집인원(표시용)']);
  i_q     := kcue_private.col_idx(h, array['모집인원(합산용)', '모집인원']);
  i_app   := kcue_private.col_idx(h, array['지원인원']);
  i_rt    := kcue_private.col_idx(h, array['경쟁률(표시용)']);
  i_r     := kcue_private.col_idx(h, array['경쟁률(수치)', '경쟁률']);
  i_dg    := kcue_private.col_idx(h, array['통합모집학과군']);

  -- 다른 학년도 파일을 잘못 올리는 것 방지
  if i_year is not null and exists (
    select 1 from jsonb_array_elements(p_rows) e
    where kcue_private.cell(e -> 'c', i_year) <> ''
      and kcue_private.cell(e -> 'c', i_year) !~ ('^' || v_year::text)
  ) then
    raise exception 'year mismatch: rows are not %', v_year;
  end if;

  insert into kcue_private.comp_rows (
    batch_id, row_no, year_text, univ, region, track, sel_type, group_name, field, dept,
    quota_text, quota, applicants, rate_text, rate, dept_group, nk, ub, dc, tk)
  select p_batch_id, x.r, x.yr, x.u, x.reg, x.tr, x.sel, x.grp, x.fld, x.d,
         x.qt, kcue_private.to_num(x.q), kcue_private.to_num(x.ap), x.rt, kcue_private.to_num(x.rn), x.dg,
         nullif(kcue_private.clean_text(x.u), ''),
         nullif(kcue_private.univ_base(x.u), ''),
         nullif(kcue_private.dept_core(x.d), ''),
         nullif(kcue_private.clean_text(x.tr), '')
  from (
    select (e ->> 'r')::integer as r,
           nullif(kcue_private.cell(e -> 'c', i_year), '')  as yr,
           nullif(kcue_private.cell(e -> 'c', i_univ), '')  as u,
           nullif(kcue_private.cell(e -> 'c', i_reg), '')   as reg,
           nullif(kcue_private.cell(e -> 'c', i_track), '') as tr,
           nullif(kcue_private.cell(e -> 'c', i_sel), '')   as sel,
           nullif(kcue_private.cell(e -> 'c', i_grp), '')   as grp,
           nullif(kcue_private.cell(e -> 'c', i_field), '') as fld,
           nullif(kcue_private.cell(e -> 'c', i_dept), '')  as d,
           nullif(kcue_private.cell(e -> 'c', i_qt), '')    as qt,
           kcue_private.cell(e -> 'c', i_q)                 as q,
           kcue_private.cell(e -> 'c', i_app)               as ap,
           nullif(kcue_private.cell(e -> 'c', i_rt), '')    as rt,
           kcue_private.cell(e -> 'c', i_r)                 as rn,
           nullif(kcue_private.cell(e -> 'c', i_dg), '')    as dg
    from jsonb_array_elements(p_rows) e
  ) x
  on conflict (batch_id, row_no) do update set
    year_text = excluded.year_text, univ = excluded.univ, region = excluded.region, track = excluded.track,
    sel_type = excluded.sel_type, group_name = excluded.group_name, field = excluded.field, dept = excluded.dept,
    quota_text = excluded.quota_text, quota = excluded.quota, applicants = excluded.applicants,
    rate_text = excluded.rate_text, rate = excluded.rate, dept_group = excluded.dept_group,
    nk = excluded.nk, ub = excluded.ub, dc = excluded.dc, tk = excluded.tk;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.kcue_comp_commit(p_token text, p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_year integer; v_status text; v_expected integer; v_received integer; v_deleted integer;
begin
  perform kcue_private.check_sync_token(p_token);

  select b.year into v_year from kcue_private.comp_batches b where b.id = p_batch_id;
  if v_year is null then
    raise exception 'batch not found';
  end if;
  perform pg_advisory_xact_lock(hashtext('kcue_comp:' || v_year::text));

  select b.status, b.expected_rows into v_status, v_expected
  from kcue_private.comp_batches b where b.id = p_batch_id for update;
  if v_status <> 'staging' then
    raise exception 'batch is not open';
  end if;

  select count(*) into v_received from kcue_private.comp_rows r where r.batch_id = p_batch_id;
  if v_received <> v_expected then
    raise exception 'row count mismatch: expected %, received %', v_expected, v_received;
  end if;

  update kcue_private.comp_batches set status = 'committed', committed_at = now() where id = p_batch_id;

  insert into kcue_private.comp_current (year, batch_id, committed_at)
  values (v_year, p_batch_id, now())
  on conflict (year) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 공개 참고 자료라 직전 배치는 남기지 않음 (용량 절약)
  delete from kcue_private.comp_batches b
  where b.year = v_year and b.id <> p_batch_id
    and (b.status <> 'staging' or b.created_at < now() - interval '1 hour');
  get diagnostics v_deleted = row_count;

  insert into kcue_private.audit_log (action, sheet_name, detail)
  values ('comp_commit', '경쟁률' || v_year::text,
          jsonb_build_object('batch', p_batch_id, 'rows', v_received, 'pruned_batches', v_deleted));

  return jsonb_build_object('year', v_year, 'rows', v_received);
end;
$$;

create or replace function public.kcue_comp_abort(p_token text, p_batch_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.check_sync_token(p_token);
  delete from kcue_private.comp_batches b where b.id = p_batch_id and b.status = 'staging';
end;
$$;

-- 경쟁률 자료가 바뀌면 통계 재계산
drop trigger if exists trg_kcue_stat_dirty_comp on kcue_private.comp_current;
create trigger trg_kcue_stat_dirty_comp
  after insert or update or delete on kcue_private.comp_current
  for each statement execute function kcue_private.mark_stat_dirty();

revoke execute on function kcue_private.to_num(text)                         from public, anon, authenticated;
revoke execute on function kcue_private.check_comp_source(text, integer)     from public, anon, authenticated;
revoke execute on function public.kcue_comp_begin(text, text, integer, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.kcue_comp_push(text, uuid, jsonb)          from public, anon, authenticated;
revoke execute on function public.kcue_comp_commit(text, uuid)               from public, anon, authenticated;
revoke execute on function public.kcue_comp_abort(text, uuid)                from public, anon, authenticated;
grant  execute on function public.kcue_comp_begin(text, text, integer, jsonb, integer) to anon;
grant  execute on function public.kcue_comp_push(text, uuid, jsonb)          to anon;
grant  execute on function public.kcue_comp_commit(text, uuid)               to anon;
grant  execute on function public.kcue_comp_abort(text, uuid)                to anon;

-- 모집단위 문자열에서 학과 후보 뽑기 (dept_core 값 배열)
--  '논술우수자_경영학부' → 경영, '학생부종합(학생부종합전형)-경영학과' → 경영,
--  '스마트IT융합공학과-유토피아정보기술' → 스마트it융합공학, 'DKU인재(서류형)_공공정책학과(야)' → 공공정책 …
--  의학과·치의학과·한의학과·수의학과 → 핵심어가 '의' 한 글자라 '의류'와도 비슷해짐 → '의예'(의예과)도 후보로 넣음
create or replace function kcue_private.dept_cands(p text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct kk) filter (where kk <> ''), '{}')
  from (
    select kcue_private.dept_core(x) as k
    from (select btrim(coalesce(p, '')) as v) s,
         unnest(array[
           s.v,
           regexp_replace(s.v, '^.*_', ''),
           regexp_replace(s.v, '^[^-]*-', ''),
           regexp_replace(s.v, '-.*$', ''),
           regexp_replace(s.v, '\([^)]*\)', '', 'g'),
           regexp_replace(regexp_replace(s.v, '^.*_', ''), '\([^)]*\)', '', 'g'),
           regexp_replace(regexp_replace(s.v, '^[^-]*-', ''), '\([^)]*\)', '', 'g'),
           regexp_replace(regexp_replace(s.v, '-.*$', ''), '\([^)]*\)', '', 'g')
         ]) x
    where btrim(x) <> ''
  ) t,
  unnest(array[t.k, case when t.k ~ '^(치|한|수)?의$' then t.k || '예' end]) kk;
$$;
revoke execute on function kcue_private.dept_cands(text) from public, anon, authenticated;

-- >>> comp_match (경쟁률 자동 매칭: '2027수시' CE:DR 열 대신)
-- ---------------------------------------------------------------------
-- '2027수시' 각 행을 경쟁률 자료(올해·작년·재작년)와 짝지어, 예전 CE:DR 열과 같은 이름의 칸으로 통계 행에 붙인다.
--  - 시트의 CE:DR 값은 쓰지 않는다 (통계 행에서 지움).
--  - 대학: 대학명(캠퍼스 포함)이 같거나, 대학 기본명 + 지역이 같은 경쟁률 행만 후보.
--  - 점수 = 학과 0.7 + 전형 0.3 (+ 모집인원이 같으면 0.05). 학과가 0.7 미만이면 짝짓지 않음.
--  - 자동 재계산 1회에 40초까지만 100행씩 계산하고, 남으면 다음 1분 주기에 이어서 함.
--  - 작년·재작년은 시트 값과 올해 짝지은 경쟁률 행 값 중 더 잘 맞는 쪽으로 찾는다.
--  - 결과는 행 내용별로 저장(comp_match_cache)해 두고, 경쟁률 자료가 바뀌면 지우고 다시 계산.
-- ---------------------------------------------------------------------
create index if not exists idx_kcue_comp_rows_ub on kcue_private.comp_rows (batch_id, ub);
create index if not exists idx_kcue_comp_rows_ubdc on kcue_private.comp_rows (batch_id, ub, dc);

create table if not exists kcue_private.comp_match_cache (
  mkey     text primary key,
  res      jsonb not null,
  built_at timestamptz not null default now()
);
alter table kcue_private.comp_match_cache enable row level security;
revoke all on kcue_private.comp_match_cache from public, anon, authenticated;

-- 매칭 열쇠: 학년도 + 행의 대학·지역·전형·학과·모집인원·평가단위명 (같은 내용이면 같은 결과)
create or replace function kcue_private.comp_match_key(p_year text, p_o jsonb)
returns text language sql immutable set search_path = '' as $$
  select md5(concat_ws('|', 'v2', p_year,
    coalesce(kcue_private.okey(p_o, '대학명'), ''), coalesce(kcue_private.okey(p_o, '지역'), ''),
    coalesce(kcue_private.okey(p_o, '전형명(대)'), ''), coalesce(kcue_private.okey(p_o, '세부유형'), ''),
    coalesce(kcue_private.okey(p_o, '모집단위'), ''), coalesce(kcue_private.okey(p_o, '모집인원'), ''),
    coalesce(kcue_private.okey(p_o, '평가단위명'), '')));
$$;

-- 전형 성격 (2단계 정의에 더함: '기균'(기회균형 줄임말, 서울대 '수시기균' ↔ 기회균형특별전형),
--  만학도·성인학습자·재직자 = '성인', 장애인·특수교육대상자 = '장애', 특성화고 = '특성화', 외국인·재외국민 = '외국'
--  (유원대 '학생부종합' 지원이 '만학도'·'장애인등대상자' 경쟁률에 붙지 않게))
create or replace function kcue_private.track_feats(p text)
returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when p ~ '(학종|종합|서류|잠재|인재|바람개비|활동|탐구)' then '종합' end,
    case when p ~ '(교과|학생부우수|추천|지역균형|지균)' then '교과' end,
    case when p ~ '논술' then '논술' end,
    case when p ~ '(실기|실적|예능|체육|특기)' then '실기' end,
    case when p ~ '면접' then '면접' end,
    case when p ~ '서류' then '서류' end,
    case when p ~ '농어촌' then '농어촌' end,
    case when p ~ '(기회균형|기균|고른기회|사회배려|기초생활|차상위|보훈|사배)' then '기회' end,
    case when p ~ '(지역균형|지균|학교장|고교추천|추천형)' then '지균' end,
    case when p ~ '(만학도|성인학습자|재직자)' then '성인' end,
    case when p ~ '(장애인|특수교육대상)' then '장애' end,
    case when p ~ '특성화고' then '특성화' end,
    case when p ~ '(외국인|재외국민)' then '외국' end
  ], null);
$$;
revoke execute on function kcue_private.track_feats(text) from public, anon, authenticated;

-- 전송 시트 평가단위명에서 학과 후보 뽑기 ('-', '_' 로 나눈 조각 중 학과로 보이는 것)
--  '학생부종합(네오르네상스전형)-생물학과-수시(서울)' → 생물, '실기우수자_음악학부(피아노전공)' → 음악학부피아노, 음악
--  전형·모집시기 말('학생부', '수시(서울)', 'F030', '[천안]학생부교과…')은 뺀다.
--  '의과대학 의학과' → 의, 의예 (dept_cands 와 같이 의예과도 후보)
create or replace function kcue_private.unit_cands(p text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct kk) filter (where kk <> ''), '{}')
  from (
    select kcue_private.dept_core(v) as k
    from (
      select btrim(x) as v from regexp_split_to_table(coalesce(p, ''), '[-_]') x
      union
      select btrim(regexp_replace(x, '(\([^)]*\)|\[[^]]*\])', '', 'g')) from regexp_split_to_table(coalesce(p, ''), '[-_]') x
      union
      -- 띄어쓰기로 이어진 것: '사회과학대학 정치외교학부' → 정치외교학부, '실기우수자 디자인학부 공예디자인' → 디자인학부
      select btrim(x) from regexp_split_to_table(regexp_replace(coalesce(p, ''), '\([^)]*\)', '', 'g'), '[-_[:space:]]+') x
    ) s
    where v <> ''
      and ((v ~ '(학과|학부|전공|과|계열)(\(|$)' and v !~ '교과(\(|$)')
           or v !~ '(전형|수시|정시|모집|일반|교과|종합|논술|실기|실적|농어촌|기회|고른|특별|인재|우수자|추천|서류|면접|계열|지역|학생|[0-9０-９])')
  ) t,
  unnest(array[t.k, case when t.k ~ '^(치|한|수)?의$' then t.k || '예' end]) kk;
$$;

-- 예전 CE:DR 열 이름인지
create or replace function kcue_private.is_cedr_key(p_key text)
returns boolean language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(p_key, ''), '\s+', '', 'g') ~ '^\[(20[0-9]{2}_매칭|3개년|매칭|대학구분)\]';
$$;

create or replace function kcue_private.strip_cedr(p_o jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(p_o) e
  where not kcue_private.is_cedr_key(e.key);
$$;

-- 두 학과 핵심어의 유사도. 한쪽이 다른 쪽에 들어 있으면 길이 비율로 낮춤
--  ('영화' ⊂ '영화영상' = 0.8, '문예창작' ⊂ 200자짜리 자유전공 묶음 ≈ 0.6 → 짝짓지 않음)
create or replace function kcue_private.cm_sim(a text, b text)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when coalesce(a, '') = '' or coalesce(b, '') = '' then 0
    when a = b then 1
    when position(a in b) > 0 or position(b in a) > 0
      then 0.6 + 0.4 * least(char_length(a), char_length(b))::numeric / greatest(char_length(a), char_length(b))
    else kcue_private.dice(a, b)
  end;
$$;

-- 학과 이름에서 덧붙인 설명 떼기: '간호학과▲[교직][인증…]' → 간호학과, '경영학부(경영학전공, 회계학전공)' → 경영학부
create or replace function kcue_private.dept_bare(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(kcue_private.dept_core(
           regexp_replace(coalesce(p, ''), '(\([^)]*\)|\[[^]]*\]|【[^】]*】|<[^>]*>|[▲△■□◆◇●○※*★☆])', '', 'g')), '');
$$;

-- 학과 점수
--  지원 학과 전체 = 경쟁률 학과 전체 → 1
--  학과 후보 하나와 그대로 같음 → 0.96
--  한쪽이라도 괄호·설명을 떼고 같음 → 0.95 (자유전공(인문)/(자연)처럼 전체가 같은 쪽을 우선)
--  그 밖에는 가장 비슷한 값 (최대 0.9 남짓)
drop function if exists kcue_private.cm_dept_score(text[], text);
create or replace function kcue_private.cm_dept_score(p_whole text, p_q text[], p_dc text, p_dc_bare text)
returns numeric language sql immutable set search_path = '' as $$
  select case when p_dc is null then 0
              when p_whole is not null and p_dc = p_whole then 1
              -- 후보와 그대로 같음 → 0.96: 괄호를 떼고 같은 것(0.95)보다 우선
              --  (지원 '연기과(남)' → 경쟁률 '연기과(남)'이 '연기과(여)'(괄호 떼면 연기)보다 앞섬)
              when p_dc = any (coalesce(p_q, '{}')) then 0.96
              when p_dc_bare is not null and (p_dc_bare = p_whole or p_dc_bare = any (coalesce(p_q, '{}'))) then 0.95
              -- 괄호를 떼어 만든 넓은 이름('실용음악학부(파퓰러뮤직프로덕션)' → 실용음악)은 조금 낮게 쳐서
              -- 짧은 형제 학과(실용음악학부-보컬)보다 원래 이름과 비슷한 학과(실용음악학부-뮤직프로덕션)를 고르게 함
              else least(0.94, coalesce((
                select max(kcue_private.cm_sim(q, p_dc)
                           * case when p_whole is not null and q <> p_whole and position(q in p_whole) > 0 then 0.95 else 1 end)
                from unnest(p_q) q), 0)) end;
$$;

-- 전형 점수: 전형명 글자 유사도 0.7 + 전형 성격(교과/종합/논술/실기…) 일치 0.3
create or replace function kcue_private.cm_track_score(p_t1 text, p_t2 text, p_tk text, p_track text)
returns numeric language sql immutable set search_path = '' as $$
  select 0.7 * greatest(kcue_private.dice(kcue_private.clean_text(p_t2), coalesce(p_tk, '')),
                        kcue_private.dice(kcue_private.clean_text(p_t1), coalesce(p_tk, '')))
       + 0.3 * greatest(kcue_private.track_sim(coalesce(p_t2, ''), coalesce(p_track, '')),
                        kcue_private.track_sim(coalesce(p_t1, ''), coalesce(p_track, '')));
$$;

-- 전형 성격이 분명히 다른지 (양쪽 모두 교과/종합/논술/실기… 성격이 보이는데 겹치는 것이 하나도 없음)
--  예: 지원 '실기(일반 실기)' ↔ 경쟁률 '학생부 교과 + 면접 만학도' → 다름 → 짝짓지 않음
create or replace function kcue_private.cm_track_clash(p_t1 text, p_t2 text, p_track text)
returns boolean language sql immutable set search_path = '' as $$
  with a as (
    select case when cardinality(kcue_private.track_feats(coalesce(p_t2, ''))) > 0
                then kcue_private.track_feats(coalesce(p_t2, ''))
                else kcue_private.track_feats(coalesce(p_t1, '')) end as fa,
           kcue_private.track_feats(coalesce(p_track, '')) as fb
  )
  select cardinality(a.fa) > 0 and cardinality(a.fb) > 0 and not (a.fa && a.fb) from a;
$$;

-- 빠른 계산용: 2글자 조각을 미리 뽑아 두고 dice / track_sim 과 같은 값을 계산
create or replace function kcue_private.bigrams(p text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct substr(p, i, 2)), '{}')
  from generate_series(1, greatest(char_length(coalesce(p, '')) - 1, 0)) i;
$$;

create or replace function kcue_private.dice_pre(a text, b text, ga text[], gb text[])
returns numeric language sql immutable set search_path = '' as $$
  select case
    when coalesce(a, '') = '' or coalesce(b, '') = '' then 0
    when a = b then 1
    when position(a in b) > 0 or position(b in a) > 0 then 0.9
    else coalesce(2.0 * (select count(*) from unnest(ga) g where g = any (gb))
                  / nullif(cardinality(ga) + cardinality(gb), 0), 0)
  end;
$$;

-- track_sim 과 같음 (fa/fb = track_feats, ca/cb = clean_text, ga/gb = bigrams(ca/cb))
create or replace function kcue_private.track_sim_pre(fa text[], fb text[], ca text, cb text, ga text[], gb text[])
returns numeric language sql immutable set search_path = '' as $$
  select case
    when cardinality(fa) = 0 or cardinality(fb) = 0 then kcue_private.dice_pre(ca, cb, ga, gb)
    else (select greatest(0, (x.c - 0.5 * ((cardinality(fa) - x.c) + (cardinality(fb) - x.c)))
                             / greatest(cardinality(fa), cardinality(fb)))
            from (select count(*)::integer as c from unnest(fa) f where f = any (fb)) x)
  end;
$$;

-- 올해 행 중 아직 매칭 결과가 없는 것을 최대 p_limit 개만 계산해 저장. 저장한 건수를 돌려줌.
--  (자동 재계산은 한 번에 2분을 넘기면 취소되므로 조금씩 나눠 계산)
drop function if exists kcue_private.comp_match_fill(text);
create or replace function kcue_private.comp_match_fill_chunk(p_year text, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch uuid;
  y0 integer;
  y integer;
  v_n integer;
begin
  if p_year !~ '^[0-9]{4}$' then return 0; end if;
  y0 := p_year::integer;
  select sc.batch_id into v_batch from kcue_private.sheet_current sc where sc.sheet_name = p_year || '수시';
  if v_batch is null then return 0; end if;
  if not exists (select 1 from kcue_private.comp_current where year = y0) then return 0; end if;

  -- 전송 기록에만 있는 지원(build_stat_rows 가 채움). 따로 부를 때는 빈 표.
  create temp table if not exists kcue_cm_extra (app_key text, mkey text, o jsonb) on commit drop;

  drop table if exists pg_temp.kcue_cm_src;
  -- 한 번에 몇 개 대학씩 계산되도록 대학 순서로 고름
  create temp table kcue_cm_src on commit drop as
  select * from (
  select distinct on (x.mkey) x.*
  from (
    select kcue_private.comp_match_key(p_year, r.o) as mkey,
           kcue_private.okey(r.o, '대학명') as univ,
           nullif(kcue_private.clean_text(kcue_private.okey(r.o, '대학명')), '') as nk,
           nullif(kcue_private.univ_base(kcue_private.okey(r.o, '대학명')), '') as ub,
           kcue_private.okey(r.o, '지역') as region,
           nullif(btrim(substring(kcue_private.okey(r.o, '대학명') from '\(([^)]*)\)')), '') as campus,
           kcue_private.okey(r.o, '학교유형') as school_type,
           kcue_private.okey(r.o, '전형명(대)') as t1,
           kcue_private.okey(r.o, '세부유형') as t2,
           kcue_private.okey(r.o, '모집단위') as dept,
           kcue_private.dept_cands(kcue_private.okey(r.o, '모집단위'))
             || kcue_private.unit_cands(kcue_private.okey(r.o, '평가단위명')) as dq,
           nullif(kcue_private.dept_core(kcue_private.okey(r.o, '모집단위')), '') as dw,
           kcue_private.to_num(kcue_private.okey(r.o, '모집인원')) as quota,
           null::text as p_dc, null::text as p_tk, null::text as p_dept_clean, null::text as gk
    from (
      select r0.o from kcue_private.sync_rows r0 where r0.batch_id = v_batch and r0.o is not null
      union all
      select e.o from pg_temp.kcue_cm_extra e where e.o is not null
    ) r
    where kcue_private.okey(r.o, '대학명') is not null
  ) x
  where not exists (select 1 from kcue_private.comp_match_cache c where c.mkey = x.mkey)
  order by x.mkey
  ) z
  order by z.ub nulls last, z.mkey
  limit greatest(coalesce(p_limit, 100), 1);

  select count(*) into v_n from pg_temp.kcue_cm_src;
  if v_n = 0 then return 0; end if;

  drop table if exists pg_temp.kcue_cm_pick;
  create temp table kcue_cm_pick (
    mkey text, yr integer, ds numeric, ts numeric, exact_dept boolean,
    track text, dept text, quota_text text, quota numeric, applicants numeric,
    rate_text text, rate numeric, sel_type text, group_name text, dept_group text, dc text, tk text
  ) on commit drop;

  for y in reverse y0 .. y0 - 2 loop
    -- 학과 점수는 (같은 대학 안의) 서로 다른 학과 쌍마다 한 번만 계산
    update pg_temp.kcue_cm_src
       set gk = md5(concat_ws('|', ub, nk, region, dw, array_to_string(dq, ','), p_dc));
    analyze pg_temp.kcue_cm_src;
    drop table if exists pg_temp.kcue_cm_ds;
    create temp table kcue_cm_ds on commit drop as
    select q.gk, c.dc,
           max(greatest(kcue_private.cm_dept_score(q.dw, q.dq, c.dc, c.dcb),
                        case when q.p_dc is null then 0
                             when q.p_dc = c.dc then 1
                             else least(0.94, kcue_private.cm_sim(q.p_dc, c.dc)) end)) as ds
    from (select distinct gk, ub, nk, region, dw, dq, p_dc from pg_temp.kcue_cm_src where ub is not null) q
    join (select distinct cr.ub, cr.nk, cr.region, cr.dc, kcue_private.dept_bare(cr.dept) as dcb
            from kcue_private.comp_current cc
            join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
           where cc.year = y and cr.dc is not null
             and cr.ub in (select s2.ub from pg_temp.kcue_cm_src s2 where s2.ub is not null)) c
      on c.ub = q.ub and (c.nk = q.nk or c.region = q.region)
    group by q.gk, c.dc;
    delete from pg_temp.kcue_cm_ds where ds < 0.7;
    create index on pg_temp.kcue_cm_ds (gk, dc);
    analyze pg_temp.kcue_cm_ds;   -- 임시 표는 통계가 없어 조인 순서를 잘못 고르므로

    -- 학과가 비슷한 후보만 모음: (지원 행, 경쟁률 학과) 쌍을 먼저 만들고, 그 대학·학과의 경쟁률 행만 읽음
    drop table if exists pg_temp.kcue_cm_sd;
    create temp table kcue_cm_sd on commit drop as
    select s.mkey, s.ub, s.nk, s.region, d.dc, d.ds
    from pg_temp.kcue_cm_src s
    join pg_temp.kcue_cm_ds d on d.gk = s.gk;
    analyze pg_temp.kcue_cm_sd;

    drop table if exists pg_temp.kcue_cm_cand;
    create temp table kcue_cm_cand on commit drop as
    select s.mkey, s.dept, s.p_dept_clean, s.quota as s_quota, s.campus,
           md5(concat_ws('|', s.t1, s.t2, s.p_tk)) as tq, s.t1, s.t2, s.p_tk,
           d.ds, cr.row_no, cr.track, cr.dept as c_dept, cr.quota_text, cr.quota, cr.applicants,
           cr.rate_text, cr.rate, cr.sel_type, cr.group_name, cr.dept_group, cr.dc, cr.tk
    from pg_temp.kcue_cm_sd d
    join pg_temp.kcue_cm_src s on s.mkey = d.mkey
    join kcue_private.comp_current cc on cc.year = y
    join kcue_private.comp_rows cr
      on cr.batch_id = cc.batch_id and cr.ub = d.ub and cr.dc = d.dc
     and (cr.nk = d.nk or cr.region = d.region);

    -- 전형 점수·전형 성격 충돌은 (지원 전형, 경쟁률 전형) 쌍마다 한 번만 계산
    --  (cm_track_score / cm_track_clash 와 같은 값. 전형 성격·2글자 조각은 전형마다 한 번만 뽑음)
    drop table if exists pg_temp.kcue_cm_ts;
    create temp table kcue_cm_ts on commit drop as
    with q as (
      select z.tq, z.p_tk, z.c1, z.c2, z.f1, z.f2,
             kcue_private.bigrams(z.c1) as g1, kcue_private.bigrams(z.c2) as g2, kcue_private.bigrams(z.p_tk) as gp
      from (select d.tq, d.p_tk,
                   kcue_private.clean_text(d.t1) as c1, kcue_private.clean_text(d.t2) as c2,
                   kcue_private.track_feats(coalesce(d.t1, '')) as f1, kcue_private.track_feats(coalesce(d.t2, '')) as f2
              from (select distinct tq, t1, t2, p_tk from pg_temp.kcue_cm_cand) d) z
    ), k as (
      select d.track, coalesce(d.tk, '') as ck,
             kcue_private.track_feats(coalesce(d.track, '')) as ft, kcue_private.bigrams(coalesce(d.tk, '')) as gt
      from (select distinct track, tk from pg_temp.kcue_cm_cand) d
    )
    select q.tq, k.track,
           greatest(0.7 * greatest(kcue_private.dice_pre(q.c2, k.ck, q.g2, k.gt),
                                   kcue_private.dice_pre(q.c1, k.ck, q.g1, k.gt))
                  + 0.3 * greatest(kcue_private.track_sim_pre(q.f2, k.ft, q.c2, k.ck, q.g2, k.gt),
                                   kcue_private.track_sim_pre(q.f1, k.ft, q.c1, k.ck, q.g1, k.gt)),
                    case when q.p_tk is null then 0 else kcue_private.dice_pre(q.p_tk, k.ck, q.gp, k.gt) end) as ts,
           (cardinality(case when cardinality(q.f2) > 0 then q.f2 else q.f1 end) > 0
            and cardinality(k.ft) > 0
            and not ((case when cardinality(q.f2) > 0 then q.f2 else q.f1 end) && k.ft)) as clash
    from (select distinct tq, track from pg_temp.kcue_cm_cand) pr
    join q on q.tq = pr.tq
    join k on k.track is not distinct from pr.track;
    create index on pg_temp.kcue_cm_ts (tq, track);

    insert into pg_temp.kcue_cm_pick
    select distinct on (c.mkey)
           c.mkey, y, c.ds, t.ts,
           (kcue_private.clean_text(c.c_dept) = kcue_private.clean_text(c.dept)
            or kcue_private.clean_text(c.c_dept) = c.p_dept_clean),
           c.track, c.c_dept, c.quota_text, c.quota, c.applicants, c.rate_text, c.rate,
           c.sel_type, c.group_name, c.dept_group, c.dc, c.tk
    from pg_temp.kcue_cm_cand c
    join pg_temp.kcue_cm_ts t on t.tq = c.tq and t.track is not distinct from c.track
    -- 학과가 같으면(0.95 이상) 전형명이 달라 보여도 짝지음('교과100％면접없음' 같은 표기), 아니면 전형도 어느 정도 맞아야 함.
    -- 단, 전형 성격(교과/종합/논술/실기…)이 분명히 다르면 짝짓지 않음.
    where (c.ds >= 0.95 or t.ts >= 0.3)
      and not t.clash
    order by c.mkey,
             0.7 * c.ds + 0.3 * t.ts
               + case when c.s_quota is not null and c.quota = c.s_quota then 0.05 else 0 end
               -- '을지대학교(성남)' 지원이면 '간호학과(성남)'을 '간호학과(의정부)'보다 우선
               + case when c.campus is not null and position(c.campus in coalesce(c.c_dept, '')) > 0 then 0.03 else 0 end desc,
             c.row_no;

    if y = y0 then
      -- 올해 짝지은 경쟁률 행의 학과·전형으로 작년·재작년도 찾아봄
      update pg_temp.kcue_cm_src s
         set p_dc = p.dc, p_tk = p.tk, p_dept_clean = kcue_private.clean_text(p.dept)
        from pg_temp.kcue_cm_pick p
       where p.mkey = s.mkey and p.yr = y0;
    end if;
  end loop;

  insert into kcue_private.comp_match_cache (mkey, res, built_at)
  select s.mkey,
         jsonb_strip_nulls(
           jsonb_build_object(
             '[대학구분]', case when s.school_type like '%전문%' then '전문대학' else '4년제대학' end,
             '[매칭]상태', case when p0.mkey is null then '미매칭'
                                when p0.ds >= 0.95 and p0.ts >= 0.85 then '완전일치'
                                else '유사일치' end)
           || case when p0.mkey is null then '{}'::jsonb else jsonb_build_object(
                '[' || y0 || '_매칭]전형명',            p0.track,
                '[' || y0 || '_매칭]모집단위',          p0.dept,
                '[' || y0 || '_매칭]모집인원(표시용)',  p0.quota_text,
                '[' || y0 || '_매칭]모집인원(합산용)',  p0.quota,
                '[' || y0 || '_매칭]지원인원',          p0.applicants,
                '[' || y0 || '_매칭]경쟁률(표시용)',    p0.rate_text,
                '[' || y0 || '_매칭]경쟁률(수치)',      p0.rate,
                '[' || y0 || '_매칭]선발유형',          p0.sel_type,
                '[' || y0 || '_매칭]통합그룹명',        p0.group_name,
                '[' || y0 || '_매칭]통합모집학과군',    p0.dept_group) end
           || jsonb_build_object(
                '[' || (y0 - 1) || '_매칭]유사매칭유형',
                case when p1.mkey is null then '신설/전년도미선발'
                     when p1.exact_dept and p1.ts >= 0.85 then '완전일치'
                     when p1.ds >= 0.95 then '단순명칭변경(학부/학과)'
                     else '유사학과(유사도 ' || round(p1.ds * 100) || '%)' end,
                '[' || (y0 - 2) || '_매칭]유사매칭유형',
                case when p2.mkey is null then '신설/전년도미선발'
                     when p2.exact_dept and p2.ts >= 0.85 then '완전일치'
                     when p2.ds >= 0.95 then '단순명칭변경(학부/학과)'
                     else '유사학과(유사도 ' || round(p2.ds * 100) || '%)' end)
           || case when p1.mkey is null then '{}'::jsonb else jsonb_build_object(
                '[' || (y0 - 1) || '_매칭]전형명',       p1.track,
                '[' || (y0 - 1) || '_매칭]모집단위',     p1.dept,
                '[' || (y0 - 1) || '_매칭]모집인원',     coalesce(p1.quota_text, p1.quota::text),
                '[' || (y0 - 1) || '_매칭]지원인원',     p1.applicants,
                '[' || (y0 - 1) || '_매칭]경쟁률',       p1.rate_text,
                '[' || (y0 - 1) || '_매칭]경쟁률(수치)', p1.rate) end
           || case when p2.mkey is null then '{}'::jsonb else jsonb_build_object(
                '[' || (y0 - 2) || '_매칭]전형명',       p2.track,
                '[' || (y0 - 2) || '_매칭]모집단위',     p2.dept,
                '[' || (y0 - 2) || '_매칭]모집인원',     coalesce(p2.quota_text, p2.quota::text),
                '[' || (y0 - 2) || '_매칭]지원인원',     p2.applicants,
                '[' || (y0 - 2) || '_매칭]경쟁률',       p2.rate_text,
                '[' || (y0 - 2) || '_매칭]경쟁률(수치)', p2.rate) end
           || case when p0.rate is not null and p1.rate is not null then jsonb_build_object(
                '[3개년]경쟁률추이', case when p0.rate > p1.rate then '상승' when p0.rate < p1.rate then '하락' else '유지' end,
                '[3개년]최근1개년_증감(' || right((y0 - 1)::text, 2) || '->' || right(y0::text, 2) || ')',
                  case when p0.rate >= p1.rate then '+' else '' end || to_char(p0.rate - p1.rate, 'FM999990.00'))
              else '{}'::jsonb end
         ),
         now()
  from pg_temp.kcue_cm_src s
  left join pg_temp.kcue_cm_pick p0 on p0.mkey = s.mkey and p0.yr = y0
  left join pg_temp.kcue_cm_pick p1 on p1.mkey = s.mkey and p1.yr = y0 - 1
  left join pg_temp.kcue_cm_pick p2 on p2.mkey = s.mkey and p2.yr = y0 - 2
  on conflict (mkey) do update set res = excluded.res, built_at = excluded.built_at;

  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- 정해진 시간 안에서 100개씩 반복. 모두 끝났으면 true, 남았으면 false (다음 자동 재계산 때 이어서)
create or replace function kcue_private.comp_match_fill(p_year text, p_budget interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  t0 timestamptz := clock_timestamp();
  c_chunk constant integer := 100;
  v_n integer;
begin
  loop
    v_n := kcue_private.comp_match_fill_chunk(p_year, c_chunk);
    if v_n < c_chunk then
      return true;
    end if;
    if clock_timestamp() - t0 > p_budget then
      return false;
    end if;
  end loop;
end;
$$;

-- 경쟁률 자료가 바뀌면 매칭 결과를 지움 (다음 통계 재계산 때 다시 계산)
create or replace function kcue_private.clear_comp_match()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from kcue_private.comp_match_cache;
  return null;
end;
$$;
drop trigger if exists trg_kcue_comp_match_clear on kcue_private.comp_current;
create trigger trg_kcue_comp_match_clear
  after insert or update or delete on kcue_private.comp_current
  for each statement execute function kcue_private.clear_comp_match();

-- 매칭 방식이 바뀌었을 수 있으니 이 파일을 실행할 때마다 다시 계산
delete from kcue_private.comp_match_cache;

revoke execute on function kcue_private.comp_match_key(text, jsonb)                 from public, anon, authenticated;
revoke execute on function kcue_private.unit_cands(text)                            from public, anon, authenticated;
revoke execute on function kcue_private.is_cedr_key(text)                           from public, anon, authenticated;
revoke execute on function kcue_private.strip_cedr(jsonb)                           from public, anon, authenticated;
revoke execute on function kcue_private.cm_sim(text, text)                          from public, anon, authenticated;
revoke execute on function kcue_private.dept_bare(text)                             from public, anon, authenticated;
revoke execute on function kcue_private.cm_dept_score(text, text[], text, text)     from public, anon, authenticated;
revoke execute on function kcue_private.cm_track_score(text, text, text, text)      from public, anon, authenticated;
revoke execute on function kcue_private.cm_track_clash(text, text, text)            from public, anon, authenticated;
revoke execute on function kcue_private.bigrams(text)                               from public, anon, authenticated;
revoke execute on function kcue_private.dice_pre(text, text, text[], text[])        from public, anon, authenticated;
revoke execute on function kcue_private.track_sim_pre(text[], text[], text, text, text[], text[]) from public, anon, authenticated;
revoke execute on function kcue_private.comp_match_fill_chunk(text, integer)        from public, anon, authenticated;
revoke execute on function kcue_private.comp_match_fill(text, interval)             from public, anon, authenticated;
revoke execute on function kcue_private.clear_comp_match()                          from public, anon, authenticated;
-- <<< comp_match

-- 한 학년도 통계 행 만들기 (phase3 와 같고, 전송 기록 행에 지역·전형유형 보충만 추가)
create or replace function kcue_private.build_stat_rows(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apps_year text;
  v_batch     uuid;
  v_rows      jsonb;
  v_extra     jsonb;
  v_reg_exact jsonb;
  v_reg_base  jsonb;
  v_reg_seed  jsonb;
  v_reg_name  jsonb;
  v_reg_dtrk  jsonb;
  v_reg_dept  jsonb;
  v_reg_college jsonb;
  v_reg_dept_cy jsonb;
  v_reg_manual  jsonb;
  v_type_map  jsonb;
  v_type_kw   jsonb;
begin
  select value into v_apps_year from kcue_private.settings where key = 'apps:year';

  select sc.batch_id into v_batch
  from kcue_private.sheet_current sc
  where sc.sheet_name = p_year || '수시';

  if v_batch is null then
    return '[]'::jsonb;
  end if;

  if p_year is distinct from v_apps_year then
    -- 지난 학년도: 시트 그대로
    select coalesce(jsonb_agg(r.o || kcue_private.sheet_entered(r.o)
                              || jsonb_build_object('_student_type', '재학생', '_origin', 'susi') order by r.row_no), '[]'::jsonb)
      into v_rows
    from kcue_private.sync_rows r
    where r.batch_id = v_batch and r.o is not null;
    return v_rows;
  end if;

  -- 올해: '2027수시' 행 + 경쟁률 자동 매칭(시트 CE:DR 대신) + 합불 유효값
  --  (전송 기록에만 있는 지원도 매칭하려고, 그 행을 먼저 만든 뒤 아래 끝부분에서 매칭·붙이기)

  -- 보충용 지도: 모든 학년도 수시·정시 시트 + 대입 경쟁률 자료(2025~2027)
  --  nk = 대학명 그대로(정리), ub = 대학 기본명, dc = 모집단위 핵심어, k1/k2 = 전형명(대)/세부유형
  create temp table if not exists pg_temp.kcue_region_src2 (
    nk text, ub text, dc text, k1 text, k2 text, reg text, typ text, cy boolean) on commit drop;
  truncate pg_temp.kcue_region_src2;

  insert into pg_temp.kcue_region_src2
  select nullif(kcue_private.clean_text(x.u), ''), nullif(kcue_private.univ_base(x.u), ''),
         nullif(kcue_private.dept_core(x.d), ''),
         nullif(kcue_private.clean_text(x.t1), ''), nullif(kcue_private.clean_text(x.t2), ''),
         x.reg, x.typ, false
  from (
    select kcue_private.okey(r.o, '대학명') u,
           kcue_private.okey(r.o, '지역') reg,
           kcue_private.okey(r.o, '전형유형') typ,
           kcue_private.okey(r.o, '전형명(대)') t1,
           kcue_private.okey(r.o, '세부유형') t2,
           coalesce(kcue_private.okey(r.o, '모집단위'), kcue_private.okey(r.o, '학과')) d
    from kcue_private.sheet_current sc
    join kcue_private.sync_rows r on r.batch_id = sc.batch_id
    where sc.sheet_name ~ '^[0-9]{4}(수시|정시)$'
      and r.o is not null
  ) x
  where x.u is not null;

  -- 경쟁률 자료: 학과명 그대로 + 괄호 부분을 뗀 학과명('유토피아 정보기술 (주)' → 유토피아정보기술)
  --  cy = 이 학년도 자료 (같은 이름 학과가 해마다 캠퍼스를 옮기는 경우 올해 자료를 먼저 봄)
  insert into pg_temp.kcue_region_src2
  select distinct z.nk, z.ub, z.dc, z.tk, null::text, z.region, null::text, z.cy
  from (
    select cr.nk, cr.ub, cr.dc, cr.tk, cr.region, (cc.year::text = p_year) as cy
    from kcue_private.comp_current cc
    join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
    where cr.ub is not null and cr.region is not null
    union all
    select cr.nk, cr.ub,
           nullif(kcue_private.dept_core(regexp_replace(cr.dept, '\([^)]*\)', '', 'g')), ''),
           cr.tk, cr.region, (cc.year::text = p_year)
    from kcue_private.comp_current cc
    join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
    where cr.ub is not null and cr.region is not null and cr.dept like '%(%'
  ) z;

  -- 1) 대학명(캠퍼스 포함) 그대로, 지역이 하나로만 나오는 경우
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_exact
  from (
    select nk k, min(reg) reg
    from pg_temp.kcue_region_src2
    where nk is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2) 대학 기본명, 지역이 하나로만 나오는 경우
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_base
  from (
    select ub k, min(reg) reg
    from pg_temp.kcue_region_src2
    where ub is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2-1) 같은 대학 + 같은 학과(모집단위) + 같은 전형 (다른 학생·지난 학년도·경쟁률 자료), 지역이 하나일 때
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dtrk
  from (
    select k, min(reg) reg
    from (
      select ub || '|' || dc || '|' || k1 k, reg
        from pg_temp.kcue_region_src2 where ub is not null and dc is not null and k1 is not null and reg is not null
      union all
      select ub || '|' || dc || '|' || k2 k, reg
        from pg_temp.kcue_region_src2 where ub is not null and dc is not null and k2 is not null and reg is not null
    ) x
    group by k
    having count(distinct reg) = 1
  ) t;

  -- 2-2) 같은 대학 + 같은 학과(모집단위), 지역이 하나일 때
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dept
  from (
    select ub || '|' || dc k, min(reg) reg
    from pg_temp.kcue_region_src2
    where ub is not null and dc is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 2-3) 같은 대학 + 같은 학과, 올해 경쟁률 자료만 (지역이 하나일 때)
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_dept_cy
  from (
    select ub || '|' || dc k, min(reg) reg
    from pg_temp.kcue_region_src2
    where cy and ub is not null and dc is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t;

  -- 사용자가 직접 정한 대학+학과 지역
  select coalesce(jsonb_object_agg(ub || '|' || dc, region), '{}'::jsonb) into v_reg_manual
  from kcue_private.univ_dept_region_manual;

  -- 1-2) 전문대학 목록 (이름이 정확히 같을 때만)
  select coalesce(jsonb_object_agg(name_key, region), '{}'::jsonb) into v_reg_college
  from kcue_private.college_list;

  -- 3) 기본표
  select coalesce(jsonb_object_agg(base, region), '{}'::jsonb) into v_reg_seed
  from kcue_private.univ_region_seed;

  -- 3-0) 전송 시트 대학명 그대로 표 (기본명 추정보다 우선)
  select coalesce(jsonb_object_agg(name_key, region), '{}'::jsonb) into v_reg_name
  from kcue_private.univ_region_exact;

  -- 전형유형: 같은 대학 기본명 + 같은 전형명(대 또는 세부유형)
  select coalesce(jsonb_object_agg(k, typ), '{}'::jsonb) into v_type_map
  from (
    select k, mode() within group (order by typ) typ
    from (
      select ub || '|' || k1 k, typ
        from pg_temp.kcue_region_src2 where ub is not null and k1 is not null and typ is not null
      union all
      select ub || '|' || k2 k, typ
        from pg_temp.kcue_region_src2 where ub is not null and k2 is not null and typ is not null
    ) x
    group by k
  ) t;

  -- 전형명 속 단어 → 시트에서 가장 많이 쓰인 전형유형 값
  select coalesce(jsonb_object_agg(kw, typ), '{}'::jsonb) into v_type_kw
  from (
    select distinct on (k.kw) k.kw, t.typ
    from (values ('교과'), ('종합'), ('논술'), ('실기')) k(kw)
    join (select typ, count(*) c from pg_temp.kcue_region_src2 where typ is not null group by typ) t
      on t.typ like '%' || k.kw || '%'
    order by k.kw, t.c desc
  ) t;

  -- '2027수시'에 없는 지원 (전송 기록만 있는 4년제, 전문대, 졸업생)
  select coalesce(jsonb_agg(
           jsonb_build_object(
             '학년',       '3',
             '반',         case when a.student_type = '졸업생'
                                then coalesce(a.grad_year::text, '') || '졸업'
                                else coalesce(a.class_no::text, '') end,
             '번호',       coalesce(a.student_no::text, ''),
             '이름',       a.name,
             '학교유형',   case when a.is_college then '전문대' else '일반대' end,
             '대학명',     a.univ_name,
             '지역',       coalesce(same_st.reg,
                                    -- 직접 지정 (학과 후보 중 하나라도 지정돼 있으면 사용)
                                    (select min(v_reg_manual ->> (kcue_private.univ_base(a.univ_name) || '|' || dm.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dm(k)
                                      where v_reg_manual ? (kcue_private.univ_base(a.univ_name) || '|' || dm.k)),
                                    v_reg_exact ->> kcue_private.clean_text(a.univ_name),
                                    -- '한양대학교ERICA캠퍼스' ↔ 경쟁률 자료 '한양대학교(ERICA)'
                                    v_reg_exact ->> regexp_replace(kcue_private.clean_text(a.univ_name), '캠퍼스$', ''),
                                    v_reg_college ->> kcue_private.college_key(a.univ_name),
                                    case when coalesce(a.label_dept, '') <> '' and coalesce(a.label_track, '') <> '' then
                                      v_reg_dtrk ->> (kcue_private.univ_base(a.univ_name) || '|' || kcue_private.dept_core(a.label_dept)
                                                      || '|' || kcue_private.clean_text(a.label_track)) end,
                                    -- 모집단위가 '논술우수자_경영학부', '학생부종합(…)-관광컨벤션학과' 처럼 전형명이 붙어 있어도
                                    -- 학과 부분만 떼어 맞춤. 맞은 후보들의 지역이 하나일 때만 사용. 올해 경쟁률 자료 먼저.
                                    (select min(v_reg_dept_cy ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dc(k)
                                      where v_reg_dept_cy ? (kcue_private.univ_base(a.univ_name) || '|' || dc.k)
                                     having count(distinct v_reg_dept_cy ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k)) = 1),
                                    (select min(v_reg_dept ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k))
                                       from unnest(kcue_private.dept_cands(a.label_dept) || kcue_private.dept_cands(a.eval_unit)) dc(k)
                                      where v_reg_dept ? (kcue_private.univ_base(a.univ_name) || '|' || dc.k)
                                     having count(distinct v_reg_dept ->> (kcue_private.univ_base(a.univ_name) || '|' || dc.k)) = 1),
                                    v_reg_name  ->> kcue_private.clean_text(a.univ_name),
                                    v_reg_base  ->> kcue_private.univ_base(a.univ_name),
                                    v_reg_seed  ->> kcue_private.univ_base(a.univ_name),
                                    ''),
             '모집시기',   coalesce(nullif(a.period, ''), '수시'),
             '전형유형',   coalesce(v_type_map ->> (kcue_private.univ_base(a.univ_name) || '|' || kcue_private.clean_text(a.label_track)),
                                    case when a.label_track like '%교과%' then v_type_kw ->> '교과'
                                         when a.label_track like '%종합%' then v_type_kw ->> '종합'
                                         when a.label_track like '%논술%' then v_type_kw ->> '논술'
                                         when a.label_track ~ '(실기|실적)' then v_type_kw ->> '실기' end,
                                    ''),
             '전형명(대)', coalesce(a.label_track, ''),
             '세부유형',   coalesce(a.label_track, ''),
             '모집단위',   coalesce(a.label_dept, ''),
             '평가단위명', coalesce(a.eval_unit, '')
           )
           || kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key))
           || jsonb_build_object('_student_type', a.student_type, '_origin', 'transfer', '_app_key', a.app_key)
           order by a.student_type desc, a.grad_year, a.class_no, a.student_no, a.univ_name), '[]'::jsonb)
    into v_extra
  from kcue_private.applications a
  -- 0) 같은 학생이 '2027수시'에 적은 같은 대학 행 → 학과·전형이 가장 잘 맞는 행의 지역 (그 행들의 지역이 하나일 때만)
  left join lateral (
    select min(z.region) as reg
    from (
      select y.region, y.sc, max(y.sc) over () as best
      from (
        select s.region,
               case when coalesce(a.label_dept, '') <> ''
                     and kcue_private.dept_core(s.dept) = kcue_private.dept_core(a.label_dept) then 2 else 0 end
             + case when coalesce(a.label_track, '') <> ''
                     and kcue_private.clean_text(a.label_track) in (kcue_private.clean_text(s.track_big),
                                                                    kcue_private.clean_text(s.track_detail)) then 1 else 0 end as sc
        from kcue_private.applications s
        where a.student_type = '재학생'
          and s.year = p_year
          and s.susi_sig is not null
          and s.student_type = '재학생'
          and s.student_code = a.student_code
          and s.name_hash = a.name_hash
          and s.univ_base = a.univ_base
          and nullif(btrim(s.region), '') is not null
      ) y
    ) z
    where z.sc = z.best
    having count(distinct z.region) = 1
  ) same_st on true
  where a.year = p_year
    and a.origin = 'transfer'
    and a.susi_sig is null;

  -- 전송 기록에만 있는 4년제 수시 지원도 경쟁률 매칭 대상에 넣음
  --  (경쟁률 자료에 전문대·정시는 없음. 평가단위명이 '수시모집'처럼 학과가 없으면 미매칭으로 남음)
  create temp table if not exists kcue_cm_extra (app_key text, mkey text, o jsonb) on commit drop;
  truncate pg_temp.kcue_cm_extra;
  insert into pg_temp.kcue_cm_extra (app_key, o)
  select e ->> '_app_key',
         jsonb_build_object(
           '대학명',     e ->> '대학명',
           '지역',       e ->> '지역',
           '학교유형',   e ->> '학교유형',
           '전형명(대)', e ->> '전형명(대)',
           '세부유형',   e ->> '평가단위명',
           '모집단위',   e ->> '모집단위',
           '평가단위명', e ->> '평가단위명')
  from jsonb_array_elements(v_extra) e
  where e ->> '학교유형' = '일반대'
    and e ->> '모집시기' = '수시'
    and coalesce(e ->> '대학명', '') <> ''
    and coalesce(e ->> '_app_key', '') <> '';
  update pg_temp.kcue_cm_extra set mkey = kcue_private.comp_match_key(p_year, o);

  --  매칭은 한 번에 40초까지만. 남은 행이 있으면 '다시 계산 필요'를 다시 켜서 다음 1분 주기에 이어감
  --  (그동안 아직 매칭 안 된 행은 경쟁률 칸만 비어 있음)
  if not kcue_private.comp_match_fill(p_year, interval '40 seconds') then
    insert into kcue_private.settings (key, value, updated_at)
    values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  end if;

  with s as materialized (
    select r.row_no, r.o, kcue_private.comp_match_key(p_year, r.o) as mkey
    from kcue_private.sync_rows r
    where r.batch_id = v_batch and r.o is not null
  )
  select coalesce(jsonb_agg(
           kcue_private.strip_cedr(r.o)
           || coalesce(cm.res, '{}'::jsonb)
           || case when a.app_key is null then kcue_private.sheet_entered(r.o)
                   else kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key)) end
           || jsonb_build_object('_student_type', '재학생', '_origin', 'susi', '_app_key', coalesce(a.app_key, ''))
           order by r.row_no), '[]'::jsonb)
    into v_rows
  from s r
  left join lateral (
    select ap.app_key
    from kcue_private.applications ap
    where ap.year = p_year and ap.susi_row = r.row_no and ap.susi_sig is not null
    order by case when ap.origin = 'transfer' then 0 else 1 end
    limit 1
  ) a on true
  left join kcue_private.comp_match_cache cm on cm.mkey = r.mkey;

  -- 전송 기록 행에 매칭 결과 붙이기 (같은 순서 유지)
  select coalesce(jsonb_agg(t.e || coalesce(cm.res, '{}'::jsonb) order by t.ord), '[]'::jsonb)
    into v_extra
  from jsonb_array_elements(v_extra) with ordinality t(e, ord)
  left join pg_temp.kcue_cm_extra x on x.app_key = t.e ->> '_app_key'
  left join kcue_private.comp_match_cache cm on cm.mkey = x.mkey;

  return v_rows || v_extra;
end;
$$;

revoke execute on function kcue_private.okey(jsonb, text)       from public, anon, authenticated;
revoke execute on function kcue_private.build_stat_rows(text)   from public, anon, authenticated;

commit;

-- 다시 계산 표시만 함. 실제 계산(경쟁률 매칭 포함)은 1분마다 도는 자동 재계산(kcue_stat_rebuild)이 한다.
-- (SQL Editor 에서 바로 계산하면 처음 매칭에 시간이 걸려 'upstream timeout' 이 날 수 있음)
insert into kcue_private.settings (key, value, updated_at)
values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

-- 확인용 (따로 실행, 1~2분 뒤): 자동 재계산 기록
-- select status, return_message, start_time, end_time - start_time as 걸린시간
-- from cron.job_run_details
-- where jobid = (select jobid from cron.job where jobname = 'kcue_stat_rebuild')
-- order by start_time desc limit 5;
--
-- 확인용 (따로 실행): 경쟁률 자동 매칭 결과
-- select res->>'[매칭]상태' as 상태, count(*) from kcue_private.comp_match_cache group by 1;
--
-- 확인용 (따로 실행): 경쟁률 자료 수록 현황 (Apps Script '⑤ 경쟁률 자료 동기화' 후)
-- select cc.year, count(*) as 행수, count(distinct cr.univ) as 대학수, cc.committed_at
-- from kcue_private.comp_current cc join kcue_private.comp_rows cr on cr.batch_id = cc.batch_id
-- group by cc.year, cc.committed_at order by cc.year desc;
--
-- 확인용 (따로 실행): 전송 기록 행의 지역 채움 현황
-- select x->>'_student_type' as 구분, x->>'학교유형' as 학교유형,
--        coalesce(nullif(x->>'지역', ''), '(모름)') as 지역, count(*)
-- from kcue_private.stat_cache c, jsonb_array_elements(c.rows) x
-- where c.year = '2027' and c.audience = 'staff' and x->>'_origin' = 'transfer'
-- group by 1, 2, 3 order by 1, 2, 4 desc;
--
-- 지역을 못 찾은 대학 목록 (기본표에 추가할 후보)
-- select x->>'대학명' as 대학명, count(*)
-- from kcue_private.stat_cache c, jsonb_array_elements(c.rows) x
-- where c.year = '2027' and c.audience = 'staff' and x->>'_origin' = 'transfer'
--   and coalesce(x->>'지역', '') = ''
-- group by 1 order by 2 desc;
