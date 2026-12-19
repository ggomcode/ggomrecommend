-- 구글 시트·Apps Script·드라이브 설정값 삭제 (두 학교 모두, 새 코드 배포 후 실행)
--  앱은 더 이상 구글 시트를 읽지 않음: 출석부·대교협·농어촌·일정 모두 Supabase
--  결석계 대장·결석계 PDF·서명 저장·인쇄 시트 기능은 없앰

delete from public.config
 where key in (
   'google_sheet_rollbook_id',
   'google_sheet_rollbook_gas_url',
   'rollbook_drive_folder_id',
   'rollbook_drive_parent_folder_id',
   'rollbook_drive_student_folder_id',
   'google_sheet_rural_id',
   'google_sheet_kcue_id',
   'google_sheet_kcue_gas_url'
 )
    or key like 'google_sheet%';

-- 대교협 시트 동기화용 원본 시트 ID (비공개 표, 동기화 폐지)
delete from kcue_private.settings where key = 'source_spreadsheet_id';

-- 확인: 0줄이면 끝
select key from public.config
 where key like 'google_sheet%' or key like 'rollbook_drive%' or key like '%gas_url%';
