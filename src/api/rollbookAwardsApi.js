// 학년 출석관리 · NEIS 전학년 출결 총괄 + 개근·정근 기준 (서버: ggom_scratch/rollbook_neis_attendance_awards.sql)
import { supabase } from '../utils/supabaseClient'

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다.')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. rollbook_neis_attendance_awards.sql 을 실행해 주세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

export const listNeisAttendance = (baseYear, curGrade = 3) =>
  rpc('rollbook_neis_attendance_list', { p_base_year: Number(baseYear), p_cur_grade: Number(curGrade) })

export const replaceNeisAttendance = ({ baseYear, curGrade, classNo, rows, isFinal, fileName, asOf }) =>
  rpc('rollbook_staff_neis_attendance_replace', {
    p_base_year: Number(baseYear), p_cur_grade: Number(curGrade), p_class_no: Number(classNo), p_rows: rows,
    p_is_final: !!isFinal, p_file_name: fileName || '', p_as_of: asOf || null,
  })

export const deleteNeisAttendance = (baseYear, curGrade, classNo) =>
  rpc('rollbook_staff_neis_attendance_delete', { p_base_year: Number(baseYear), p_cur_grade: Number(curGrade), p_class_no: Number(classNo) })

export const getAwardRules = () => rpc('rollbook_award_rules_get')
export const saveAwardRules = (rules) => rpc('rollbook_staff_award_rules_save', { p_rules: rules })

export const DEFAULT_AWARD_RULES = {
  exclude_perfect_from_good: true,
  awards: [
    { key: 'perfect3', label: '3년 개근', enabled: true, scope: 'three_years', max_absence: 0, max_les: 0 },
    { key: 'good3', label: '3년 정근', enabled: true, scope: 'three_years', max_absence: 0, max_les: 2 },
    { key: 'perfect1', label: '1년 개근', enabled: false, scope: 'this_year', max_absence: 0, max_les: 0 },
    { key: 'good1', label: '1년 정근', enabled: false, scope: 'this_year', max_absence: 0, max_les: 2 },
  ],
}

/**
 * 수상 대상 판정
 * @param {{ g1, g2, g3 }} t 학년별 합계 { absence, les } (없으면 null). 출석인정은 들어 있지 않아야 함
 * @param {object} rules DEFAULT_AWARD_RULES 모양
 * @returns {string[]} 받는 수상 key 목록
 */
export function judgeAwards(t, rules) {
  const out = []
  const awards = (rules?.awards || []).filter((a) => a.enabled)
  const ok = (list, a) => list.every(Boolean)
    && list.reduce((s, x) => s + x.absence, 0) <= Number(a.max_absence || 0)
    && list.reduce((s, x) => s + x.les, 0) <= Number(a.max_les || 0)
  for (const a of awards) {
    const list = a.scope === 'this_year' ? [t.g3] : [t.g1, t.g2, t.g3]
    if (ok(list, a)) out.push(a.key)
  }
  // 개근을 받으면 같은 범위의 정근은 뺌 (개근 기준이 더 엄격한 것을 '개근'으로 봄: max_les 가 더 작은 쪽)
  if (rules?.exclude_perfect_from_good) {
    for (const scope of ['three_years', 'this_year']) {
      const got = awards.filter((a) => a.scope === scope && out.includes(a.key))
      if (got.length > 1) {
        const strictest = got.reduce((m, a) => (Number(a.max_les) + Number(a.max_absence) < Number(m.max_les) + Number(m.max_absence) ? a : m))
        got.filter((a) => a !== strictest).forEach((a) => out.splice(out.indexOf(a.key), 1))
      }
    }
  }
  return out
}
