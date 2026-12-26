// 관리자 현황판에서 쓰는 표시 규칙: 상태 색, 정원 판정, 지원 상태 배지, 단계별 안내문
import { roundLabel } from '../../../utils/principalTerm'

/** 차수 상태별 배지 색 (Tailwind) */
export const STATUS_TONE = {
  DRAFT: 'bg-amber-100 text-amber-700',
  taking: 'bg-green-100 text-green-700',
  review: 'bg-blue-100 text-blue-700',
  sealed: 'bg-purple-100 text-purple-700',
}
export const statusTone = (st) => STATUS_TONE[st] || STATUS_TONE.DRAFT

/** 이번 차수에 쓸 수 있는 정원 (이전 차수 확정분을 뺀 값이 있으면 그것) */
export const usableQuota = (track) => track.available_quota ?? track.unit_cap

/**
 * 모집단위 한 줄의 정원 상태
 * @param later 2차 이상(이전 차수 확정 인원이 빠지는 차수)인지
 * @returns {{ tone: 'full'|'empty'|'open'|'free', text: string }}
 */
export function seatState(track, later) {
  if (track.unit_cap == null) return { tone: 'free', text: '무제한' }
  const cap = later ? usableQuota(track) : track.unit_cap
  const n = track.applicants || 0
  if (later && cap === 0) return { tone: 'full', text: n > 0 ? `마감 (${n}명 초과)` : '마감 (이전 선발 확정)' }
  if (n >= cap) return { tone: 'full', text: '마감' }
  if (n === 0) return { tone: 'empty', text: later ? `미지원 (${cap}자리 남음)` : '미지원' }
  return { tone: 'open', text: `${cap - n}자리 남음` }
}

/**
 * 학생 한 건 지원의 진행 상태 배지
 * @param ctx { multi: 여러 차수 운영인지, finalized: 지금 보는 차수가 최종 마감인지 }
 */
export function applicationBadge(app, { multi, finalized }) {
  const tag = (id, word, fallback) => (multi && id ? `${roundLabel(id)} ${word}` : fallback)
  const rid = app.round || app.round_id
  if (app.abandoned) return { cls: 'bg-red-50 text-red-600 border-red-200', text: tag(app.abandoned_round || rid, '포기', '포기됨') }
  if (app.excluded) return { cls: 'bg-amber-50 text-amber-700 border-amber-200', text: `${tag(rid, '미선발', '미선발')} (${app.exclude_note || '제외'})` }
  if (app.recommended) return { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', text: tag(app.recommended_round || rid, '선발(추천확정)', '추천 확정') }
  if (finalized) return { cls: 'bg-slate-100 text-slate-400 border-slate-200', text: tag(rid, '미선발', '미선발') }
  return { cls: 'bg-blue-50 text-blue-600 border-blue-100', text: '접수 완료' }
}

/** 지금 단계에 맞는 도움말 (GuideFold 에 그대로 넘긴다) */
export function stageGuide(round, status, everRan) {
  if (!round && !everRan) {
    return {
      key: 'desk-setup',
      title: '도움말 — 첫 준비',
      intro: '진행 중인 추천 선발이 아직 없습니다. 기초 정보부터 입력하세요.',
      items: [
        '왼쪽 메뉴의 [학교 설정] → [학생 관리](명단·석차연명부) → [대학 설정] 순서로 준비합니다. 순위 비교 방식은 [추천 순위 규칙]에 있습니다.',
        '다 갖췄다면 [학교장 추천 선발]의 "+ 추천 선발 추가"로 담임교사 입력을 시작합니다.',
        '자세한 사용법은 왼쪽 아래 [매뉴얼]에 있습니다.',
      ],
    }
  }
  if (!round) {
    return {
      key: 'desk-between-rounds',
      title: '도움말 — 진행 중인 추천 선발 없음',
      intro: '지난 추천 선발은 모두 끝났고 지금 열린 차수는 없습니다.',
      items: [
        '자리가 남아 한 번 더 뽑아야 하면 [학교장 추천 선발]에서 다음 차수를 만드세요.',
        '지난 결과는 [학교장 추천 선발]에서 차수를 골라 다시 보거나 내려받을 수 있습니다.',
      ],
    }
  }
  const byStatus = {
    taking: {
      title: '도움말 — 담임교사 입력 기간',
      intro: '담임교사들이 지원자를 등록하고 있습니다.',
      items: [
        '"학급별 지원자 현황"에서 빨간 줄은 아직 한 명도 등록하지 않은 학급입니다.',
        '담임교사에게 이 사이트 주소를 알려 주면 각자 로그인해 입력합니다.',
        '입력이 다 끝나면 [학교장 추천 선발]에서 [접수 종료]를 누르세요.',
      ],
    },
    review: {
      title: '도움말 — 접수를 닫고 추천을 확정하는 단계',
      intro: '담임교사 입력이 끝났습니다. 관리자가 추천자를 확정할 차례입니다.',
      items: [
        '[학교장 추천 선발] → 이 차수의 [지원 현황 · 추천 확정]에서 [순위대로 모두 확정]을 누르거나 학생마다 [추천 확정]을 누르세요.',
        '확정이 끝나면 [최종 마감]으로 결과를 담임교사에게 공개합니다.',
        '담임교사 입력을 다시 받으려면 [다시 열기]를 누르세요.',
      ],
    },
    sealed: {
      title: '도움말 — 최종 마감',
      intro: '이 차수의 선발과 추천 확정이 모두 끝났습니다.',
      items: [
        '결과는 [학교장 추천 선발] 또는 [결과 보고서]에서 보고 출력합니다.',
        '다음 차수를 열거나 설정을 바꾸려면 [학교장 추천 선발]로 가세요.',
      ],
    },
    DRAFT: {
      title: '도움말 — 접수 시작 전',
      intro: '접수 시작일을 기다리는 중입니다.',
      items: [
        '시작일이 되면 지원자 접수가 자동으로 열립니다.',
        '일정 변경이나 조기 시작은 [학교장 추천 선발]에서 합니다.',
      ],
    },
  }
  const st = byStatus[status] ? status : 'review'
  return { key: `overview-${st.toLowerCase()}`, ...byStatus[st] }
}
