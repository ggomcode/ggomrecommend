-- =====================================================================
-- 25단계: 정시('YYYY정시')도 구글 시트 대신 xlsx 로 관리
-- ---------------------------------------------------------------------
--  · 22단계의 'xlsx 로 관리하는 자료' 이름 규칙에 YYYY정시 를 더함
--  · 지금 Supabase 에 정시 복사본이 있으면(구글 시트 동기화본) 넘겨받음 → 그 뒤로 구글 시트 동기화가 덮어쓰지 못함
--  · 관리자 환경설정 → 'xlsx 로 관리하는 자료' 의 [정시] 에서 대교협 정시진학관리 파일을 올림
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (재실행 안전)
-- 선행: 22단계
-- =====================================================================

begin;

update kcue_private.settings
   set value = '^([0-9]{4}(대입전형자료전송|모의결과|모의가채점|모의등급컷|수능최저|정시)|수능최저충족률)$', updated_at = now()
 where key = 'sheets:managed_pattern';

update kcue_private.sync_batches b
   set source = 'xlsx',
       year = coalesce(b.year, substring(b.sheet_name from '^[0-9]{4}')),
       as_of = coalesce(b.as_of, b.committed_at),
       file_name = coalesce(b.file_name, '(구글 시트에서 넘겨받음)')
  from kcue_private.sheet_current sc
 where sc.batch_id = b.id
   and sc.sheet_name ~ '^[0-9]{4}정시$'
   and b.source = 'gas';

commit;
