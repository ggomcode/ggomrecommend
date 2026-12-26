// 대학 설정(학교장추천 모집요강 목록)의 표시·거르기 규칙
import { getTrackCategory, getRecruitQuota } from '../../../utils/admissionTrackRules.js'
import { filterByTerm, termOf } from '../../../utils/principalTerm'

/**
 * 인원제한 글자
 *  - 비율(0.03 처럼 1 미만 소수, 또는 '3%')이면 정보공시 재학생 수로 사람 수를 셈: '10 (3%)'
 *    재학생 수를 모르면 '3%' 그대로
 *  - 그 밖의 글자('없음', '12명', '5')는 그대로
 */
export function quotaLimitText(raw, enrolledCount) {
  const text = raw == null ? '' : String(raw).trim()
  if (!text) return ''
  const n = parseFloat(text)
  const percentMatch = text.match(/^(\d+(?:\.\d+)?)\s*%$/)
  const percent = !Number.isNaN(n) && n > 0 && n < 1 ? n * 100 : percentMatch ? parseFloat(percentMatch[1]) : null
  if (percent === null) return text
  const shown = parseFloat(percent.toPrecision(10))
  return enrolledCount > 0 ? `${Math.ceil((enrolledCount * percent) / 100)} (${shown}%)` : `${shown}%`
}

/** 전형 구분: 교과 / 종합 / 그 밖의 원문 */
export const trackKind = (r) => (r ? getTrackCategory(r) || String(r.track_type || '').trim() : '')

/** 수시·정시로 거르고, 대학명·전형명·지역에 검색어가 들어간 것만 */
export function filterTracks(list, term, keyword) {
  const inTerm = filterByTerm(list, term)
  const kw = (keyword || '').trim().toLowerCase()
  if (!kw) return inTerm
  const has = (v) => !!v && v.toLowerCase().includes(kw)
  return inTerm.filter((r) => has(r.univ_name) || has(r.track_name) || has(r.region))
}

// 수정할 때 함께 다시 저장되는 요강 항목 (화면에 없는 항목도 지워지지 않게 그대로 둔다)
const KEEP_FIELDS = ['region', 'univ_name', 'track_name', 'quota_limit', 'target_students', 'grad_condition', 'csat_min',
  'evaluation_method', 'reflected_subjects', 'reflected_indicators', 'course_unit_reflection', 'grade_ratio',
  'grad_semesters', 'career_elective_method', 'remarks']

/** 이미 있는 요강 한 줄 → 수정 창 값 */
export function toEditForm(r) {
  const form = { id: r.id, term_type: termOf(r), track_category: getTrackCategory(r), recruitment_quota: getRecruitQuota(r) }
  for (const k of KEEP_FIELDS) form[k] = r[k] || ''
  return {
    id: form.id, term_type: form.term_type, region: form.region, univ_name: form.univ_name,
    track_category: form.track_category, recruitment_quota: form.recruitment_quota, track_name: form.track_name,
    quota_limit: form.quota_limit, target_students: form.target_students, grad_condition: form.grad_condition,
    csat_min: form.csat_min, evaluation_method: form.evaluation_method, reflected_subjects: form.reflected_subjects,
    reflected_indicators: form.reflected_indicators, course_unit_reflection: form.course_unit_reflection,
    grade_ratio: form.grade_ratio, grad_semesters: form.grad_semesters, career_elective_method: form.career_elective_method,
    remarks: form.remarks,
  }
}

/** 새로 추가할 때의 빈 값 */
export function blankForm(term) {
  return {
    id: '', term_type: term, region: '', univ_name: '', track_category: '교과', recruitment_quota: '',
    track_name: '', quota_limit: '', target_students: '', grad_condition: '', csat_min: '', remarks: '',
  }
}
