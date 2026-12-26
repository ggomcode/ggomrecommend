// 담임 '추천 결과' 화면의 묶음·상태 규칙 (화면 없이 시험할 수 있게 따로 둔다)

import { hasAbandonRequest, abandonDocUrl } from '../../utils/abandonDoc.js'

export { hasAbandonRequest, abandonDocUrl }

const tieKey = (r) => `${r.student_id}-${r.track_id}-${r.round_id}`

/** 같은 모집단위·차수에서 순위가 같은 지원들의 열쇠 모음 */
export function findTies(results) {
  const byPlace = new Map()
  for (const r of results) {
    if (r.ranking == null) continue
    const k = `${r.track_id}-${r.round_id}-${r.ranking}`
    byPlace.set(k, (byPlace.get(k) || 0) + 1)
  }
  const tied = new Set()
  for (const r of results) {
    if (r.ranking != null && byPlace.get(`${r.track_id}-${r.round_id}-${r.ranking}`) > 1) tied.add(tieKey(r))
  }
  return tied
}
export const isTied = (tied, r) => tied.has(tieKey(r))

/**
 * 차수 → 학생 → 지원 목록
 * @param byCode 졸업생 화면이면 학번순, 아니면 번호순 (번호 없으면 뒤로)
 * @returns { [roundId]: [{ student_id, name, student_code, seq_no, results: [] }] }
 */
export function groupByRoundAndStudent(results, byCode) {
  const rounds = new Map()
  for (const r of results) {
    if (!rounds.has(r.round_id)) rounds.set(r.round_id, new Map())
    const students = rounds.get(r.round_id)
    if (!students.has(r.student_id)) {
      students.set(r.student_id, { student_id: r.student_id, name: r.name, student_code: r.student_code, seq_no: r.seq_no, results: [] })
    }
    students.get(r.student_id).results.push(r)
  }
  const order = byCode
    ? (a, b) => (a.student_code || '').localeCompare(b.student_code || '')
    : (a, b) => (a.seq_no ?? 999) - (b.seq_no ?? 999)
  const out = {}
  for (const [id, students] of rounds) out[id] = [...students.values()].sort(order)
  return out
}

/**
 * 지원 한 건의 상태·색·할 수 있는 일
 * tone: abandoned | requested | picked | tie | missed | plain
 * action: print(포기원 인쇄) | approve(포기 승인) | abandon(추천 포기) | null
 */
export function resultState(r, roundStatus, tied) {
  const done = roundStatus === 'sealed'
  const requested = hasAbandonRequest(r)
  let tone = 'plain'
  if (r.abandoned) tone = 'abandoned'
  else if (requested) tone = 'requested'
  else if (r.recommended) tone = 'picked'
  else if (tied) tone = 'tie'
  else if (done) tone = 'missed'

  let label = '접수 완료'
  if (r.abandoned) label = '포기됨'
  else if (requested) label = '포기 신청중'
  else if (r.recommended) label = '추천 확정'
  else if (done) label = '미선발'

  let action = null
  if (r.abandoned) action = 'print'
  else if (requested) action = 'approve'
  else if (r.recommended) action = 'abandon'

  return { tone, label, action }
}
