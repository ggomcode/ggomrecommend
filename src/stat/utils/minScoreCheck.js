// ────────────────────────────────────────────────────────────────
// 수능최저 충족 여부 (참고용) — 꼼스탯 6장 카드와 같은 판정 코드(csatMinScoreEvaluator) 사용
//  · 판정에 쓰는 성적: 수능(가채점 포함)이 있으면 수능, 없으면 가장 최근 모의고사
//  · 시스템 판단은 틀릴 수 있으므로 화면에는 항상 '참고'로만 보여 줌
// ────────────────────────────────────────────────────────────────
import { parseCsatRequirement, evaluateCsatRequirement } from './csatMinScoreEvaluator.js'
import { parseMockTabRows, smartMergeMockExamRecords } from '../../api/statApi.js'

const examText = (r) => String(r?.examName || r?.title || '')
const isCsat = (r) => /수능|대학수학능력/.test(examText(r))
const monthOf = (r) => {
  if (isCsat(r)) return 11
  const m = examText(r).match(/(\d{1,2})\s*월/)
  if (m) return Number(m[1])
  return Number(r?.monthOrder) || 0
}

/** 판정에 쓸 성적 한 회차: 수능 실채점 > 수능 가채점 > 가장 늦은 달 모의고사 */
export function pickExamForMinCheck(records) {
  const list = (records || []).filter(Boolean)
  if (!list.length) return null
  const tentative = (r) => (r.isFallbackFromTentative || String(r.sourceTab || '').includes('가채점') ? 1 : 0)
  return [...list].sort((a, b) => monthOf(b) - monthOf(a) || tentative(a) - tentative(b))[0]
}

/**
 * 최저 판정
 * @returns {{ state: 'none'|'unknown'|'met'|'notMet', label: string, detail: string, exam: string }}
 */
export function judgeMinScore(minScoreReq, field, records) {
  const req = String(minScoreReq || '').trim()
  const rule = req ? parseCsatRequirement(req, field || '공통') : null
  if (!rule || !rule.isValid) return { state: 'none', label: '최저 없음', detail: '', exam: '' }
  const exam = pickExamForMinCheck(records)
  if (!exam) return { state: 'unknown', label: '최저 판정 불가', detail: '판정에 쓸 수능·모의고사 성적이 없습니다.', exam: '', req }
  const r = evaluateCsatRequirement(rule, exam)
  const examName = (examText(exam) || (isCsat(exam) ? '수능' : '모의고사'))
    + (isCsat(exam) && (exam.isFallbackFromTentative || String(exam.sourceTab || '').includes('가채점')) ? ' (가채점)' : '')
  if (!r?.evaluated || r.status === 'NO_SCORE') {
    return { state: 'unknown', label: '최저 판정 불가', detail: r?.detailText || '성적 일부가 없습니다.', exam: examName, req }
  }
  return {
    state: r.isSatisfied ? 'met' : 'notMet',
    label: r.isSatisfied ? '최저 충족' : '최저 미충족',
    detail: r.detailText || '',
    exam: examName,
    req,
  }
}

/** 합불 입력 화면용: 서버(kcue_*_min_check)가 준 자료 → { app_key: 판정 } */
export function buildMinChecksFromPayload(payload) {
  const student = { classNo: payload?.class_no, studentNo: payload?.student_no }
  const out = {}
  if (!payload?.apps) return out
  let result = []
  let tentative = []
  for (const tab of payload.tabs || []) {
    const rows = [tab.header || [], ...(tab.rows || [])]
    let recs = []
    try { recs = parseMockTabRows(rows, tab.name) } catch (e) { recs = [] }
    // 같은 이름 학생이 섞이지 않도록 반·번호가 있으면 맞춰 봄
    if (student.classNo || student.studentNo) {
      recs = recs.filter((r) => (!student.classNo || !r.classNum || Number(r.classNum) === Number(student.classNo))
        && (!student.studentNo || !r.studentNum || Number(r.studentNum) === Number(student.studentNo)))
    }
    if (String(tab.name).includes('가채점')) tentative = tentative.concat(recs)
    else result = result.concat(recs)
  }
  let records = result.length && tentative.length ? smartMergeMockExamRecords(result, tentative) : (result.length ? result : tentative)
  for (const [key, a] of Object.entries(payload.apps)) {
    out[key] = judgeMinScore(a.req, a.field, records)
  }
  return out
}

/** 최저 미충족인데 (최초·충원) 합격으로 입력하려는 경우 */
export const minWarnOnPass = (check) => check?.state === 'notMet'

export const MIN_CHECK_STYLE = {
  met: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  notMet: 'bg-rose-50 text-rose-700 border-rose-200',
  unknown: 'bg-slate-50 text-slate-500 border-slate-200',
  none: 'bg-slate-50 text-slate-400 border-slate-200',
}
