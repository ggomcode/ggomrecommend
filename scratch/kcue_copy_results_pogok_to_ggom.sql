-- =====================================================================
-- pogokrecommend 의 합불 입력(교사·학생이 앱에서 입력한 것)을 ggomrecommend 로 복사
-- ---------------------------------------------------------------------
-- 방식 : [1단계] pogok 에서 이 쿼리를 실행 → 결과 한 칸에 'INSERT 문' 이 만들어짐
--        [2단계] 그 결과(셀 값)를 통째로 복사해 ggom 의 SQL Editor 에 붙여넣고 실행
-- 안전 : · pogok 에서는 읽기만 함 (아무것도 바꾸지 않음)
--        · 로그인 계정 ID(actor_id)는 프로젝트마다 달라 복사하지 않음 (표시 이름 actor_label 만 복사)
--        · ggom 에 같은 지원 건(app_key)이 없으면 건너뜀
--        · 이미 같은 입력(지원 건·출처·시각·값)이 있으면 건너뜀 → 여러 번 실행해도 중복 안 됨
--        · 입력 시각(at)은 원래 값 그대로 → '가장 나중 입력이 이김' 규칙이 그대로 유지됨
--        · 결과 지우기('_clear') 기록도 함께 복사됨
-- =====================================================================

-- ─────────────── [1단계] pogokrecommend 의 SQL Editor 에서 실행 ───────────────
select
  $q$with v as (
  select * from (values
$q$ ||
  string_agg(format('    (%L, %L, %L, %L, %L)', e.app_key, e.source, e.actor_label, e.vals::text, e.at), E',\n' order by e.id) ||
  $q$
  ) as t(app_key, source, actor_label, vals, at)
), ins as (
  insert into kcue_private.result_entries (app_key, source, actor_label, vals, at)
  select v.app_key, v.source, v.actor_label, v.vals::jsonb, v.at::timestamptz
  from v
  where exists (select 1 from kcue_private.applications a where a.app_key = v.app_key)
    and not exists (
      select 1 from kcue_private.result_entries x
      where x.app_key = v.app_key and x.source = v.source
        and x.at = v.at::timestamptz and x.vals = v.vals::jsonb)
  returning 1
)
select
  (select count(*) from v)                                                                    as 파일에_있는_입력,
  (select count(*) from v where exists (select 1 from kcue_private.applications a where a.app_key = v.app_key)) as ggom에_지원건_있음,
  (select count(*) from ins)                                                                  as 이번에_추가됨;$q$
  as run_this_in_ggom
from kcue_private.result_entries e
where e.source in ('staff', 'student');

-- ─────────────── [2단계] ggomrecommend 의 SQL Editor 에서 ───────────────
-- 위 결과의 run_this_in_ggom 셀 값을 복사해 붙여넣고 실행하세요.
-- 결과 3칸:  파일에_있는_입력 / ggom에_지원건_있음 / 이번에_추가됨
--   · 파일에_있는_입력 ≠ ggom에_지원건_있음 이면, 차이만큼은 ggom 에 같은 지원 건이 없어 건너뛴 것
--   · 다시 실행하면 이번에_추가됨 = 0 이 되어야 정상
