// 구글 시트 '기본통계' · '진급명렬' 대체 (서버: scratch/kcue_supabase_phase21_year_stats_promotion.sql)
import { supabase } from '../utils/supabaseClient'

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 교사·관리자만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. 관리자에게 21단계 SQL 실행을 요청하세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

/** 학년도별 3학년 학급 수·학생 수 → [{ year, class_count, student_count, updated_at }] */
export const getSchoolYearStats = () => rpc('kcue_school_year_stats')

/** 한 학년도 저장 (둘 다 비우면 그 학년도 삭제) */
export const saveSchoolYearStats = (year, classCount, studentCount) =>
  rpc('kcue_staff_school_year_stats_save', {
    p_year: String(year),
    p_class_count: classCount === '' || classCount == null ? null : Number(classCount),
    p_student_count: studentCount === '' || studentCount == null ? null : Number(studentCount),
  })

/** 진급명렬 (신 학사학년도 기준) */
export const listPromotion = (newYear) => rpc('kcue_staff_promotion_list', { p_new_year: Number(newYear) })
export const savePromotion = (newYear, rows, replace = false) =>
  rpc('kcue_staff_promotion_save', { p_new_year: Number(newYear), p_rows: rows, p_replace: !!replace })
export const deletePromotion = (id) => rpc('kcue_staff_promotion_delete', { p_id: id })
