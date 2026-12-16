# 꼼스카(ggomsca) 작업 기록 (자세한 내용)

> 평소에는 통째로 읽지 말 것. 요약은 `GGOMSCA_HANDOFF.md`. 필요한 부분만 검색(grep)해서 읽기.
> 이 파일의 '저장소와 배포' 절차 중 `git checkout main -- src/ sca/`는 옛 방식 — 지금은 HANDOFF의 방식을 씀.

## 사용자와 일하는 방식
- 사용자는 초보자입니다. **한국어로, 한 단계씩** 안내하고 각 단계가 끝나면 멈춰서 사용자가 확인하게 합니다.
- 추천안을 제시하면 대체로 받아들입니다. 추천은 하나로 분명하게 제시합니다.
- **커밋과 push는 사용자가 요청할 때만** 합니다.
- **SQL 변경은 두 Supabase 프로젝트 모두에서** 실행해야 합니다(아래 표).

## 저장소와 배포
| 사이트 | git remote | Supabase 프로젝트 |
|---|---|---|
| ggomrecommend | `origin` (ggomcode/ggomrecommend) | `jjcqhytsoexciupdfdjk` |
| pogokrecommend | `pogok` (pogokhi/pogokrecommend) | `nreuoyectuvgskgabdni` |

- 작업 브랜치는 `main`입니다. `feature/ggomsca`는 2026-12-04에 main으로 합쳤습니다.
- pogok 배포는 `deploy-pogok` 브랜치에서 합니다. 평소 절차:
  ```
  git add .
  git commit -m '...'
  git push origin main
  git checkout deploy-pogok
  git checkout main -- src/ sca/
  git commit -m '...'
  git push pogok deploy-pogok:main
  git checkout main
  ```
  - `vite.config.js`나 `package.json`이 바뀐 경우에는 복사 줄에 그 파일도 추가합니다(사용자에게 미리 알려 줄 것).
  - 사용자가 sca 폴더를 src/ 안으로 옮기는 방안을 물었으나, 꼼스카 주소(`/sca/`)가 바뀌고 Tailwind 분리가 깨지므로 하지 않기로 했습니다.
- 배포는 GitHub Actions가 하고, Supabase 주소와 키는 GitHub secrets(VITE_SUPABASE_URL/ANON_KEY)에서 읽습니다.
- 로컬 개발: `npm run dev`. 휴대폰으로 로컬 시험을 할 때만 `.env.local`(gitignore됨)에 VITE_SUPABASE_URL/ANON_KEY를 넣습니다.

## 구조
- `sca/`: 원래 React 앱(github.com/pogoksca/studycafe)을 그대로 가져온 것입니다. Vite 두 번째 입력(`sca/index.html`)으로 빌드되어 `/<저장소>/sca/` 주소로 배포됩니다.
- DB는 Postgres 스키마 `sca`입니다. Supabase의 Exposed schemas에 `sca`가 등록되어 있어야 합니다.
  - `supabase_sca.sql`: 기본 테이블
  - `supabase_sca_kiosk.sql`: QR 키오스크 방식. 여러 번 실행해도 안전합니다.
- 모듈 id는 `sca`입니다. 표시 이름 기본값은 '꼼스카'이고, 학교 스터디카페 이름은 '청람재'(설정 extra_config.cafeName)입니다.
- 포털 헤더에서 캘린더와 로그아웃 사이에 ☕ 카페이름 버튼이 있고, 이 버튼으로 진입합니다. 큰 카드는 숨겼습니다(PortalView `SHOW_SCA_CARD = false`).
- 교사와 관리자는 ggomsuite 로그인을 그대로 씁니다(SSO). 학생 명단은 applicant_pool에 있습니다.
- URL 분기(`sca/src/main.jsx`):
  - `?kiosk` → 키오스크(KioskApp)
  - `?t=토큰` → 학생 휴대폰 화면(ScanLanding)
  - 그 외 → 기존 앱

## QR 키오스크 방식 (예약 방식을 대체, 합의 완료)
- 태블릿 키오스크가 1회용 QR을 보여 줍니다. QR은 1분마다, 그리고 스캔 직후 즉시 바뀝니다.
- 학생 흐름: 휴대폰으로 스캔 → 3분짜리 통행권 → 본인 확인(처음 한 번 이름·학번·전화번호, 이후에는 기기로 확인) → 입실이면 좌석 선택, 이미 입실 중이면 퇴실.
- 기기 변경: 학생과 기기 각각 7일에 1번까지 가능하고, 기록이 남습니다.
- 세션 묶음 규칙:
  - 입실은 묶음 시작 2시간 10분 전부터 가능합니다.
  - 퇴실은 묶음 종료 10분 후까지 가능합니다.
  - 입실이나 퇴실이 빠지면 그 묶음 전체가 무효입니다.
  - 조퇴는 유효로 치되 표시를 남깁니다.
  - 이용 시간은 세션 시간 안에서만 계산합니다.
- 자동 퇴실은 없습니다. GPS는 선택 기능이며 기본은 꺼져 있습니다.

## 단계 진행 상황
- [x] A: DB (`supabase_sca_kiosk.sql`)
- [x] B: 세션 묶음 화면
- [x] C: 태블릿 키오스크
- [x] D: 학생 휴대폰 화면 — 2026-12-08 사용자가 실기기 시험을 마치고 "D단계 확인"했습니다. 시험 기록을 지우는 SQL(visits, student_devices, device_changes, scan_passes, qr_tokens, seat_occupancy 삭제)도 안내했습니다.
  - D 이후에 키오스크 보강도 배포했습니다: 절전 감지와 QR 즉시 교체, 만료 QR 숨김, 4초 스캔 확인, 관리자 로그인 시 기기 점검·설정 안내(`kiosk/KioskChecklist.jsx`), 배포 직후 404 백지 자동 복구(`sca/index.html`).
- D 이후 추가한 것 (배포됨):
  - 관리 메뉴를 개편했습니다.
    - 학습 공간: 리스트 / 공간 배치 편집 / 구역별 학년 지정
    - 학습 일정: 학습 일정 관리 / 세션 관리
    - 학생 명단 관리는 시스템 설정으로 옮겼습니다.
  - 날짜별 세션 조정: `sca.session_date_overrides`. 휴무가 조정보다 우선입니다. 조정으로 켠 세션이 있으면 운영 분기 밖이어도 그날은 운영합니다.
  - 좌석 사용 금지: `seats.is_disabled`, `disabled_reason`. 편집기와 학생 화면에 빨간 X가 표시되고, check_in에서 거부합니다.
  - 공간 배치 편집기의 화면 이동 범위를 배치 크기에 맞게 제한했습니다.
    - 2026-12-08 보강: 끝에 닿으면 그 방향에 "넓히기" 화살표가 나오고, 누르면 책상 5개 정도(400px) 편집 공간이 늘어나며 점선으로 표시됩니다. 넓힌 공간은 세션 동안만 유지되고, 좌석을 놓으면 배치 범위에 포함됩니다.
    - 확대·축소(버튼, Ctrl+휠), 전체 보기, 새 좌석을 지금 보고 있는 화면 가운데에(겹치면 옆으로) 놓기도 추가했습니다.
- 2026-12-08 추가 (배포·SQL 실행 완료, 사용자 시험 통과):
  - **특별 세션**: `sessions.one_off_date`. 등록은 '날짜별 예외 등록 → 세션 조정'에서 `sca.add_one_off_session()`으로 합니다.
    - 그날 운영하는 세션과 1초라도 겹치면 서버가 거부합니다. 맞닿는 것은 허용합니다.
    - 그날 일반 세션을 켜다가 특별 세션과 겹치면 트리거 `check_override_overlap`이 거부합니다.
    - 요일 기본값 변경 등으로 나중에 생긴 겹침은 달력에 빨간 '겹침'으로 표시합니다.
  - **묶음 이어 붙이기**: 특별 세션은 일반 묶음의 [쉬는 시간 안 > 종료 후 10분 이내 > 시작 전 10분 이내] 순으로 붙고, 해당하지 않으면 단독입니다. 이 규칙은 `checkin_rules.attach_gap_minutes`에 있습니다.
    - `session_group_windows`가 `core_start`, `core_end`, `has_extension`을 반환합니다. 지각·조퇴는 원래 묶음 시간(core) 기준으로 판단합니다(`judge_late`, `judge_early_leave`).
    - 특별 세션만 이용한 학생은 지각·조퇴로 표시하지 않습니다.
  - `sca.day_sessions(date, zone)`가 그날 운영 세션 목록을 반환합니다.
    - 운영 분기 밖에서는 요일 기본값이 적용되지 않습니다. 조정으로 켠 세션과 특별 세션만 운영합니다.
  - 옛 화면들의 sessions 조회에 `.is('one_off_date', null)`를 추가해 특별 세션을 숨겼습니다.
- [ ] E: 관리자 화면과 통계 — 사용자와 E1 → E2 → E3 → E4 순서로 합의했습니다.
  - **E1 출결 확정 기록 (2026-12-08 완료, 사용자 확인)**
    - `operation_quarters.semester`: 운영 기간마다 학기를 지정합니다. 화면에서는 '분기'를 '운영 기간'으로 바꿔 부르고, 기간을 원하는 만큼 나눌 수 있습니다.
    - `sca.attendance_daily`: 학생 × 날짜 × 묶음 1줄. 학년·반, 학년도, 기간, 학기를 그날 기준으로 저장하고, 방학은 학기를 비워 둡니다.
    - `sca.attendance_days`: 확정을 마친 날짜 목록입니다.
    - `finalize_day`: 하루를 확정합니다.
    - `_finalize_pending`: 밀린 날짜를 확정합니다. `kiosk_issue_token`이 1분마다 최대 7일씩 처리합니다.
    - `refresh_attendance`: 교사용, 밀린 날짜를 지금 확정합니다.
    - `refinalize_range`: 관리자용, 지정한 기간을 다시 확정합니다.
    - `visits` 변경 트리거: 확정된 지난 날짜의 기록이 바뀌면 그날을 자동으로 다시 확정합니다.
    - 학생 정보가 들어 있어 `attendance_report`는 교사·관리자만 볼 수 있게 했습니다. 내부 계산은 `_attendance_report`가 합니다.
    - 화면: 학습 일정 관리의 운영 기간 카드에 학기 선택과 이름 입력을 넣고, `AttendanceFinalizeCard`(출결 확정 기록 카드)를 추가했습니다.
      - 이 카드에는 '지금 확정' 버튼을 두지 않았습니다(사용자 결정). 화면을 열 때 `refresh_attendance`로 밀린 날짜를 자동 확정하고 상태만 보여 줍니다.
      - E4 통계 화면도 열 때 똑같이 자동 확정해야 합니다.
      - '기간 다시 확정'(관리자)만 버튼으로 남겼습니다.
  - **E2 실시간 출석 현황 (2026-12-08 완료, 사용자가 확인한 것으로 하고 진행)**
    - 새 화면은 `components/admin/LivePresence.jsx`입니다. 관리자 메뉴 '실시간 출석 현황'(id `attendance`)과 교사 휴대폰 메뉴 '실시간 출석 현황'(TeacherMobileView의 `currentView` 'attendance', `mobile` 속성)을 이 화면으로 바꿨습니다.
    - 탭: 좌석 지도, 재실 목록, 퇴실 누락(최근 7일), 오늘 기록(TodayAttendancePreview)
    - 갱신: `seat_occupancy` 실시간 반영 + 30초마다 다시 불러오기
    - 서버 함수:
      - `staff_check_in(student, seat, note, p_at)`: 시각은 오늘 안에서만 지정할 수 있습니다.
      - `staff_check_out(visit, note, p_at)`: 재실 중인 기록과 퇴실 누락 기록에 쓸 수 있습니다. 퇴실 누락을 구제할 때는 시각이 필수이고, 입실한 날 안이어야 합니다.
      - `staff_void_visit(visit, note)`
      - 셋 다 사유가 필수이고, note에 '[시각] 처리(교사): 사유'를 남깁니다.
    - 사용자 결정: 교사와 관리자 모두 구제할 수 있고, 기본 시각은 지금이며 오늘 안에서 바꿀 수 있습니다.
    - 옛 AttendanceManager.jsx는 TeacherMobileView의 seatmap 뷰에서만 참조합니다. F단계에서 정리합니다.
  - **E3 키오스크·휴대폰 관리 (2026-12-08 완료, 사용자 확인)**
    - 화면은 `components/admin/KioskDeviceManager.jsx`이고, 관리자 메뉴 '시스템 설정 → 키오스크·휴대폰 관리'(id `kiosks`)에 넣었습니다.
    - 탭은 키오스크 / 휴대폰 변경 기록(90일) / 등록된 휴대폰입니다.
    - 키오스크: 이름 변경, 사용 중지·다시 사용, 삭제(사용 중지된 것만), 새 태블릿 등록 주소 복사
    - 작동 여부: 마지막 신호가 3분 안이면 '작동 중'으로 봅니다.
    - 기기 상태 경고: `kiosks.last_status`(JSONB)를 씁니다. 화면 꺼짐 방지, 충전, 24시간 화면 멈춤, 시계 차이, 실시간 연결을 봅니다.
    - 휴대폰 변경 기록의 의심 표시: 다른 학생이 쓰던 휴대폰으로 등록한 경우, 30일 안에 2번 이상 바꾼 경우
    - SQL:
      - `kiosk_issue_token(id, secret, p_status JSONB DEFAULT NULL)`: 옛 2인자 함수는 지웠습니다.
      - `kiosk_rename`, `kiosk_delete`를 추가했습니다.
    - 키오스크 화면(KioskApp)은 `buildStatus()`로 상태를 1분마다 보냅니다.
  - **E4 출결 통계 (2026-12-08 만듦, 사용자 확인 전, SQL 변경 없음)**
    - 화면은 `components/admin/AttendanceStats.jsx`이고, 관리자 메뉴 '통계 → 출결 통계'(id `stats`)에 넣었습니다.
    - 데이터: 지난 날짜는 `attendance_daily`, 오늘은 `attendance_report`(퇴실한 학생만)를 씁니다. 열 때 `refresh_attendance`를 호출합니다.
    - 기간: 이번 주 / 이번 달 / 1학기 / 2학기(학년도의 운영 기간 학기로 묶음) / 학년도(3월~2월) / 직접 지정. 학년별로 거를 수 있습니다.
    - 요약 타일, 일별 공부 시간·이용 학생(차트 2개, recharts), 요일×시간 혼잡도(visits 원본, 평균 재실 인원), 반별 1인 평균, 학생별 누적(순위·정렬)
    - 엑셀 내보내기: 학생별 / 반별 / 일별 / 기록 시트
    - E3은 사용자 확인을 마쳤습니다.
  - E 남은 일: 통계 화면(E4), GPS 토글(선택), 날짜별 조정·사용 금지 좌석을 옛 화면(안전 관리·감독 등)에도 반영
- [ ] F: 정리 — 사용자와 F1~F4로 나눠 진행하기로 했습니다.
  - 사용자 결정:
    - 학생 화면 랭킹: 상위 10명(이름 일부 가림) + 본인 순위
    - 출석부 출력: 날짜·묶음별 출석부와 기간 학생별 요약표를 모두 만듭니다.
  - **F1 예약 기능 제거 (2026-12-08 만듦, 사용자 확인 전, SQL 재실행 필요; E4도 함께 미커밋)**
    - App: 위쪽 '예약하기' 탭, 대리 예약 검색, 예약 지도·마법사 분기, booking 관련 import를 없앴습니다. 직원은 항상 관리 화면입니다.
    - TeacherMobileView를 다시 만들었습니다. 메뉴는 실시간 출석 현황 / 감독 서명 / 학습 랭킹이고, 학생 좌석 예약과 옛 출결 체크는 없앴습니다.
    - `AttendanceManager.jsx`(옛 실시간 출석·자동 퇴실)를 삭제했습니다.
    - 안전 관리·감독의 운영일 판정에 날짜별 조정과 특별 세션을 반영했습니다(`operatingCountOn`).
    - 랭킹(F3 일부):
      - SQL `sca.study_ranking(from, to, zone, limit, student_id, student_code)`와 `sca.mask_name`을 추가했습니다.
      - 교사·관리자에게는 전체를, 그 외에는 상위 10명(이름 가림)과 학번이 맞는 본인 순위를 보여 줍니다.
      - 공통 컴포넌트는 `components/common/StudyRanking.jsx`입니다. 기준은 어제까지 확정된 기록이고, 기간은 이번 주 / 이번 달 / 이번 학기 / 학년도입니다.
    - 아직 남은 booking 코드: StudentMobileView, ParentMobileView, BookingWizard 등은 F2에서 정리합니다.
  - **F2 학생·학부모 화면 (2026-12-08 만듦, 사용자 확인 전, SQL 재실행 필요)**
    - 화면은 `components/student/StudentPortal.jsx` 하나로, 학생 화면과 학부모 화면(`parent` 속성, 읽기 전용)을 같이 씁니다.
    - 탭: 홈 / 출결 달력 / 랭킹
      - 홈: 지금 입실 상태, 이번 주·이번 달 공부 시간, 오늘 운영 시간, 오늘 출결, 오늘 학습 계획(`study_plans`)
    - SQL `sca.student_overview(student_id, code, phone, from, to)`:
      - 본인 확인은 학생 id(= applicant_pool.id = profiles_student.id), 학번, 휴대폰 번호(applicant_pool.phone_number, 숫자만 비교)로 합니다.
      - 반환: open_visit, windows, today(실시간), days(확정 기록)
    - 학생·학부모 로그인은 같은 applicant_pool 행을 씁니다(역할만 다름).
    - 삭제한 파일: StudentMobileView, ParentMobileView, StudentBookingMobileWizard, UserProfile, components/booking/* 전부. booking·attendance 표와 get_elite_leaderboard 함수는 DB에 그대로 남아 있습니다.
    - pogok 배포 참고: `git checkout main -- sca/`는 지워진 파일까지 지우지 않습니다. 남은 파일은 어디서도 불러오지 않아 빌드에는 영향이 없습니다.
  - **F4 출석부 출력 (2026-12-08 만듦, 사용자 확인 전)**
    - `components/admin/AttendancePrint.jsx`를 다시 만들었습니다. 옛 예약 기반 주간 표는 없앴습니다.
    - 종류:
      - ① 날짜별 출석부: 묶음별로 번호·학번·이름·좌석·입실·퇴실·판정·공부 시간·비고, 그리고 그날 `supervision_assignments`의 감독 교사 서명
      - ② 기간 요약표: 이번 주 / 이번 달 / 이번 학기 / 직접 지정. 학생별 이용일·공부 시간·하루 평균·지각·조퇴·무효·확인란이고, 학년별로 쪽을 나눕니다.
    - 인쇄: 화면에서 A4 모양으로 미리 보고, `createPortal`로 body에 붙인 `.sca-print-portal`만 출력합니다(`@media print`에서 #root는 숨김).
  - E4 + F1·F2·F4는 2026-12-08에 커밋했습니다(13c2929). SQL은 두 프로젝트에 적용했고, 화면 확인은 배포 후 G단계와 함께 합니다.
- **퇴실 누락 3회 아웃 (2026-12-08 만듦, 사용자 확인 전, SQL 재실행 필요)**
  - 사용자 결정: QR 입실 차단과 로그인 시 제한 안내, 해제는 관리자만, 스트라이크는 하루 최대 1회로 셈.
  - 규칙: 지금 운영 기간(operation_quarters) 안의 no_checkout 방문을 날짜당 1회로 셉니다. 한도(`checkin_rules.strike_limit` = 3)째 날의 다음 날부터 그 기간 끝까지 제한합니다. 방학에는 제한이 없습니다.
  - 교사가 구제(closed)하면 그 날은 스트라이크에서 자동으로 빠집니다.
  - SQL:
    - 표 `strike_releases`, 내부 함수 `_strike_list`·`strike_status`(외부 호출 차단)
    - `strike_overview()`(교사·관리자), `strike_release(student, reason)`(관리자)
    - `_scan_state`의 mode 'banned'와 strike 정보, `check_in`·`staff_check_in` 차단, `student_overview`의 strike
  - 화면: ScanLanding(banned 화면, 좌석 선택 경고, 입실 완료 시 현재 횟수), StudentPortal 홈 배너, LivePresence 스트라이크 탭(제한 해제 버튼)
  - 학생용·교사용 안내문(Claude Docs)에도 규칙을 추가했습니다.
- **키오스크 QR은 입·퇴실 가능 시간에만 (2026-12-08 만듦, 사용자 확인 전, SQL 재실행 필요)**
  - SQL `kiosk_schedule(id, secret, status)`: 오늘 묶음 창(entry_open~exit_close)과 다음 입실 시작(14일 안), 키오스크 이름·공간을 돌려줍니다.
  - 쉬는 시간에도 1분마다 불러서 작동 신호(last_seen·last_status)를 보내고, 퇴실 마감이 지난 기록 정리와 밀린 날 확정을 처리합니다.
  - KioskApp: 서버 시각 기준으로 지금이 어느 창 안이면 QR을 발급하고(`activeRef`), 밖이면 QR을 내리고 '지금은 입실 가능 시간이 아닙니다'와 다음 입실 시각(오늘/내일/날짜), 남은 시간을 보여 줍니다.
- **청람재 감독 배정 (ggomlunch 이식) — H1~H3로 진행 중**
  - 사용자 결정 (2026-12-08)
    - 감독 칸: 날짜 × 학습 공간 × 세션 묶음마다 1명. 묶음별로 감독을 넣을지 고를 수 있습니다(예: 아침 첫빛 제외).
    - 같은 시간대에 공간이 여러 개면 그날 여러 명이 되고, 되도록 같은 부서끼리 짝을 짓고 같은 부서를 이어서 배정합니다.
    - 재직 기간: 빈칸은 계속 근무, '휴직'은 그 학기 근무 안 함, 2학기 두 칸이 모두 비면 2학기 재직. 1학기 중 복직은 자동 처리하지 않습니다.
    - 관리자는 명단과 감독표를 언제든 수정할 수 있고, 수정할 때마다 사유가 필수입니다(`duty_change_log`).
    - 중간 발령 교사는 '이어받기' 기능으로 처리합니다(H3).
    - 서명: 교사는 공용 teacher 계정으로 로그인하므로, 그날 감독표에서 자기 이름을 골라 서명합니다.
      - 교사끼리 합의해 바꾼 경우에는 **이름을 직접 입력해서 서명**합니다.
      - 입력한 이름은 명단(`duty_teachers`)과 대조합니다. 명단에 없으면(갑자기 온 기간제 등) '입력한 이름이 맞습니까?'로 확인만 하고 서명은 허용합니다.
      - 배정된 교사와 실제 서명한 교사를 따로 기록합니다. 감독표에 '교체'로 표시하고, 명단에 없는 이름은 관리자에게 표시합니다(H3).
      - **횟수 공평성은 실제 서명한 사람으로 셉니다**(사용자 결정). 서명 전 칸은 배정된 교사로 셉니다. 다시 배정할 때 이 횟수를 반영합니다.
    - 우선순위는 1순위·2순위 기준을 고르는 방식입니다.
    - ggomlunch에서 가져온 원칙: 공평성(차이 ≤1), 희망 요일 우선, 불가 요일 제외, 최소 간격 3일, 요일 다변화, 2학기 보정, 연간 누적 공평
    - 생년월일은 태어난 해만 저장합니다. 다시 배정할 때 지난 날짜와 서명한 날짜는 보호합니다.
  - **H1 감독 교사 명단 (2026-12-08 완료, 사용자 확인)**
    - 표 `duty_teachers`, `duty_change_log`. 교사·관리자만 읽을 수 있고, 쓰기는 RPC로만 합니다.
    - RPC: `duty_teacher_save(row, reason)`, `duty_teacher_delete(id, reason)`, `duty_teachers_import(year, rows, replace)`
    - `lib/dutyExcel.js`: 엑셀 A~Q 열(순번·성명·부서·생년월일·1학기 시작·종료·2학기 시작·종료·희망·월~토 불가·비희망·메모), 양식 내려받기와 읽기(경고 목록 포함)
    - `components/admin/DutyTeachers.jsx`: 관리자 메뉴 '감독 관리 → 감독 교사 명단'(id `duty_teachers`)
  - **H2 감독 배정 (만듦, 사용자 확인 전, SQL 재실행 필요)**
    - `supervision_assignments`에 열을 추가했습니다: academic_year, group_key, group_name, slot_start, slot_end, duty_teacher_id, signer_name, signer_teacher_id, signed_at, source. (date, zone_id, group_key)는 유일합니다.
    - RPC:
      - `duty_slots(from, to)`: 교사·관리자용. 운영하는 날 × 공간 × 묶음과 학기를 돌려줍니다.
      - `duty_assign_apply(year, from, to, rows, reason)`: 관리자용. 서명 전이면서 오늘 이후인 칸만 바꾸고, 서명한 칸은 그대로 둡니다.
    - `lib/dutyEngine.js`(runDutyAssignment):
      - 공평(차이 ≤1, 남는 1회는 1·2순위 기준), 불가 요일·재직 기간·하루 1칸
      - 고르는 순서: 최소 간격 → 같은 날 같은 부서 → (희망 요일 + 차례 부서; 바로 다음 부서까지는 같게 봄) → 요일 다변화 → 목표 대비 부족 → 적게 한 사람 → 우선순위
      - 목표를 다 채워 사람이 모자라면 목표를 넘겨서 채웁니다.
      - 시험 결과: 부서 묶음을 켜면 희망 요일 반영률 약 51%, 끄면 100%입니다.
    - 설정은 configs `duty_settings_<학년도>`에 저장합니다: excludeGroups, includeSpecial, priority1·2, deptGrouping, minInterval, diversify, carryOver.
    - `components/admin/DutyAssign.jsx`: 관리자 메뉴 '감독 관리 → 감독 배정'(id `duty_assign`)
    - 기존 횟수: 기간 밖 칸 전부 + 기간 안에서 서명한 칸. 서명했으면 signer_teacher_id, 아니면 duty_teacher_id로 셉니다. 이름만 있는 서명자는 세지 않습니다.
  - H3: 감독표(수동 변경, 이어받기, 서명(이름 직접 입력 + 명단 대조), 인쇄). 안전 관리·감독 화면을 새 칸 구조로 바꿉니다.
    - **감독표 (2026-12-09 만듦, 사용자 확인 전, SQL 재실행 필요 → 확인 쿼리 37줄)**: `components/admin/DutyBoard.jsx`. 메뉴 id `safety`를 그대로 쓰되 '감독 관리 → 감독표'로 옮김(관리자·교사). 예전 `SafetySupervision.jsx`는 더 이상 쓰지 않음(파일만 남김).
      - 달별·장소별 칸 목록(배정 교사·부서·이어받음/수동 표시, 서명자·서명 그림·서명 일시·교대/사후 서명/명단 외 표시). 걸러 보기: 전체/미서명/배정 없음/명단 외 서명(올해 전체).
      - 관리자: [바꾸기](명단에서 고르기, 경고: 비희망·재직 아님·불가 요일·같은 날 중복·최소 간격(배정 설정값), 올해 횟수 표시, 배정 비우기), [이어받기](넘기는 교사·받는 교사·시작 날짜 → 서명 전 칸만 넘김, 미리 보기와 경고), [명단 연결](명단 외 서명자 → 교사, 감독 횟수 반영), [서명 지우기](배정 없이 서명만으로 생긴 칸은 칸째 삭제, 서명 그림도 지움). 모두 사유 필수, duty_change_log(target 'assignment')에 기록, 화면의 [변경 기록]에서 봄.
      - 교사·관리자: [서명] → 휴대폰 서명 화면(KioskDutySign, `initialDate`)을 그 날짜로 열어 서명.
      - SQL 11-9: `duty_slot_set`, `duty_handover`, `duty_link_signer`, `duty_sign_clear`(모두 관리자), 내부 `_duty_slot_label`.
    - **감독 서명부 (2026-12-09 만듦, 사용자 확인 전, SQL 변경 없음)**: `components/admin/DutyRegister.jsx`, 메뉴 '감독 관리 → 감독 서명부'(id `duty_register`, 관리자·교사).
      - 기간(이번 달/지난 달/1·2학기/학년도/직접)·장소를 골라 서명부(칸별 배정 교사·감독 교사·서명·서명 일시·비고)와 교사별 통계(배정·실제 감독·대신 감독·넘김·미서명·사후 서명)를 보고 함께/따로 인쇄.
      - 서명 일시 규칙은 `lib/dutySignTime.js` `signedAtLabel(date, signed_at)`: 한국 시간으로 감독한 날 서명이면 날짜만, 그 뒤면 날짜+시각(사후 서명). 출석부 출력(날짜별)의 감독 교사 칸에도 같은 규칙 적용(그 장소 칸만, 실제 서명자 표시).
      - 예전 관리자 서명(SafetySupervision)도 이제 signed_at을 기록. 그 전에 한 서명은 일시가 없어 '(기록 없음)'.
    - **키오스크 감독자 서명 (2026-12-09 만듦, 사용자 확인 전, SQL 재실행 필요)**
      - 화면은 `kiosk/KioskDutySign.jsx`입니다. **휴대폰 교사 서명도 같은 컴포넌트를 씁니다**(creds 없이 열면 휴대폰 모드: 로그인 확인, 자동 닫힘 없음, 서명 후 메뉴로). 예전 휴대폰 서명 화면은 없앴습니다. 휴대폰은 위쪽 날짜 막대로 **지난 날짜도 서명** 가능(미래는 서버에서 거부), 키오스크는 오늘만.
      - RPC: `kiosk_duty_today`, `kiosk_duty_sign`(내부적으로 `_kiosk_check`로 키오스크 확인) / 휴대폰은 `duty_today(p_date)`, `duty_sign(..., p_date)`(is_staff 확인). 실제 내용은 공통 내부 함수 `_duty_today_data(date)`, `_duty_sign(date, ..., source 'kiosk'/'mobile')`에 있습니다. 확인 쿼리는 **33줄**.
      - 서명 이미지는 sca-signatures에 올리고, 다시 서명하면 예전 파일을 지웁니다.
      - 2분 동안 조작이 없으면 QR 화면으로 돌아갑니다.
      - 안내서 MANUAL_TEACHER.md에 반영했습니다. Claude Docs 문서('청람재 감독 교사 안내')는 연결이 끊겨 아직 고치지 못했습니다.
      - 키오스크 QR 화면 오른쪽 아래 '관리' 버튼 **오른쪽에 '감독자 서명' 버튼**을 둡니다. 휴대폰 교사 로그인 서명은 그대로 둡니다.
      - 누르면 **로그인 없이**(키오스크 기기 열쇠로 인증) 태블릿 전체 화면으로 서명 화면이 열립니다.
        - 오늘 감독 장소를 고르고(장소가 1곳이면 생략), 그 장소의 감독 교사를 고르거나 이름을 직접 입력합니다.
        - 입력한 이름은 명단과 대조하고, 명단에 없으면 '입력한 이름이 맞습니까?'로 확인한 뒤 허용합니다.
        - 서명하고 확인하면 바로 QR 화면으로 돌아갑니다.
      - 감독이 2명이면 도착하는 대로 **한 명씩 따로** 서명합니다.
      - 이미 서명한 교사도 다시 골라 **재서명**할 수 있고, 그러면 기존 서명을 지우고 새 서명으로 바꿉니다.
      - 서버: 키오스크용 RPC(kiosk id·secret 검증)로 오늘 그 키오스크 공간의 감독 칸을 조회하고 서명(signer_name, signer_teacher_id, signed_at, signature_url)을 저장합니다. 서명 이미지는 저장소(sca-signatures)에 올립니다.
- **사용자 안내서:** `sca/docs/MANUAL_STUDENT.md`(학생·학부모), `sca/docs/MANUAL_TEACHER.md`(감독 교사)
  - `sca/` 안에 있어서 pogok 복사에도 같이 따라갑니다.
  - 같은 내용의 Claude Docs 문서가 '청람재 이용 안내 (학생용)', '청람재 감독 교사 안내'로 있습니다(사용자 계정).
  - 기능이 바뀌면 두 곳 모두 고칩니다.
- [ ] G: 마무리 (진행 중: 커밋 → 배포 → pogok 카페 이름 → 운영 전 점검 → 시험 기록 정리 SQL → 실제 태블릿 등록·화면 고정 → 노트북 키오스크 정리 → 학생·교사 안내문(선택))
  - 2026-12-09: 운영 전 점검표 `sca/docs/GO_LIVE_CHECKLIST.md`, 시험 데이터 정리 SQL `supabase_sca_reset_test_data.sql`(입·퇴실·출결 확정·스캔·휴대폰 등록·오늘 이전 감독 칸·시험 서명 삭제, 명단·설정·앞으로의 배정·변경 기록은 유지, 맨 아래 미리 보기 8줄) 만듦. 시험용 DB에서 실행 확인. 남은 것은 사용자가 점검표대로 진행. Claude Docs 온라인 안내문 갱신은 커넥터 연결 시.
  - pogok 사이트에서 카페 이름 '청람재' 입력
  - 실제 태블릿을 배포 주소로 키오스크 등록 (등록은 주소별이라, 개발용 노트북에서는 등록 해제)
  - 태블릿 화면 고정 안내 (Android 화면 고정 / iPad 사용 시간 제한)

## 2026-12-09 추가 (사용자 확인 전, SQL 재실행 필요 — 확인 쿼리는 그대로 37줄)
- 공용 교사 계정(teacher, 비밀번호는 두 프로젝트 모두 사용자가 SQL로 통일) 우선 원칙. 로그인 화면 교사 탭에 안내 문구.
- 수동 처리(staff_check_in / staff_check_out / staff_void_visit)에 `p_actor` 추가, `_staff_note(…, p_actor)`가 있으면 그 이름으로 기록. LivePresence: 공용 계정(이메일 앞부분 teacher)이면 처리 전 '처리하는 선생님 확인' — 지금 시간대 감독 칸(입실 가능 시작 기준) 서명자 확인(기기·칸별 sessionStorage 기억), 서명 전이면 KioskDutySign(initialZoneId, notice)으로 서명부터, 서명 안 하면 처리 안 함. 감독 칸이 없으면 이름 직접 입력.
- 서명 저장소 권한 축소(12-1): 보기·올리기 누구나, 덮어쓰기·지우기는 is_staff. CustomLogin 서명 업로드 upsert 제거. 키오스크 재서명 시 예전 그림 삭제는 실패해도 무시(파일만 남음).
- SafetySupervision.jsx 삭제. 감독 교사 명단 변경 기록은 target teacher/import만 표시. GO_LIVE_CHECKLIST.md에 '새 학년도 준비' 추가.

## 2026-12-09 ~ 12-11 작업 (모두 main 커밋·origin push 완료, pogok 은 App.jsx dvh 표기 4줄만 차이)
> **SQL 재실행 필요:** 아래 SQL 변경이 많으니 두 프로젝트 모두 `supabase_sca_kiosk.sql` 재실행 여부를 사용자에게 먼저 확인할 것.
> SQL 은 로컬 PostgreSQL(scoop, `C:/Users/user/scoop/apps/postgresql/current/bin`)에 Supabase 흉내(roles·auth.uid()=`test.uid` 설정·storage·public.profiles)를 만들어 두 파일 전체 실행·재실행·시나리오까지 검증했음 (아래 '작업할 때 주의' 참고).

**이름·메뉴**
- '감독 교사 명단' → **'감독 배정 후보'** (메뉴 id `duty_teachers` 그대로). 문서·엑셀 양식 문구 포함.
- 학습 일정 메뉴: **'운영 캘린더'**(id `calendar`, 달력만, 날짜 누르면 `schedule`로 이동해 예외 등록에 그 날짜) + **'학습 일정·세션 관리'**(id `schedule`, 위→아래: 운영 기간·학기 → 세션·세션 묶음(구 세션 관리, 자체 저장 버튼) → 기본 운영 요일 → 날짜별 예외). 옛 `sessions` 탭은 `schedule`로 연결. `OperationManager` props: `view`('calendar'|'settings'), `onPickDate`, `pickedDate`, `sessionsSlot`, `sessionsVersion`(세션 목록만 다시 읽음).
- '출결 확정 기록'을 '통계' 아래 별도 메뉴(id `finalize`, ZoneManagement mode `finalize`)로.
- 메뉴 순서: 현장 모니터링 → 통계 → 학습 공간 → 학습 일정 → **감독 관리** → 시스템 설정.

**공간 배치 편집 (FloorPlanEditor)**: 좌석은 `buildSeatGroup`으로 모양 통일(72×72, 번호 좌측 상단 12px), 크기 조절 잠금(`lockSeatSize`, 붙여넣기 포함), 드래그 시 크기 보정은 구조물만. '위치 정렬'은 기존 좌석의 가장 흔한 가로·세로 간격(`seatPitch`)으로 줄·칸 맞춤.

**감독 배정**
- **하루 감독 인원**(settings `dutyScope` 'zone'|'all', `perZone{zoneId:n}`(0=묶음마다), `allCount`): `buildDutyUnits`가 그날 칸을 시간순 n덩이로 나눠 덩이마다 1명. 횟수는 **감독한 날 수**. 덩이에 이미 정해진 칸이 있으면 남은 칸도 그 교사에게.
- **빈 칸만 채우기**(`duty_assign_apply(..., p_fill_only)`): 기존 배정 유지, 빈 칸만. 기본은 '처음부터 다시 배정'.
- **감독 없음**: `supervision_assignments.no_duty/no_duty_reason`, RPC `duty_slot_none(date, zone, key, on, reason)`. 미서명·배정 없음·서명부 칸 수에서 빠짐, 재배정해도 유지. 누가 서명하면 자동 해제(source는 서명 경로로).
- **특별 세션 감독**: 묶음 앞뒤에 붙는 특별 세션은 추가할 때 '기존 감독이 이어서(시간만 연장)' / '감독 따로'(`sessions.duty_separate`, 나중에 `one_off_set_duty_separate`). 감독 칸 정의는 내부 함수 **`_duty_day_slots(date, zone)`**(연장이면 그 묶음 칸 시간이 늘어남 `is_extended`, 따로면 `'x'+세션id` 칸 `is_extra`). `duty_slots`(열 추가: base_start/end, is_extended, is_extra), `_duty_today_data`, `_duty_sign`, `duty_slot_set` 모두 이 함수 기준. 학생 입·퇴실 묶음(`session_group_windows`)은 그대로.
- 감독표·서명부·키오스크에 ★연장/추가 시간/감독 없음 표시. 서명부는 `duty_slots`로 현재 칸 시간을 덮어 보여 줌.

**인쇄**: `lib/printStyles.js` (`A4_PRINT_CSS`, `A4_PREVIEW_CSS`) — A4 세로, 여백 20mm, `table-layout: fixed`, 칸 폭 합 100%, 서명 이미지 height 고정. 감독 서명부·통계, 출석부·요약표에 적용. 서약서 170×257mm, 좌석 배치표 여백 20mm.

**학생 등록·로그인**
- 엑셀 업로드·ggomsuite 가져오기로 등록하면 바로 `approved`(기본값도 approved). SQL 재실행 시 기존 applied/pending → approved(거절 유지). ↺ 버튼은 '서약서·휴대폰 번호 초기화'(승인 유지).
- QR 첫 이용: `identify_student(..., p_consent)` — 휴대폰 번호 없으면 첫 QR 번호로 등록. **서약 안 했고 휴대폰 등록 기록(device_changes)이 없는 학생만** 동의 화면(`need_consent`) → 동의 후 저장. 휴대폰 바꾼 학생은 안 물음. 동의 문구 공용 `components/common/PledgeTerms.jsx`(로그인 서약 화면과 공유). 학생 명단에 '(QR 동의)' 표시.
- CustomLogin: 승인됐지만 휴대폰 없는 학생은 서약서 화면 → 작성해도 승인 유지.

**좌석 지도·학년 제한**
- 앱 전체 `color-scheme: only light`(index.html meta + index.css) — 휴대폰 자동 어두운 모드로 구조물이 안 보이던 문제. 구조물 진한 안쪽 테두리·최소 3px.
- 구역별 학년 제한: **체크 없음 = 닫힌 구역(아무도 못 씀)**, 저장 시 모든 구역을 빠짐없이 저장, 저장된 적 없는 구역은 모두 허용으로 시작. 서버 check_in·SeatPickerMobile 모두 반영. 학생 좌석 지도에서 내 학년이 못 쓰는 좌석·구역 단추는 흐리게(opacity .25 + grayscale, '(이용 불가)'). **사용자는 배포 후 A존 체크를 다시 풀고 저장해야 함**(예전엔 빈 구역을 저장하지 않았음).
- 실시간 출석 현황 좌석: 좌석번호 / 학번 / 이름 3줄.

**자동 정리·초기화**
- `visit_deadline`은 그 묶음 퇴실 마감(끝+10분), 어떤 경우에도 **입실한 날 24:00을 넘지 않음**. 세션마다 마감 지나면 퇴실 누락(스트라이크, 하루 최대 1회) + 좌석 반환.
- `sca.auto_cleanup()`(close_stale_visits + 공간별 _finalize_pending) — **pg_cron `sca-auto-cleanup` 10분마다**(SQL 13-2에서 `CREATE EXTENSION pg_cron WITH SCHEMA pg_catalog` 시도, 안 되면 NOTICE로 건너뜀). 키오스크 1분 주기 정리는 그대로. 사용자에게 실행 결과 '자동 정리 예약 완료' 확인 요청함(아직 답 없음).
- **학년도 초기화**: 환경 설정 맨 아래 `components/admin/YearResetCard.jsx` → `sca.reset_academic_year(year, parts[], confirm, dry_run)`. parts: attendance / duty / duty_teachers / schedule / students. 미리 보기(하위 블록 롤백으로 건수만) → 'YYYY학년도 초기화' 입력 → 실행. visits 삭제 중 재확정 트리거 잠시 끔. 지운 서명 그림 주소를 `files`로 돌려주면 화면이 Storage에서 삭제. 기록 configs `year_reset_<year>`.

**로그인 세션 (App.jsx)**
- 교사·관리자로 기억된 상태면 화면 열 때·로그인 상태 바뀔 때 `rpc('is_staff')` 확인, 아니면 안내 후 로그인 화면(직접 로그아웃·키오스크 복귀 중엔 `leavingRef`로 안내 생략).
- '키오스크로 돌아가기'는 로그아웃 + `location.replace`(뒤로가기로 관리 화면 복귀 방지), `pageshow`(bfcache) 복원 시 로그인 끝났으면 새로고침.
- 출결 통계 '교사/관리자만' 오류는 브라우저에 남은 옛 로그인 때문으로 판단. 다시 로그인해도 나오면 그 계정 public.profiles.role 확인 필요.

**배포 순서 (사용자가 직접 git)** — main에서 add·commit·`push origin main`을 **먼저 끝내고** 포곡으로:
```
git checkout deploy-pogok
git rm -r -q src sca
git checkout main -- src sca
git commit -m "main 동기화"
git push pogok deploy-pogok:main
git checkout main
```
(`git checkout main -- src sca`만 하면 main에서 지운 파일이 포곡에 남음. 12-10에 한 번 꼬였다가 위 방식으로 정리함)

**남은 일·확인 대기**
- 두 프로젝트 SQL 재실행 + pg_cron 예약 확인, A존 학년 설정 다시 저장, pogok 동기화(App.jsx dvh).
- 사용자 실제 확인 전: 특별 세션 감독(A·B·C), 하루 감독 인원, 학년도 초기화, QR 동의 화면, 좌석 흐림, 인쇄 여백.
- 선택 제안(사용자 답 없음): 하루 여러 칸 맡은 교사의 '한 번 서명으로 모두', 첫 QR 번호를 ggomsuite 등록 번호와 대조, 스트라이크를 세션마다 셀지, Storage의 연결 끊긴 서명 파일 정리, 기존 QR 사용자 중 미서약자 동의 받기, 다른 파일의 Tailwind 표기 경고 일괄 정리.

## 작업할 때 주의
- 이 컴퓨터(Windows)에는 python이 없습니다. 여러 곳을 한 번에 고칠 때는 node 스크립트를 씁니다. (Bash heredoc 안의 백슬래시·긴 여러 줄 패턴이 어긋나는 일이 잦으니 Edit 도구나 Write로 만든 .cjs 스크립트가 안전)
- 줄바꿈은 지금 모두 LF(커밋 시 git이 CRLF 경고만 냄).
- SQL을 고친 뒤에는 사용자에게 **두 프로젝트 모두에서** `supabase_sca_kiosk.sql` 재실행을 안내합니다.
- SQL 로컬 검증: `initdb -D <scratch>/pgdata -U postgres -A trust -E UTF8 --locale=C` → `pg_ctl -o "-p 55432" start` → 흉내 스크립트(roles anon/authenticated/service_role, schema extensions·auth(users, uid()=current_setting('test.uid'))·storage(buckets, objects), public.profiles에 admin 1명) → `supabase_sca.sql`, `supabase_sca_kiosk.sql` 차례로 `-v ON_ERROR_STOP=1` 실행(두 번 돌려 재실행도 확인) → `SET test.uid=…`로 관리자 흉내 내 RPC 시험. 출력 한글은 `PGCLIENTENCODING=UTF8`. pg_cron은 로컬에 없어 NOTICE로 건너뜀.
- 화면 확인은 빌드(`npx vite build`)까지만 했음. 인쇄·어두운 모드는 headless Edge/Chrome 캡처로 비교 확인한 적 있음.
