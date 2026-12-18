-- =====================================================================
-- 15단계: 관리자용 - 학생별 등록 브라우저 목록 보기 / 하나씩 삭제
--  선행: 14단계(phase14). ggomrecommend, pogokrecommend 두 곳 모두 실행
-- =====================================================================
begin;

create or replace function public.kcue_staff_student_devices(p_student_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := btrim(coalesce(p_student_code, ''));
begin
  perform kcue_private.require_staff();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'device_id', d.device_hash,
             'created_at', d.created_at,
             'last_used_at', d.last_used_at,
             'user_agent', d.user_agent
           ) order by d.last_used_at desc), '[]'::jsonb)
    from kcue_private.student_devices d
    where d.student_code = v_code
  );
end;
$$;

-- 브라우저 하나만 삭제 (그 학생의 현재 로그인 세션도 끊어, 삭제한 브라우저가 계속 쓰이지 않게 함)
create or replace function public.kcue_staff_student_device_remove(p_student_code text, p_device_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := btrim(coalesce(p_student_code, ''));
  v_n    integer;
begin
  perform kcue_private.require_staff();
  delete from kcue_private.student_devices
  where student_code = v_code and device_hash = coalesce(p_device_id, '');
  get diagnostics v_n = row_count;
  if v_n > 0 then
    delete from kcue_private.student_sessions where student_code = v_code;
  end if;
  return jsonb_build_object('removed', v_n > 0);
end;
$$;

revoke execute on function public.kcue_staff_student_devices(text)              from public, anon, authenticated;
revoke execute on function public.kcue_staff_student_device_remove(text, text)  from public, anon, authenticated;
grant  execute on function public.kcue_staff_student_devices(text)              to authenticated;
grant  execute on function public.kcue_staff_student_device_remove(text, text)  to authenticated;

commit;
