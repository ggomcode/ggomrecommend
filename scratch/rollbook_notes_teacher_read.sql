-- =====================================================================
-- 개인별 출결특기사항 교사 보기 (메모 종류 포함)
-- ---------------------------------------------------------------------
--  학년 출석관리 > 개인별 출결특기사항 메뉴의 교사용 보기 전용 화면이 씁니다.
--  · 권한: 출석부와 같음 (로그인 교사·관리자 또는 출석부 Secret 링크) 또는 관리 계정
--  · 읽기만. 추가·수정·삭제는 그대로 관리 계정만 (rollbook_staff_note_*)
--  · 출석부 계산용 rollbook_get_roster 는 그대로 둠 (메모 종류는 계속 빼고 줌)
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (재실행 안전)
-- 선행: rollbook_roster_supabase.sql, rollbook_records_supabase.sql (_is_rollbook_authorized)
-- =====================================================================

begin;

create or replace function public.rollbook_get_notes(p_year integer, p_secret_token text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  -- NULL 이 나와도 막히도록 coalesce
  if not coalesce(
    exists (select 1 from kcue_private.staff st where st.user_id = auth.uid())
    or public._is_rollbook_authorized(p_secret_token), false
  ) then
    raise exception 'rollbook_unauthorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'year', p_year,
    'roster', coalesce((
      select jsonb_agg(jsonb_build_object('student_id', t.student_id, 'name', t.name) order by t.student_id)
        from public.rollbook_timetables t where t.school_year = p_year), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', n.id, 'student_id', n.student_id, 'student_name', n.student_name, 'kind', n.kind, 'sub_type', n.sub_type,
               'start_date', n.start_date, 'end_date', n.end_date, 'weekdays', n.weekdays,
               'time_text', n.time_text, 'lunch', n.lunch, 'memo', n.memo) order by n.student_id, n.start_date nulls first, n.id)
        from public.rollbook_student_notes n where n.school_year = p_year), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.rollbook_get_notes(integer, text) from public;
grant  execute on function public.rollbook_get_notes(integer, text) to anon, authenticated;  -- Secret 링크 손님은 anon

commit;
