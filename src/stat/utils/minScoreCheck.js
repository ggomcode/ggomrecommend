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
 * @returns {{ state: 'none'|'unknown'|'check'|'met'|'notMet', label: string, detail: string, exam: string }}
 */
/** 그 대입 연도 수능이 이미 치러졌는지 (수능은 대입 연도 전해 11월 셋째 주 무렵 → 11월 13일 이후로 봄, 한국시간) */
export function isAfterCsat(admissionYear, now = new Date()) {
  const y = Number(admissionYear)
  if (!y) return false
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  const ymd = kst.getUTCFullYear() * 10000 + (kst.getUTCMonth() + 1) * 100 + kst.getUTCDate()
  return ymd >= (y - 1) * 10000 + 1113
}

/**
 * @param {string} dept 모집단위 이름 (학과 한정 조건을 가릴 때, 옵션)
 * @param {{ year?: string|number }} opts year: 대입 연도. 수능이 끝났는데 수능 성적이 없으면 모의고사로 판정하지 않음
 */
export function judgeMinScore(minScoreReq, field, records, dept = '', opts = {}) {
  return judgeMinScoreForExam(minScoreReq, field, pickExamForMinCheck(records), dept, opts)
}

// 기준 문장 해석은 학생과 무관하므로 저장해 두고 다시 씀 (다년도 통계처럼 수천 건을 판정할 때)
const _ruleCache = new Map()
function parseRuleCached(req, field, dept) {
  const key = `${req}\u0001${field}\u0001${dept}`
  if (_ruleCache.has(key)) return _ruleCache.get(key)
  const rule = parseCsatRequirement(req, field, { dept })
  if (_ruleCache.size > 5000) _ruleCache.clear()
  _ruleCache.set(key, rule)
  return rule
}

/**
 * 판정에 쓸 성적 한 회차를 직접 정해 판정 (6장 카드의 수능 시뮬레이션 성적처럼)
 *  exam 이 없으면 '최저 판정 불가'
 */
export function judgeMinScoreForExam(minScoreReq, field, exam, dept = '', opts = {}) {
  const req = String(minScoreReq || '').trim()
  const rule = req ? parseRuleCached(req, field || '공통', dept || '') : null
  if (!rule) return { state: 'none', label: '최저 없음', detail: '', exam: '' }
  // 최저 문장은 있는데 시스템이 읽지 못함 → '최저 없음'이 아니라 직접 확인
  if (!rule.isValid) return { state: 'check', label: '직접 확인 필요', detail: '최저 기준 문장을 시스템이 읽지 못했습니다. 모집요강을 직접 확인하세요.', exam: '', req }
  if (!exam) return { state: 'unknown', label: '최저 판정 불가', detail: '판정에 쓸 수능·모의고사 성적이 없습니다.', exam: '', req }
  const r = evaluateCsatRequirement(rule, exam)
  const examName = (examText(exam) || (isCsat(exam) ? '수능' : '모의고사'))
    + (isCsat(exam) && (exam.isFallbackFromTentative || String(exam.sourceTab || '').includes('가채점')) ? ' (가채점)' : '')
  // 수능이 끝났는데 수능 성적이 없음 → 예전 모의고사로 '충족/미충족'을 말하지 않음 (참고로만)
  if (!isCsat(exam) && isAfterCsat(opts.year)) {
    const ref = r?.evaluated && r.status !== 'NO_SCORE' ? ` 참고로 ${examName} 성적으로는 ${r.isSatisfied ? '충족' : '미충족'}입니다.` : ''
    return { state: 'unknown', label: '최저 판정 불가', detail: `수능 성적이 없습니다 (미응시이거나 아직 올라오지 않음).${ref}`, exam: '', req }
  }
  if (!r?.evaluated || r.status === 'NO_SCORE') {
    return { state: 'unknown', label: '최저 판정 불가', detail: r?.detailText || '성적 일부가 없습니다.', exam: examName, req }
  }
  // 기준이 여러 개·학과별 예외 등으로 시스템이 확실히 판정할 수 없음
  if (r.needsCheck) {
    return {
      state: 'check',
      label: '직접 확인 필요',
      detail: `${(r.checkReasons || []).join(' · ')}${r.detailText ? ` (계산해 보면 ${r.isSatisfied ? '충족' : '미충족'}: ${r.detailText})` : ''}`,
      exam: examName,
      req,
    }
  }
  return {
    state: r.isSatisfied ? 'met' : 'notMet',
    label: r.isSatisfied ? '최저 충족' : '최저 미충족',
    detail: r.detailText || '',
    exam: examName,
    req,
    gap: r.gap ?? null, // 합산 기준: 내 합 - 기준 합 (0 이면 턱걸이)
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
    out[key] = judgeMinScore(a.req, a.field, records, a.dept || '', { year: payload.year })
  }
  return out
}

/** 최저 미충족인데 (최초·충원) 합격으로 입력하려는 경우 */
export const minWarnOnPass = (check) => check?.state === 'notMet'

export const MIN_CHECK_STYLE = {
  met: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  notMet: 'bg-rose-50 text-rose-700 border-rose-200',
  check: 'bg-amber-50 text-amber-800 border-amber-200',
  unknown: 'bg-slate-50 text-slate-500 border-slate-200',
  none: 'bg-slate-50 text-slate-400 border-slate-200',
}
