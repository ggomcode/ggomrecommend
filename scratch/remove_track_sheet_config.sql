-- =====================================================================
-- 학추·농어촌 구글 시트 ID 설정값 삭제 (xlsx 업로드로 전환 완료 후)
--   앱은 더 이상 이 두 값을 읽지 않음. ggom, pogok 각 Supabase SQL Editor 에서 한 번씩 실행
--   ※ 대교협(google_sheet_kcue_id), 대입일정, 출석부(google_sheet_rollbook_*) 값은 아직 쓰이므로 건드리지 않음
-- =====================================================================

-- 지우기 전 확인
select key, value from public.config
 where key in ('google_sheet_principal_id', 'google_sheet_rural_id');

delete from public.config
 where key in ('google_sheet_principal_id', 'google_sheet_rural_id');
