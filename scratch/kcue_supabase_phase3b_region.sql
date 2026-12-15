-- =====================================================================
-- KCUE 대입통계 Supabase · 3b단계: 전송 기록 행(졸업생·전문대 등)에 '지역'·'전형유형' 채우기
-- ---------------------------------------------------------------------
-- 전제   : phase3_stat 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
--
-- 문제   : '2027수시'에 없는 지원(전송 시트에서 만든 행)은 '지역'·'전형유형' 칸이 비어
--          수도권 지원 0%, 교과/종합 필터에서 빠지는 문제가 있었다.
-- 해결   : 1) 모든 학년도 수시·정시 시트에서 같은 대학명의 '지역'을 찾는다 (캠퍼스명까지 같은 이름 우선)
--          2) 없으면 대학 기본명으로 찾되, 시트에서 지역이 하나로만 나오는 대학만 사용
--          3) 그래도 없으면 아래 수도권 대학 기본표 사용 (캠퍼스가 여러 지역인 대학은 표에서 제외)
--          4) 끝내 모르면 빈칸 (수도권으로 세지 않음)
--          전형유형은 같은 대학·같은 전형명이 시트에 있으면 그 값을, 없으면 전형명 속 단어(교과/종합/논술/실기)로 추정.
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

  -- 올해: '2027수시' 행 + 합불 유효값
  select coalesce(jsonb_agg(
           r.o
           || case when a.app_key is null then kcue_private.sheet_entered(r.o)
                   else kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key)) end
           || jsonb_build_object('_student_type', '재학생', '_origin', 'susi', '_app_key', coalesce(a.app_key, ''))
           order by r.row_no), '[]'::jsonb)
    into v_rows
  from kcue_private.sync_rows r
  left join lateral (
    select ap.app_key
    from kcue_private.applications ap
    where ap.year = p_year and ap.susi_row = r.row_no and ap.susi_sig is not null
    order by case when ap.origin = 'transfer' then 0 else 1 end
    limit 1
  ) a on true
  where r.batch_id = v_batch and r.o is not null;

  -- 보충용 지도: 모든 학년도 수시·정시 시트
  create temp table if not exists pg_temp.kcue_src (u text, reg text, typ text, t1 text, t2 text) on commit drop;
  truncate pg_temp.kcue_src;
  insert into pg_temp.kcue_src
  select kcue_private.okey(r.o, '대학명'),
         kcue_private.okey(r.o, '지역'),
         kcue_private.okey(r.o, '전형유형'),
         kcue_private.okey(r.o, '전형명(대)'),
         kcue_private.okey(r.o, '세부유형')
  from kcue_private.sheet_current sc
  join kcue_private.sync_rows r on r.batch_id = sc.batch_id
  where sc.sheet_name ~ '^[0-9]{4}(수시|정시)$'
    and r.o is not null;

  -- 1) 대학명(캠퍼스 포함) 그대로
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_exact
  from (
    select kcue_private.clean_text(u) k, mode() within group (order by reg) reg
    from pg_temp.kcue_src
    where u is not null and reg is not null
    group by 1
  ) t
  where k <> '';

  -- 2) 대학 기본명, 지역이 하나로만 나오는 경우
  select coalesce(jsonb_object_agg(k, reg), '{}'::jsonb) into v_reg_base
  from (
    select kcue_private.univ_base(u) k, min(reg) reg
    from pg_temp.kcue_src
    where u is not null and reg is not null
    group by 1
    having count(distinct reg) = 1
  ) t
  where k <> '';

  -- 3) 기본표
  select coalesce(jsonb_object_agg(base, region), '{}'::jsonb) into v_reg_seed
  from kcue_private.univ_region_seed;

  -- 전형유형: 같은 대학 기본명 + 같은 전형명(대 또는 세부유형)
  select coalesce(jsonb_object_agg(k, typ), '{}'::jsonb) into v_type_map
  from (
    select k, mode() within group (order by typ) typ
    from (
      select kcue_private.univ_base(u) || '|' || kcue_private.clean_text(t1) k, typ
        from pg_temp.kcue_src where u is not null and t1 is not null and typ is not null
      union all
      select kcue_private.univ_base(u) || '|' || kcue_private.clean_text(t2) k, typ
        from pg_temp.kcue_src where u is not null and t2 is not null and typ is not null
    ) x
    group by k
  ) t;

  -- 전형명 속 단어 → 시트에서 가장 많이 쓰인 전형유형 값
  select coalesce(jsonb_object_agg(kw, typ), '{}'::jsonb) into v_type_kw
  from (
    select distinct on (k.kw) k.kw, t.typ
    from (values ('교과'), ('종합'), ('논술'), ('실기')) k(kw)
    join (select typ, count(*) c from pg_temp.kcue_src where typ is not null group by typ) t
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
             '지역',       coalesce(v_reg_exact ->> kcue_private.clean_text(a.univ_name),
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
  where a.year = p_year
    and a.origin = 'transfer'
    and a.susi_sig is null;

  return v_rows || v_extra;
end;
$$;

revoke execute on function kcue_private.okey(jsonb, text)       from public, anon, authenticated;
revoke execute on function kcue_private.build_stat_rows(text)   from public, anon, authenticated;

commit;

-- 바로 다시 계산
select kcue_private.rebuild_stat_cache();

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
