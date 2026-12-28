# 꼼스위트

학교 진학부가 한 해 동안 쓰는 일을 한곳에 모은 웹 서비스입니다. 화면은 Vue 3 와 Vite 로 만들고, 자료는 Supabase(PostgreSQL·Storage)에 둡니다. 따로 돌리는 서버는 없습니다.

## 들어 있는 것

| 모듈 | 하는 일 |
| --- | --- |
| 학교장추천전형 관리 | 학생 신청, 담임교사 입력, 대학별 환산점수와 순위, 차수별 추천 확정·포기 |
| 농어촌(기회균형) 추천 등록 | 대상 확인과 신청 접수 |
| 수능응시·원서접수계획 | 학생별 응시 여부와 수시·정시 계획 모으기 |
| 전문대학 학교장 추천 | 추천 명단 정리와 인쇄 |
| 학년 출석관리 | 명단·시간표 기준 출결 기록 |
| 꼼스탯 | 수시 지원·합불 통계 |
| 꼼스카 (`sca/`) | 자습실 키오스크 출결 (React, 같은 빌드에 들어감) |

포털 화면에 보일 모듈과 기간은 `system_modules` 테이블에서 정합니다.

## 폴더

- `src/` 꼼스위트 화면 (Vue)
- `sca/` 꼼스카 화면 (React) → 배포 주소 `/<저장소>/sca/`
- `supabase/migrations/` DB 구조 SQL (테이블·함수·권한). Supabase SQL Editor 에서 두 DB(ggomrecommend, pogokrecommend) 각각 직접 실행
  - 새 프로젝트를 꾸릴 때 순서: `schema.sql` → `supabase_suite_modules.sql` → `supabase_sca.sql` → `supabase_sca_kiosk.sql` → 그 밖의 파일
  - 학생 자료·비밀번호·API 키가 들어간 SQL 은 저장소가 공개이므로 절대 올리지 않음
- `supabase/scripts/` 운영용 SQL (예: 청람재 시험 기록 정리)

## 내 컴퓨터에서 띄우기

```bash
npm install
npm run dev      # http://localhost:5173/ggomrecommend/
```

`.env.local` 에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 를 넣어야 자료가 보입니다. 이 파일은 저장소에 올라가지 않습니다.

## 배포

`main` 에 올리면 GitHub Actions(`.github/workflows/deploy.yml`)가 빌드해 GitHub Pages 에 올립니다. Supabase 주소와 공개 키는 저장소의 Actions Secrets 에 둡니다.

## 라이선스

[CC BY-NC-SA 4.0](LICENSE) — 출처를 밝히고 비영리로만 쓸 수 있으며, 고쳐서 배포할 때도 같은 조건을 따릅니다.
