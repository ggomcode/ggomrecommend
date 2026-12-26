// 로그인 상태를 브라우저에 남기는 규칙.
// 저장 이름은 다른 화면·API 도 직접 읽으므로 바꾸지 않는다 (바꾸면 모두 로그아웃된다).

/**
 * kind
 *  text    빈 값이면 지운다
 *  number  null 이면 지운다, 읽을 때 Number()
 *  yes     늘 'true'/'false' 로 적는다 (없으면 기본값)
 */
export const SAVED_FIELDS = [
  { name: 'token', key: 'ggs_token', kind: 'text' },
  { name: 'userId', key: 'ggs_user_id', kind: 'text' },
  { name: 'role', key: 'ggs_role', kind: 'text' },
  { name: 'status', key: 'ggs_status', kind: 'text' },
  { name: 'grade', key: 'ggs_grade', kind: 'number' },
  { name: 'classNo', key: 'ggs_class_no', kind: 'number' },
  { name: 'teacherName', key: 'ggs_teacher_name', kind: 'text' },
  { name: 'studentCode', key: 'ggs_student_code', kind: 'text' },
  { name: 'studentName', key: 'ggs_student_name', kind: 'text' },
  { name: 'studentPhone', key: 'ggs_student_phone', kind: 'text' },
  { name: 'gpaOverall', key: 'ggs_gpa_overall', kind: 'text' },
  { name: 'phoneLast4', key: 'ggs_phone_last4', kind: 'text' },
  { name: 'seqNo', key: 'ggs_seq_no', kind: 'number' },
  { name: 'isEnrolled', key: 'ggs_is_enrolled', kind: 'yes', fallback: true },
  { name: 'gradYear', key: 'ggs_grad_year', kind: 'number' },
  { name: 'hasDisciplinary', key: 'ggs_has_disciplinary', kind: 'yes', fallback: false },
  { name: 'guestModule', key: 'ggs_guest_module', kind: 'text' },
]

export const GUEST_TICKET_KEY = 'ggs_guest_ticket'   // sessionStorage
export const LAST_ACTIVITY_KEY = 'ggs_last_activity'

/** 로그아웃 상태의 값 */
export const signedOutValues = () =>
  Object.fromEntries(SAVED_FIELDS.map((f) => [f.name, f.kind === 'yes' ? f.fallback : null]))

/** 저장된 값을 읽는다 */
export function readSaved(store) {
  const out = {}
  for (const f of SAVED_FIELDS) {
    const raw = store.getItem(f.key)
    if (f.kind === 'text') out[f.name] = raw || null
    else if (f.kind === 'number') out[f.name] = raw != null ? Number(raw) : null
    else out[f.name] = f.fallback ? raw == null || raw === 'true' : raw === 'true'
  }
  return out
}

/** 게스트 표(sessionStorage)를 읽는다. 기한이 지났거나 없으면 null */
export function readGuestTicket(session, now = Date.now()) {
  try {
    const ticket = JSON.parse(session.getItem(GUEST_TICKET_KEY) || 'null')
    return ticket && ticket.expiresAt && now < ticket.expiresAt ? ticket : null
  } catch {
    return null
  }
}

/** 지금 값을 저장한다. 게스트는 표가 살아 있을 때만 역할을 남긴다 */
export function writeSaved(store, values, { session, now = Date.now() } = {}) {
  for (const f of SAVED_FIELDS) {
    let v = values[f.name]
    if (f.name === 'role' && v === 'guest' && !readGuestTicket(session, now)) v = null
    if (f.kind === 'yes') store.setItem(f.key, v ? 'true' : 'false')
    else if (f.kind === 'number' ? v != null : v) store.setItem(f.key, v)
    else store.removeItem(f.key)
  }
  if (values.token) store.setItem(LAST_ACTIVITY_KEY, String(now))
}

/** 학생 줄에서 학년·반·번호. 학년이 비어 있으면 5자리 3학년 학번(3반번)에서 뽑는다 */
export function seatOfStudent(row, code) {
  const text = String(code || '')
  const seat = { grade: row.grade, classNo: row.class_no, seqNo: row.student_no || row.seq_no }
  if (seat.grade == null && text.length === 5 && text.startsWith('3')) {
    seat.grade = parseInt(text.slice(0, 1))
    seat.classNo = parseInt(text.slice(1, 3))
    seat.seqNo = parseInt(text.slice(3, 5))
  }
  return seat
}
