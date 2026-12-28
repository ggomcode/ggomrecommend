// 학교 설정: 학년도별 1·2·3학년 학급 수·학생 수, 대입 학년도별 졸업생 학급
//   · school_grade_stats (학사 학년도, 학년) → 학급 수·학생 수. 3학년 값은 대입 통계(대입 학년도 = 학사 + 1)와 같이 저장
//   · graduate_class_members (대입 학년도, 학생 id) — 졸업생이 로그인할 때 서버가 넣음
import { supabase } from '../utils/supabaseClient'
import { getSeniorSchoolYear } from '../utils/academicYear'

/** [{ school_year, grade, class_count, student_count, disclosure_count, updated_at }] (서버 SQL 실행 전이면 []) */
export async function getGradeStats() {
  if (!supabase) return []
  const read = (cols) => supabase
    .from('school_grade_stats')
    .select(cols)
    .order('school_year', { ascending: true })
    .order('grade', { ascending: true })
  let { data, error } = await read('school_year, grade, class_count, student_count, disclosure_count, updated_at')
  if (error && isMissingColumn(error)) {
    // 정보공시 열을 추가하기 전 SQL 만 실행된 학교
    ({ data, error } = await read('school_year, grade, class_count, student_count, updated_at'))
  }
  if (error) {
    if (isMissingTable(error)) return []
    throw error
  }
  return data || []
}

/**
 * 정보공시 학생 수 (대학별 % 인원제한 환산 기준) — 지금 학년도 3학년 줄
 *  정보공시 학생 수를 넣었으면 그 값, 비었으면 3학년 학생 수. 둘 다 없으면 null
 * → { count, source: 'disclosure' | 'students' | null, schoolYear }
 */
export function disclosureFromStats(stats, schoolYear = getSeniorSchoolYear()) {
  const row = (stats || []).find((s) => Number(s.school_year) === Number(schoolYear) && Number(s.grade) === 3)
  const d = Number(row?.disclosure_count)
  if (row?.disclosure_count != null && d > 0) return { count: d, source: 'disclosure', schoolYear }
  const s = Number(row?.student_count)
  if (row?.student_count != null && s > 0) return { count: s, source: 'students', schoolYear }
  return { count: null, source: null, schoolYear }
}

export async function getEffectiveDisclosure() {
  try {
    return disclosureFromStats(await getGradeStats())
  } catch (e) {
    return { count: null, source: null, schoolYear: getSeniorSchoolYear() }
  }
}

/** rows = [{ grade, class_count, student_count }] ('' = 비움) → 저장 후 전체 목록 */
export async function saveGradeStats(schoolYear, rows) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const payload = (rows || []).map((r) => ({
    grade: Number(r.grade),
    class_count: r.class_count === '' || r.class_count == null ? '' : String(Number(r.class_count)),
    student_count: r.student_count === '' || r.student_count == null ? '' : String(Number(r.student_count)),
    ...(Number(r.grade) === 3
      ? { disclosure_count: r.disclosure_count === '' || r.disclosure_count == null ? '' : String(Number(r.disclosure_count)) }
      : {}),
  }))
  const { data, error } = await supabase.rpc('school_grade_stats_save', { p_school_year: Number(schoolYear), p_rows: payload })
  if (error) {
    if (/Could not find the function|schema cache/.test(error.message || '')) {
      throw new Error('서버에 이 기능이 아직 설치되지 않았습니다. 꼼스위트 서버 SQL 을 먼저 실행하세요.')
    }
    if (/forbidden/.test(error.message || '')) throw new Error('저장 권한이 없습니다. (허용 목록 교사·관리자만)')
    throw error
  }
  return data || []
}

/**
 * 반별 학생 수 (대입 통계의 '○반 재학생')
 *  학교 설정에서 입력한 값(manual)이 있으면 그것, 없고 지금 학년도면 학생 관리 명단(roster)을 반별로 센 값
 * → { manual: {1: 28, …}, roster: {…}, source: 'manual'|'roster'|'none', counts: {…} } (서버 SQL 실행 전이면 null)
 */
export async function getClassStudentCounts(schoolYear, grade = 3) {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('school_class_student_counts_get', {
    p_school_year: Number(schoolYear),
    p_grade: Number(grade),
    p_allow_roster: Number(schoolYear) === getSeniorSchoolYear(),
  })
  if (error || !data) return null
  const toNum = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [Number(k), Number(v)]))
  const manual = toNum(data.manual)
  const roster = toNum(data.roster)
  return { manual, roster, source: data.source || 'none', counts: Object.keys(manual).length ? manual : roster }
}

/** 반별 학생 수 저장 (관리자). counts = {1: 28, 2: '', …} 빈 값은 지움 */
export async function saveClassStudentCounts(schoolYear, grade, counts) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const payload = {}
  for (const [k, v] of Object.entries(counts || {})) {
    if (v === '' || v == null) continue
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error(`${k}반 학생 수는 0~100 사이 정수로 입력하세요.`)
    payload[String(Number(k))] = n
  }
  const { error } = await supabase.rpc('school_class_student_counts_save', {
    p_school_year: Number(schoolYear), p_grade: Number(grade), p_counts: payload,
  })
  if (error) {
    if (/Could not find the function|schema cache/.test(error.message || '')) {
      throw new Error('서버에 반별 학생 수 기능이 아직 없습니다. class_student_counts.sql 을 먼저 실행하세요.')
    }
    if (/forbidden/.test(error.message || '')) throw new Error('저장 권한이 없습니다. (관리자만)')
    throw error
  }
  return getClassStudentCounts(schoolYear, grade)
}

/** 학년도·학년의 학급 수 (없으면 null) */
export function classCountOf(stats, schoolYear, grade) {
  const row = (stats || []).find((s) => Number(s.school_year) === Number(schoolYear) && Number(s.grade) === Number(grade))
  const n = row?.class_count
  return n == null || n === '' ? null : Number(n)
}

/** 지금 학사 학년도(이번 대입 수험생의 학년도)의 학년별 학급 수 → { 1: n|null, 2: …, 3: … } */
export async function getCurrentClassCounts() {
  const stats = await getGradeStats()
  const y = getSeniorSchoolYear()
  return { 1: classCountOf(stats, y, 1), 2: classCountOf(stats, y, 2), 3: classCountOf(stats, y, 3) }
}

/** 대입 학년도 졸업생 학급의 학생 id 목록. 서버 SQL 실행 전이면 null (= 거르지 않음) */
export async function getGraduateMemberIds(admissionYear) {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('graduate_class_members')
    .select('student_id')
    .eq('admission_year', Number(admissionYear))
  if (error) {
    if (isMissingTable(error)) return null
    throw error
  }
  return (data || []).map((r) => r.student_id)
}

/** 대입 학년도별 졸업생 학급 인원 → { 2026: 12, 2027: 3 } */
export async function getGraduateMemberCounts() {
  if (!supabase) return {}
  const { data, error } = await supabase.from('graduate_class_members').select('admission_year')
  if (error) return {}
  const out = {}
  for (const r of data || []) out[r.admission_year] = (out[r.admission_year] || 0) + 1
  return out
}

/** 새 교사 계정 초기 비밀번호 (관리자만, 서버 관리자 전용 저장소). 없거나 서버 SQL 실행 전이면 '' */
export async function getTeacherInitialPassword() {
  if (!supabase) return ''
  const { data, error } = await supabase.rpc('school_teacher_initial_password_get')
  if (error) return ''
  return data || ''
}

export async function setTeacherInitialPassword(password) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc('school_teacher_initial_password_set', { p_password: String(password || '') })
  if (error) {
    if (/Could not find the function|schema cache/.test(error.message || '')) {
      throw new Error('서버에 이 기능이 아직 설치되지 않았습니다. 꼼스위트 서버 SQL 을 먼저 실행하세요.')
    }
    if (/forbidden/.test(error.message || '')) throw new Error('관리자만 초기 비밀번호를 정할 수 있습니다.')
    throw error
  }
  return data || ''
}

function isMissingColumn(error) {
  return error?.code === '42703' || /disclosure_count/.test(String(error?.message || ''))
}

function isMissingTable(error) {
  const msg = String(error?.message || '')
  return error?.code === '42P01' || error?.code === 'PGRST205' || /does not exist|Could not find the table|schema cache/.test(msg)
}
