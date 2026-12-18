-- =====================================================================
-- 경쟁률 xlsx 올리기 [확정하고 반영] / [되돌리기] 때 'DELETE requires a WHERE clause' 오류 고침
-- ---------------------------------------------------------------------
-- 원인: 경쟁률 자료가 바뀌면 매칭 결과(comp_match_cache)를 지우는 트리거가 WHERE 없이 지움.
--       앱에서 부른 요청은 Supabase 가 WHERE 없는 DELETE 를 막음 (SQL Editor·예약 작업은 안 막음).
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두. 그 뒤 앱에서 다시 올리면 됨.
-- 실패한 올리기는 통째로 취소되어 기존 경쟁률 자료는 그대로입니다.
-- =====================================================================
create or replace function kcue_private.clear_comp_match()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from kcue_private.comp_match_cache where true;
  return null;
end;
$$;
revoke execute on function kcue_private.clear_comp_match() from public, anon, authenticated;
