-- 출석부 구글 시트·Apps Script·드라이브 설정값 삭제 (두 학교 모두, 새 코드 배포 후 실행)
--  출석부는 더 이상 구글 시트를 읽지 않음: 명단·시간표·특기사항·학사일정·출결기록 모두 Supabase
--  결석계 대장·결석계 PDF·서명 저장·인쇄 시트 기능은 없앰

delete from public.config
 where key in (
   'google_sheet_rollbook_id',
   'google_sheet_rollbook_gas_url',
   'rollbook_drive_folder_id',
   'rollbook_drive_parent_folder_id',
   'rollbook_drive_student_folder_id'
 );

-- 확인: 0줄이면 끝
select key from public.config where key like 'google_sheet_rollbook%' or key like 'rollbook_drive%';
