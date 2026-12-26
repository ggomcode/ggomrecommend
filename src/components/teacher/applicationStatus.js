// 담임 화면에서 지원 한 건을 어떻게 보여 줄지 정하는 규칙
import { roundLabel } from '../../utils/principalTerm'
import { isUndecidedDepartment } from '../../utils/departmentValidation.js'
import { popup } from '../common/popup.js'

// 차수 0 은 '사전 접수'
const nameOf = (id) => (Number(id) === 0 ? '사전' : roundLabel(id))
const isPre = (...ids) => ids.some((v) => v === 0)

/** 학급 현황: 차수 꼬리표 (없으면 null) */
export function roundTag(app) {
  if (app.round_id === undefined || app.round_id === null) return null
  return app.round_id === 0 ? '사전 접수' : `${roundLabel(app.round_id)} 지원`
}

/** 학급 현황: 결과 꼬리표 — 포기 / 최종 마감 후 확정·미선발 (진행 중이면 null) */
export function outcomeTag(app) {
  const done = app.round_status === 'sealed'
  if (app.abandoned) {
    return { cls: 'bg-red-50 text-red-600 border-red-200', text: isPre(app.abandoned_round, app.round_id) ? '사전 포기됨' : `${nameOf(app.abandoned_round || app.round_id || app.round)} 포기됨` }
  }
  if (done && app.recommended) {
    return { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', text: isPre(app.recommended_round, app.round_id) ? '사전 추천 확정' : `${nameOf(app.recommended_round || app.round_id || app.round)} 추천 확정` }
  }
  if (done) {
    return { cls: 'bg-slate-100 text-slate-500 border-slate-200', text: isPre(app.round_id, app.round) ? '사전 미선발' : `${nameOf(app.round_id || app.round)} 미선발` }
  }
  return null
}

/** 포기했거나 최종 마감에서 뽑히지 않아 줄을 그을 지원인지 */
export const isStruck = (app) => !!app.abandoned || (!app.recommended && app.round_status === 'sealed')

function abandonPending(app) {
  if (app.abandoned || app.is_abandoned || !app.scanned_doc_url) return false
  try {
    const doc = typeof app.scanned_doc_url === 'string' ? JSON.parse(app.scanned_doc_url) : app.scanned_doc_url
    return doc?.abandon_requested === true
  } catch {
    return false
  }
}

/** 지원자 등록: 지금 차수 안에서의 진행 배지 (전학급 순위·정원 포함) */
export function liveBadge(app) {
  if (app.abandoned) return { cls: 'bg-rose-50 text-rose-600 border-rose-200', text: '포기 완료' }
  if (abandonPending(app)) return { cls: 'bg-rose-50 text-rose-600 border-rose-200 border-dashed', text: '포기 신청중' }
  const rank = app.college_place ? ` · 전학급 ${app.college_place}위${app.has_quota && app.quota_limit ? ` / 정원 ${app.quota_limit}명` : ''}` : ''
  if (app.excluded || app.is_excluded) return { cls: 'bg-amber-50 text-amber-800 border-amber-200', text: `추천 보류(성적 미달)${rank}` }
  if (app.recommended || app.is_recommended) return { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', text: `추천${rank}` }
  return { cls: 'bg-slate-100 text-slate-700 border-slate-200', text: `대기${rank}` }
}

/** 점수 표시: 석차등급, 대학 환산점수가 따로 있으면 함께 */
export function scoreText(app) {
  const gpa = app.gpa_overall != null ? `${app.gpa_overall}등급` : '석차등급 미산출'
  const calc = app.univ_calc_score ?? app.manual_score
  return calc != null && calc !== '' && Number(calc) !== Number(app.gpa_overall) ? `${gpa} · 대학 환산 ${calc}점` : gpa
}

/**
 * 학과가 비었거나 '미정' 같은 값이면 한 번 묻는다.
 * @returns 저장할 학과명, 다시 입력하기로 하면 null
 */
export async function settleDepartment(raw) {
  const dept = (raw || '').trim()
  if (!isUndecidedDepartment(dept)) return dept
  const ok = await popup.ask({
    title: '지원 학과가 정해지지 않았습니다',
    message: `입력값: ${dept ? `"${dept}"` : '(비어 있음)'}\n\n심사에는 학과명이 필요합니다. 학과 없이 "-"로 저장할까요?`,
    yes: '"-"로 저장',
    no: '학과 다시 입력',
    tone: 'caution',
  })
  return ok ? '-' : null
}
