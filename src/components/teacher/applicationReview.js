// 담임이 지원서 하나를 열어 볼 때의 상태·문구 규칙 (화면 없이 시험할 수 있게 따로 둔다)
import { roundLabel } from '../../utils/principalTerm.js'
import { hasAbandonRequest } from '../../utils/abandonDoc.js'

const isRecommended = (a) => !!(a.recommended || a.is_recommended)
const isExcluded = (a) => !!(a.excluded || a.is_excluded)
const appliedPre = (a) => a.round_id === 0 || a.round === 0

/** 지금 상태: abandoned / requested / excluded / recommended / waiting */
export function reviewState(app) {
  if (app.abandoned) return 'abandoned'
  if (hasAbandonRequest(app)) return 'requested'
  if (isExcluded(app)) return 'excluded'
  if (isRecommended(app)) return 'recommended'
  return 'waiting'
}

/** 지원 차수 칸 */
export const appliedRoundText = (app) =>
  (appliedPre(app) ? '사전 접수' : `${roundLabel(app.round_id || app.round || 1)} 접수 지원`)

/** 성적 칸: 석차등급, 대학 환산점수가 따로 있으면 함께 */
export function scoreText(app) {
  const gpa = app.gpa_overall != null ? `${app.gpa_overall}등급` : '석차등급 미산출'
  const calc = app.univ_calc_score != null ? app.univ_calc_score : app.manual_score
  return calc != null && calc !== '' && Number(calc) !== Number(app.gpa_overall) ? `${gpa} (대학환산: ${calc}점)` : gpa
}

const quotaText = (app) => (app.quota_limit ? `${app.quota_limit}명` : '제한없음')
const rank = (app) => app.college_place || 1

/** 상태 상자 문구 { title, body } */
export function stateMessage(app) {
  const s = reviewState(app)
  if (s === 'abandoned') {
    const pre = app.abandoned_round === 0 || appliedPre(app)
    const when = pre ? '사전 포기' : `${roundLabel(app.abandoned_round || app.round_id || app.round)} 포기`
    return { title: '추천 포기 완료', body: `학생·학부모의 추천 포기원이 제출되어 이 지원은 끝났습니다. (${when})` }
  }
  if (s === 'requested') {
    const when = appliedPre(app) ? '사전 신청' : `${roundLabel(app.round_id || app.round)} 신청`
    return { title: '추천 포기 신청 대기', body: `학생이 포기원을 작성·서명해 제출했습니다. 관리자의 승인을 기다리는 중입니다. (${when})` }
  }
  if (s === 'excluded') {
    const when = appliedPre(app) ? '사전 미선발' : `${roundLabel(app.round_id || app.round)} 미선발`
    return { title: '추천 보류', body: `전체 학급 순위 ${rank(app)}위로 대학 추천 인원(${quotaText(app)})을 넘어 보류되었습니다. (${when})` }
  }
  if (s === 'recommended') {
    const pre = app.recommended_round === 0 || appliedPre(app)
    const when = pre ? '사전' : roundLabel(app.recommended_round || app.round_id || app.round)
    return { title: '추천 대상', body: `전체 학급 순위 ${rank(app)}위로 ${when} 추천 대상(정원 ${quotaText(app)})으로 정해졌습니다.` }
  }
  return { title: '추천 대기', body: `추천 선택을 기다리는 중입니다 (전체 학급 순위 ${rank(app)}위 / 정원 ${quotaText(app)}).` }
}

/** 어느 단추가 눌린 모양인지 */
export const choiceOf = (app) => {
  if (isExcluded(app)) return null
  return isRecommended(app) ? 'recommend' : 'wait'
}

/** 보일 판: 추천 선택 / 포기 처리 / 지원 삭제 */
export function panelsFor(app) {
  const s = reviewState(app)
  const open = s !== 'abandoned' && s !== 'requested'
  return {
    choose: open,
    abandon: open && isRecommended(app),
    remove: !isRecommended(app) && !app.abandoned,
  }
}
