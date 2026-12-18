-- =====================================================================
-- 대교협 구글 시트 → Supabase 전환 1단계 : 점검 + 노출된 비밀번호 삭제
-- ---------------------------------------------------------------------
-- 앱(1단계 배포)은 이제 대교협 자료를 Supabase 에서만 읽습니다 (시트로 넘어가는 안전장치 없음).
-- 배포 전에 ggom, pogok 각 SQL Editor 에서 [1] 결과를 보고 빠진 자료가 없는지 확인하세요.
-- [2] 는 배포 후 실행 (읽기 전용 점검이 아니라 삭제).
-- =====================================================================

-- [1-1] Supabase 에 있는 대교협 자료(시트) 목록 — 화면이 읽는 이름과 같아야 함
--   꼭 있어야 하는 것: 학년도별 'YYYY수시' (수시 통계는 아래 1-2 의 stat_cache 로 읽음),
--   모의고사를 쓰면 'YYYY모의결과' / 'YYYY모의가채점', 수능최저를 쓰면 'YYYY수능최저' · '수능최저충족률',
--   정시를 쓰면 'YYYY정시'
select sc.sheet_name, b.expected_rows as rows, sc.committed_at
  from kcue_private.sheet_current sc
  join kcue_private.sync_batches b on b.id = sc.batch_id
 order by 1;

-- [1-2] 수시 통계 계산 결과 (학년도별). 꼼스탯 수시 통계·5개년 비교·Secret 링크가 이것을 읽음
--   보고 싶은 학년도(예: 2025·2026·2027)가 staff 줄에 모두 있어야 함
select year, audience, row_count, built_at
  from kcue_private.stat_cache
 order by year desc, audience;

-- [1-3] 학년도별 3학년 학급 수·학생 수 (예전 '기본통계' 탭 대체, 관리자 환경설정 > 학급 현황)
select * from kcue_private.school_year_stats order by year desc;

-- [1-4] 대입통계 허용 목록 (여기 없는 교사는 이제 꼼스탯 자료를 볼 수 없음 — 예전엔 시트로 볼 수 있었음)
select s.label, u.email from kcue_private.staff s join auth.users u on u.id = s.user_id order by 2;


-- [2] 배포 후 실행: 누구나 읽을 수 있는 config 표에 '봉인'된 대교협 시트 비밀번호 삭제
--     (봉인 키가 앱 코드에 들어 있어 사실상 공개 상태였음. 앱은 더 이상 이 값을 쓰지 않음)
--     그리고 예전 출처 스위치 값도 정리
-- delete from public.config where key in ('stat_sheet_secret_sealed', 'kcue_stat_source');
