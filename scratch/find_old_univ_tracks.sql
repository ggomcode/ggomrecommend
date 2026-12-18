-- =====================================================================
-- 2단계 대학 목록(universities)에서 지금 학추 모집요강(regional_recommendations)에 없는 전형 찾기
-- ---------------------------------------------------------------------
-- 모집요강 xlsx 를 올리면 새 이름은 2단계 목록에 추가되지만, 예전 이름은 신청 기록 보호를 위해 지워지지 않고 남음.
-- 이 쿼리는 읽기만 함. 지울 것은 관리자 > 대학 관리 화면에서 직접 지우세요 (신청 수가 0인 것만).
-- 비교는 띄어쓰기를 뺀 대학명+전형명으로 대충 맞춤 → 목록을 눈으로 확인하세요.
-- =====================================================================
with rec as (
  select distinct regexp_replace(univ_name, '\s+', '', 'g') as u, regexp_replace(track_name, '\s+', '', 'g') as t
    from public.regional_recommendations
   where admission_year::text = '2027'
)
select un.id, un.univ_name, un.track_name,
       (select count(*) from public.applications a where a.univ_id = un.id) as 신청수
  from public.universities un
 where not exists (
   select 1 from rec
    where rec.t = regexp_replace(coalesce(un.track_name, ''), '\s+', '', 'g')
      and (rec.u = regexp_replace(un.univ_name, '\s+', '', 'g')
           or rec.u like regexp_replace(un.univ_name, '\s+', '', 'g') || '%'
           or regexp_replace(un.univ_name, '\s+', '', 'g') like rec.u || '%')
 )
 order by un.univ_name, un.track_name;
