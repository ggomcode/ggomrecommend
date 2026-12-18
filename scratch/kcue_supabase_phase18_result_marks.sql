-- =====================================================================
-- KCUE 대입통계 Supabase · 18단계: 대입 통계(학급별) '*' 표시용 자료
-- ---------------------------------------------------------------------
-- 화면 규칙 (대입 통계(학급별), 교사·관리자):
--   학생·교사가 화면에서 합불을 입력·수정·삭제한 지원 중,
--   지금 보이는 결과가 마지막으로 올린 대교협 xlsx('YYYY수시')의 값과 다르면 결과 칸에 작은 '*'
--   → 다음 xlsx 를 올렸을 때 같은 결과로 들어오면 '*' 가 사라지고, 여전히 다르면 '*' 유지
--   (비교는 화면에서 '결과 / 예비번호 / 등록' 기준으로 함 — 시트 표기 차이는 화면이 흡수)
--
-- kcue_staff_result_marks(p_year)
--   → [{k: app_key, s: 대교협 시트 값(stage1·final·fail_reason·wait_type·wait_rank·register), t: 화면 입력 있음}]
--   · s: 지원 건 다시 계산 때 기록되는 '시트에서 마지막으로 읽은 값'(sheet_observed, 대교협 수시 시트)
--   · 그 학년도 지원 전부 (화면에서 교사가 새로 입력한 건도 바로 비교할 수 있게)
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (재실행 안전)
-- 선행: 2단계·10단계
-- =====================================================================

begin;

create or replace function public.kcue_staff_result_marks(p_year text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'k', a.app_key,
             's', coalesce(so.vals, '{}'::jsonb),
             't', exists (select 1 from kcue_private.result_entries e
                          where e.app_key = a.app_key and e.source in ('student', 'staff'))))
    from kcue_private.applications a
    left join kcue_private.sheet_observed so on so.app_key = a.app_key and so.source = 'sheet_susi'
    where a.year = p_year
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.kcue_staff_result_marks(text) from public, anon, authenticated;
grant  execute on function public.kcue_staff_result_marks(text) to authenticated;

commit;
