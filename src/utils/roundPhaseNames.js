// 추천 선발 차수 상태의 화면 이름 — 관리자·담임·매뉴얼이 모두 이 이름을 쓴다.
// (바꾸면 public/sections 의 매뉴얼 문구도 함께 고쳐야 한다)

export const PHASE_NAMES = Object.freeze({
  DRAFT: '접수 전',
  taking: '접수 진행중',
  review: '심사 진행중',
  sealed: '최종 마감',
})

/** 모르는 상태값은 그대로 보여 준다 — 빈칸이 되면 원인을 찾기 어렵다 */
export const phaseName = (status) => PHASE_NAMES[status] ?? status
