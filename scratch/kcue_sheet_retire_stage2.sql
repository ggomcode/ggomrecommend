-- =====================================================================
-- 대교협 구글 시트 → Supabase 전환 2단계 : 안 쓰는 시트 설정값 삭제
-- ---------------------------------------------------------------------
-- 2단계 배포 후 ggom, pogok 각 SQL Editor 에서 실행.
-- 앱은 더 이상 대교협 시트 ID · 모의고사 GAS 웹앱 URL 을 읽거나 저장하지 않음.
-- =====================================================================

-- [1] 지울 값 확인
select key, value from public.config
 where key in ('google_sheet_kcue_id', 'google_sheet_kcue_gas_url', 'kcue_year_sheets');

-- [2] 삭제
delete from public.config
 where key in ('google_sheet_kcue_id', 'google_sheet_kcue_gas_url', 'kcue_year_sheets');
