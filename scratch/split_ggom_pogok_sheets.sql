-- =====================================================================
-- ggom / pogok 공용 구글 시트 분리
--  코드에서 고정 시트 ID 를 없애고, 학교별 Supabase config 에서 읽도록 바꿨습니다.
--  배포 전에 학교별 Supabase SQL Editor 에서 해당 부분을 실행하세요.
-- =====================================================================


-- ---------------------------------------------------------------------
-- [A] ggom Supabase 에서 실행 — 지금까지 코드에 박혀 있던 값을 config 로 옮김
--     (이미 값이 있으면 건드리지 않음)
-- ---------------------------------------------------------------------
insert into public.config (key, value) values
  ('google_sheet_rollbook_id',          '1-Ki9X_EKw5xEq-Pc-ba-PBU6VWhvdBun-1bkUjTTH0Q'),
  ('rollbook_drive_folder_id',          '11gsPw9c_6SYtu4z-6sFFyJ6ZFXW0lvxq'),
  ('rollbook_drive_parent_folder_id',   '1SkhLY-CuzamZNTXkHwHKZ0d_ijWu2_n-'),
  ('rollbook_drive_student_folder_id',  '1WDh936rDpZZKOva1zPLA7gza5nTWNDXe'),
  ('google_sheet_rural_id',             '1SBW1v1B02enRpDcEmIc98wOtyRgnthYkZbONS_byYaU')
on conflict (key) do nothing;

-- 확인
select key, value from public.config
 where key in ('google_sheet_rollbook_id','google_sheet_rollbook_gas_url',
               'rollbook_drive_folder_id','rollbook_drive_parent_folder_id','rollbook_drive_student_folder_id',
               'google_sheet_rural_id','google_sheet_kcue_id','google_sheet_kcue_gas_url')
 order by key;


-- ---------------------------------------------------------------------
-- [B] pogok Supabase 에서 실행 — pogok 전용 사본의 ID 로 교체
--     <...> 자리를 pogok 계정에서 만든 사본/폴더 ID 로 바꾼 뒤 실행
--     (관리자 설정 화면에서 같은 값을 입력해도 됩니다)
-- ---------------------------------------------------------------------
-- insert into public.config (key, value) values
--   ('google_sheet_rollbook_id',          '<pogok 출석부 시트 ID>'),
--   ('google_sheet_rollbook_gas_url',     '<pogok 출석부 시트 GAS 웹앱 /exec URL>'),
--   ('rollbook_drive_folder_id',          '<pogok 결석계 PDF 폴더 ID>'),
--   ('rollbook_drive_parent_folder_id',   '<pogok 학부모 서명 폴더 ID>'),
--   ('rollbook_drive_student_folder_id',  '<pogok 학생 서명 폴더 ID>'),
--   ('google_sheet_rural_id',             '<pogok 농어촌 모집요강 시트 ID>'),
--   ('google_sheet_kcue_id',              '<pogok 대교협 원본(배포) 시트 ID>'),
--   ('google_sheet_kcue_gas_url',         '<pogok 대교협 시트 GAS 웹앱 /exec URL>')
-- on conflict (key) do update set value = excluded.value;

-- 대교협 원본 → Supabase 동기화(SupabaseSync.gs)를 pogok 사본에서 받도록 허용 원본 교체
-- update kcue_private.settings set value = '<pogok 대교협 원본 시트 ID>'
--  where key = 'source_spreadsheet_id';
-- 새 동기화 토큰 발급(사본 Apps Script 의 '① 연결 대상 추가/수정'에 입력)
-- select kcue_private.rotate_sync_token();
