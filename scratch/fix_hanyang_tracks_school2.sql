-- =====================================================================
-- (두 번째 학교용) 한양대 '추천형' 정리 + 모집요강에 없는 예전 이름 줄 삭제
-- 모집요강은 id 대신 대학명·전형유형으로 찾음. 삭제는 신청 0건일 때만.
-- =====================================================================
begin;

-- 1) 모집요강 전형명: '추천형' 두 줄을 교과/종합으로 구분
update public.regional_recommendations
   set track_name = case track_category when '교과' then '학생부교과(추천형)' when '종합' then '학생부종합(추천형)' end
 where admission_year = 2027 and univ_name = '한양대학교' and track_name = '추천형'
   and track_category in ('교과', '종합');

-- 2) 2단계 목록: 종합 줄 전형유형 바로잡기
update public.universities
   set track_type = '종합'
 where id = '71de1277-4432-4dcc-a637-cec8fe4a1058' and track_name = '학생부종합(추천형)';

-- 3) 2단계 목록: 잘못 생긴 '추천형' 줄 + 예전 이름(가톨릭대 약·간, 경북대 지역인재 학교장추천) 삭제 — 신청 0건일 때만
delete from public.universities un
 where un.id in ('7a19525f-e31c-42cd-970d-7ad7ba894d95',   -- 한양대학교 / 추천형
                 'e8fbca69-01d5-431a-b478-59cbf306ec03',   -- 가톨릭대학교 / 학교장추천(약·간)
                 'e80288f9-da23-47ce-85be-e54b79864a21')   -- 경북대학교 / 지역인재 학교장추천
   and not exists (select 1 from public.applications a where a.univ_id = un.id);

-- 확인 ①: 모집요강 한양대 (학생부교과(추천형) / 학생부종합(추천형) 이어야 함)
select track_name, track_category from public.regional_recommendations
 where admission_year = 2027 and univ_name = '한양대학교';

-- 확인 ②: 모집요강에 없는 2단계 줄 (비어 있어야 함)
with rec as (
  select distinct regexp_replace(univ_name, '\s+', '', 'g') as u, regexp_replace(track_name, '\s+', '', 'g') as t
    from public.regional_recommendations where admission_year::text = '2027'
)
select un.univ_name, un.track_name, un.track_type,
       (select count(*) from public.applications a where a.univ_id = un.id) as 신청수
  from public.universities un
 where not exists (
   select 1 from rec
    where rec.t = regexp_replace(coalesce(un.track_name, ''), '\s+', '', 'g')
      and (rec.u = regexp_replace(un.univ_name, '\s+', '', 'g')
           or rec.u like regexp_replace(un.univ_name, '\s+', '', 'g') || '%'
           or regexp_replace(un.univ_name, '\s+', '', 'g') like rec.u || '%'))
 order by 1, 2;

commit;
