# 꼼스카(ggomsca) 인계 요약 — 이 파일만 읽고 시작

> Claude에게: 이 파일만 읽고 이어서 진행. 자세한 경위가 필요할 때만 `GGOMSCA_HISTORY.md`에서 **검색해 필요한 부분만** 읽기.
> 마지막 갱신: 2026-12-11

## 일하는 방식
- 사용자는 초보자. **한국어로, 한 단계씩**, 추천은 하나로. 끝나면 멈추고 확인받기.
- **git commit/push는 사용자가 직접** 함(요청할 때만 대신). 안내할 때 순서 강조: main에서 commit·`push origin main`을 **먼저** 끝내고 포곡으로.
- **SQL을 고치면 두 Supabase 프로젝트 모두에서 `supabase_sca_kiosk.sql` 재실행** 안내(여러 번 실행해도 안전).
- 안내문은 `sca/docs/*.md`만 고침(온라인 문서 시도 금지).

## 저장소·배포
| 사이트 | remote | Supabase |
|---|---|---|
| ggomrecommend | `origin` | `jjcqhytsoexciupdfdjk` |
| pogokrecommend | `pogok` (브랜치 `deploy-pogok`) | `nreuoyectuvgskgabdni` |

포곡 동기화(main과 정확히 같게, main에서 지운 파일도 지워짐):
```
git checkout deploy-pogok
git rm -r -q src sca
git checkout main -- src sca
git commit -m "main 동기화"
git push pogok deploy-pogok:main
git checkout main
```
(`vite.config.js`·`package.json`이 바뀌었으면 그 파일도 같이 복사)

## 구조 (핵심만)
- `sca/` = React 앱(꼼스카), Vite 두 번째 입력 → `/<저장소>/sca/`. DB 스키마 `sca`. 카페 이름 '청람재'.
- SQL: `supabase_sca.sql`(기본), `supabase_sca_kiosk.sql`(QR 키오스크·감독·출결 등 거의 전부).
- URL: `?kiosk` 키오스크, `?t=` 학생 휴대폰(ScanLanding), 그 외 관리 화면(App.jsx).
- 교사·관리자 = ggomsuite 로그인(서버 권한은 public.profiles.role). 학생 = applicant_pool.
- 감독 칸 정의: SQL `_duty_day_slots`. 학생 입·퇴실 묶음: `session_group_windows`. 퇴실 마감: `visit_deadline`(묶음 끝+10분, 최대 그날 24:00).

## 지금 상태 (2026-12-11)
- 코드는 모두 main 커밋·origin push 완료. 포곡은 App.jsx 표기 4줄 차이(다음 동기화 때 반영).
- 최근 작업 목록·함수 이름: `GGOMSCA_HISTORY.md`의 "2026-12-09 ~ 12-11 작업" 섹션.

## 사용자에게 확인할 것 (다음 작업 시작 전)
1. 두 프로젝트에서 `supabase_sca_kiosk.sql` 재실행했는지, 결과에 **'자동 정리 예약 완료'**(pg_cron) 나왔는지.
2. '구역별 학년 지정'에서 A존 체크를 다시 풀고 저장했는지(규칙이 '체크 없음=닫힘'으로 바뀜).
3. 실제 화면 확인 전인 것: 특별 세션 감독(연장/따로/감독 없음/빈 칸만 채우기), 하루 감독 인원, 학년도 초기화, QR 첫 이용 동의 화면, 학년 제한 좌석 흐림, 인쇄 여백 20mm, 로그인 재확인·키오스크 복귀 후 뒤로가기.

## 답을 못 받은 제안 (사용자가 원하면)
- 하루 여러 칸 맡은 교사가 서명 한 번으로 모두 서명
- 첫 QR 휴대폰 번호를 ggomsuite 등록 번호와 대조
- 스트라이크를 하루 1회 → 세션마다
- Storage에 남은 연결 끊긴 서명 파일 정리
- 예전 QR 사용자 중 미서약자에게 동의 받기
- 다른 파일의 Tailwind 표기 경고 일괄 정리

## 작업 요령
- Windows, python 없음 → 여러 곳 수정은 Edit 도구나 Write로 만든 node `.cjs` 스크립트(Bash heredoc 안 백슬래시·여러 줄 패턴은 자주 어긋남).
- 확인은 `npx vite build`. SQL은 로컬 PostgreSQL로 검증 가능(방법은 HISTORY의 '작업할 때 주의').
