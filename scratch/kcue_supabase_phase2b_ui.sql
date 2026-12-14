-- =====================================================================
-- KCUE 대입통계 Supabase · 2단계 보완 (앱 화면용)
-- ---------------------------------------------------------------------
-- 전제   : kcue_supabase_phase2_results.sql 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 변경   : 지원 건 목록에 '담임 입력 후보 학과'를 모호(ambiguous) 건뿐 아니라
--          확인 필요(check)·수동 확정(manual/student) 건에도 내려준다.
--          → 교사/관리자가 화면에서 짝을 바꾸거나 끊을 수 있음.
--          학생에게 확인을 묻는 것은 여전히 모호 건만 (needs_confirm).
--          이미 학생/교사가 짝을 정한 건은 재계산(최대 1분) 전이라도 다시 묻지 않는다.
-- =====================================================================

create or replace function kcue_private.app_list(p_student_code text, p_name_hash text, p_student_type text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'app_key',      a.app_key,
           'origin',       a.origin,
           'is_college',   a.is_college,
           'college_kind', a.college_kind,
           'univ',         a.univ_name,
           'eval_unit',    a.eval_unit,
           'exam_no',      a.exam_no,
           'track',        a.label_track,
           'dept',         a.label_dept,
           'susi_sig',     a.susi_sig,
           'susi_track',   coalesce(nullif(a.track_detail, ''), a.track_big),
           'susi_dept',    a.dept,
           'match_status', a.match_status,
           'needs_confirm', a.match_status = 'ambiguous'
                            and not exists (select 1 from kcue_private.app_match_overrides o where o.app_key = a.app_key),
           'match_override', (select jsonb_build_object('sig', o.susi_sig, 'source', o.source, 'at', o.set_at)
                              from kcue_private.app_match_overrides o where o.app_key = a.app_key),
           'candidates', case when a.origin = 'transfer' and a.match_status in ('ambiguous', 'check', 'manual', 'student', 'auto') then (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'sig', c.susi_sig,
                        'track', coalesce(nullif(c.track_detail, ''), c.track_big),
                        'dept', c.dept) order by c.dept), '[]'::jsonb)
               from (
                 select distinct a2.susi_sig, a2.track_detail, a2.track_big, a2.dept
                 from kcue_private.applications a2
                 where a2.student_code = a.student_code and a2.name_hash = a.name_hash
                   and a2.univ_base = a.univ_base and a2.susi_sig is not null
               ) c) end,
           'effective',    kcue_private.effective_values(a.app_key),
           'last_app_entry', kcue_private.last_app_entry(a.app_key)
         ) order by a.is_college, a.univ_name, a.exam_no), '[]'::jsonb)
  from kcue_private.applications a
  where a.year = (select value from kcue_private.settings where key = 'apps:year')
    and a.student_code = p_student_code
    and a.student_type = p_student_type
    and (p_name_hash is null or a.name_hash = p_name_hash);
$$;

revoke execute on function kcue_private.app_list(text, text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
