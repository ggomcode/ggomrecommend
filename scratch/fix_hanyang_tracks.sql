-- =====================================================================
-- 한양대 '추천형' 두 줄(교과/종합)을 공식 전형명으로 되돌리고, 2단계 목록에 잘못 생긴 '추천형' 줄 정리
-- 이 학교 자료 id 기준. 다른 학교에서는 실행하지 마세요 (id 가 다름).
-- =====================================================================
begin;

-- 1) 모집요강 전형명
update public.regional_recommendations
   set track_name = '학생부교과(추천형)'
 where id = '538a1a45-337b-46d2-9fd4-7d22c6016e2e' and track_name = '추천형' and track_category = '교과';

update public.regional_recommendations
   set track_name = '학생부종합(추천형)'
 where id = '306fb81c-9d7e-40ff-9044-f5cc2a89a7c0' and track_name = '추천형' and track_category = '종합';

-- 2) 2단계 목록: 종합 줄의 전형유형 바로잡기 (신청 6건 유지)
update public.universities
   set track_type = '종합'
 where id = '71de1277-4432-4dcc-a637-cec8fe4a1058' and track_name = '학생부종합(추천형)';

-- 3) 2단계 목록: 잘못 합쳐져 생긴 '추천형' 줄 삭제 (신청 0건일 때만)
delete from public.universities un
 where un.id = 'e82ba730-f233-4e81-b1ea-2918c590d4f4'
   and un.track_name = '추천형'
   and not exists (select 1 from public.applications a where a.univ_id = un.id);

-- 확인: 한양대 줄
select un.univ_name, un.track_name, un.track_type,
       (select count(*) from public.applications a where a.univ_id = un.id) as 신청수
  from public.universities un
 where un.univ_name like '한양대%'
 order by un.track_name;

commit;
