/**
 * 대입 합불 입력 (kcue_result) API
 * - 모든 데이터는 Supabase 서버 함수(RPC)로만 주고받는다. 테이블 직접 접근 없음.
 * - 학생: 학번 + 전화번호 전체로 서버 인증 → 세션 토큰(12시간, sessionStorage)으로 호출
 * - 교사/관리자: Supabase 로그인 세션 + 서버의 허용 목록(kcue_private.staff)
 */
import { supabase } from '../utils/supabaseClient'

const SESSION_KEY = 'ggs_kcue_result_session'

// ── 합불 항목 정의 ─────────────────────────────────────────────
export const RESULT_FIELDS = [
  { key: 'stage1', label: '1단계' },
  { key: 'final', label: '최종' },
  { key: 'fail_reason', label: '불합격 사유' },
  { key: 'wait_type', label: '최초 후보순위' },
  { key: 'wait_rank', label: '후보 번호' },
  { key: 'register', label: '등록' }
]

export const SOURCE_LABELS = {
  student: '학생 본인',
  staff: '선생님',
  sheet_susi: '담임(대교협 입력)',
  sheet_transfer: '관리자(전송 시트)'
}

export function emptyResult() {
  return { stage1: '', final: '', fail_reason: '', wait_type: '', wait_rank: '', register: '' }
}

/** effective {field:{v,src,by,at}} → {field: value} */
export function effectiveToValues(eff) {
  const out = emptyResult()
  if (!eff) return out
  // 묶음별 최신 입력 선택(빈칸으로 덮어쓰지 않기 등)은 서버 effective_values 가 이미 처리함
  for (const f of RESULT_FIELDS) {
    const v = eff[f.key]?.v
    if (v != null) out[f.key] = String(v)
  }
  return out
}

const tms = e => (e?.at ? new Date(e.at).getTime() : 0)

/**
 * 최신 입력 기준 결과 판정 → { label, tone }  (tone: pass | wait | fail | none | pending)
 *  합격 / 충원합격 / 불합격(1단계 불합격·미응시 포함) / 발표 전
 */
export function resultStatus(eff) {
  const v = effectiveToValues(eff)
  // 1단계 불합격은 '최종' 입력이 그보다 나중일 때(정정)는 무시
  const finalNewer = v.final !== '' && tms(eff?.final) > tms(eff?.stage1)
  if (!finalNewer && (v.stage1 === '불합격' || v.fail_reason === '1단계 불합격')) return { label: '1단계 불합격', tone: 'fail' }
  if (v.final === '불합격') return { label: v.fail_reason === '미응시' ? '불합격 (미응시)' : '불합격', tone: 'fail' }
  if (v.final === '충원합격') return { label: '충원합격', tone: 'pass' }
  if (v.final === '합격') return { label: '합격', tone: 'pass' }
  if (v.stage1 === '합격') return { label: '1단계 합격 · 최종 발표 전', tone: 'wait' }
  return { label: '발표 전', tone: 'wait' }
}

/** 카드용 보조 요약 (판정과 중복되는 항목 제외): "후보 12번 · 등록" */
export function summarizeExtra(v) {
  if (!v) return ''
  const parts = []
  if (v.wait_type === '직접입력' && v.wait_rank) parts.push(`최초 후보 ${v.wait_rank}번`)
  else if (v.wait_type === '후보순위없음') parts.push('후보순위 없음')
  if (v.register === 'Y') parts.push('등록')
  return parts.join(' · ')
}

/** 입력된 값이 하나라도 있는지 */
export function hasEntered(eff) {
  if (!eff) return false
  return RESULT_FIELDS.some(f => String(eff[f.key]?.v || '') !== '')
}

/** 가장 최근 입력(항목 중 가장 늦은 시각) */
export function latestEntry(eff) {
  let best = null
  if (!eff) return null
  for (const f of RESULT_FIELDS) {
    const e = eff[f.key]
    if (!e || !e.at || String(e.v || '') === '') continue
    if (!best || new Date(e.at) > new Date(best.at)) best = e
  }
  return best
}

export function formatDateTime(at) {
  if (!at) return ''
  const d = new Date(at)
  if (isNaN(d.getTime())) return ''
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 결과 한 줄 요약: "최종 충원합격 · 후보 12번 · 등록" */
export function summarizeValues(v) {
  if (!v) return ''
  const parts = []
  if (v.stage1) parts.push(`1단계 ${v.stage1}`)
  if (v.final) parts.push(`최종 ${v.final}`)
  if (v.fail_reason && v.final === '불합격' && v.fail_reason !== '불합격') parts.push(v.fail_reason)
  if (v.wait_type === '직접입력' && v.wait_rank) parts.push(`후보 ${v.wait_rank}번`)
  else if (v.wait_type === '후보순위없음') parts.push('후보순위 없음')
  if (v.register === 'Y') parts.push('등록')
  return parts.join(' · ')
}

/** 지원 건 한 줄 표시 */
export function appLabel(app) {
  const segs = [app.univ]
  if (app.track) segs.push(app.track)
  if (app.dept && app.dept !== app.track) segs.push(app.dept)
  let s = segs.filter(Boolean).join(' · ')
  if (app.exam_no) s += ` [수험번호 ${app.exam_no}]`
  if (app.origin === 'susi_only') s += ' (담임 입력 · 전송기록 없음)'
  return s
}

function rpcError(error) {
  const msg = String(error?.message || error || '')
  if (msg === 'forbidden') {
    const e = new Error('합불 입력 권한이 없는 계정입니다. 관리자에게 등록을 요청하세요.')
    e.forbidden = true
    return e
  }
  const e = new Error(msg || '서버 오류가 발생했습니다.')
  if (msg.includes('세션이 만료')) e.sessionExpired = true
  return e
}

async function rpc(name, params) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw rpcError(error)
  return data
}

// ── 학생 세션 ─────────────────────────────────────────────────
export function getStudentSession(studentCode) {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')
    if (!s || !s.token || !s.expires_at) return null
    if (studentCode && s.student_code !== String(studentCode)) return null
    if (new Date(s.expires_at).getTime() <= Date.now() + 60000) return null
    return s
  } catch (e) {
    return null
  }
}

export function clearStudentSession() {
  try { sessionStorage.removeItem(SESSION_KEY) } catch (e) {}
}

// ── 본인 확인 (처음: 연락처 + 지원 대학 퀴즈 + 점 패턴 설정 / 이후: 점 패턴) ──
const DEVICE_KEY = 'ggs_kcue_device_key'

// 기기 키는 브라우저 저장소와 쿠키 두 곳에 보관 (아이폰 카카오톡 등은 저장소를 지울 때가 있어, 남아 있는 쪽에서 되살림)
const KEY_RE = /^[0-9a-f]{64}$/
function readKeyCookie() {
  try {
    const m = document.cookie.match(new RegExp('(?:^|; )' + DEVICE_KEY + '=([0-9a-f]{64})'))
    return m ? m[1] : null
  } catch (e) { return null }
}
function writeKeyCookie(k) {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${DEVICE_KEY}=${k}; Max-Age=34560000; Path=/; SameSite=Lax${secure}`   // 400일
  } catch (e) { /* 무시 */ }
}

/** 이 브라우저의 기기 키 (없으면 새로 만듦: 무작위 256비트). 서버에는 해시만 저장됨 */
export function getDeviceKey() {
  try {
    let k = null
    try { k = localStorage.getItem(DEVICE_KEY) } catch (e) { /* 저장소를 못 쓰는 브라우저 */ }
    if (!(k && KEY_RE.test(k))) k = readKeyCookie()
    if (!(k && KEY_RE.test(k))) {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      k = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    }
    try { localStorage.setItem(DEVICE_KEY, k) } catch (e) { /* 저장소를 못 쓰면 쿠키만 */ }
    if (readKeyCookie() !== k) writeKeyCookie(k)
    return k
  } catch (e) {
    // 저장소를 쓸 수 없는 브라우저(시크릿 모드 등): 이번 접속에만 쓰는 임시 키
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
}

function saveSession(data) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(data)) } catch (e) {}
}

/** { state: 'enroll' | 'pattern' | 'new_device' } 또는 { error, message } */
export async function studentAuthState(studentCode, name = '') {
  return rpc('kcue_student_auth_state', {
    p_student_code: String(studentCode || '').trim(),
    p_device: getDeviceKey(),
    ...(name ? { p_name: String(name).trim() } : {})
  })
}

/** 연락처 확인 후 퀴즈 받기 → { quiz_id, questions:[{univ, options}] } 또는 { error, message } */
export async function studentEnrollBegin(studentCode, phone, name = '') {
  return rpc('kcue_student_enroll_begin', {
    p_student_code: String(studentCode || '').trim(),
    p_phone: String(phone || ''),
    ...(name ? { p_name: String(name).trim() } : {})
  })
}

/** 퀴즈 정답 확인: 맞으면 { ok: true }, 틀리면 { error, message } (그 시도는 서버에서 끝남) */
export async function studentQuizCheck(quizId, answers) {
  return rpc('kcue_student_quiz_check', { p_quiz_id: quizId, p_answers: answers })
}

/** 퀴즈를 통과한 뒤 새 패턴 저장. 성공 시 세션 저장 후 { ok: true } */
export async function studentEnrollFinish(quizId, answers, pattern) {
  const data = await rpc('kcue_student_enroll_finish', {
    p_quiz_id: quizId,
    p_answers: answers,
    p_pattern: String(pattern || ''),
    p_device: getDeviceKey()
  })
  if (data?.error) return { ok: false, error: data.error, message: data.message, kind: data.kind }
  saveSession(data)
  return { ok: true }
}

/** 로그인 1단계: 전화번호 확인. 맞으면 { ok: true }, 틀리면 { error, message } */
export async function studentPhoneCheck(studentCode, phone) {
  return rpc('kcue_student_phone_check', {
    p_student_code: String(studentCode || '').trim(),
    p_phone: String(phone || '')
  })
}

/** 학번 + 전화번호 + 패턴으로 로그인. 성공 시 세션 저장 후 { ok: true } */
export async function studentPatternLogin(studentCode, pattern, phone, name = '') {
  const data = await rpc('kcue_student_pattern_login', {
    p_student_code: String(studentCode || '').trim(),
    p_pattern: String(pattern || ''),
    p_device: getDeviceKey(),
    p_phone: String(phone || ''),
    ...(name ? { p_name: String(name).trim() } : {})
  })
  if (data?.error) return { ok: false, error: data.error, message: data.message, kind: data.kind }
  saveSession(data)
  return { ok: true }
}

export async function studentLogout() {
  const s = getStudentSession()
  clearStudentSession()
  if (s?.token) {
    try { await rpc('kcue_student_logout', { p_token: s.token }) } catch (e) {}
  }
}

function requireToken() {
  const s = getStudentSession()
  if (!s) {
    const e = new Error('세션이 만료되었습니다. 다시 본인 확인을 해 주세요.')
    e.sessionExpired = true
    throw e
  }
  return s.token
}

export async function studentFetchApps() {
  return rpc('kcue_student_apps', { p_token: requireToken() })
}

/** 수능최저 참고 자료 (내 지원 건별 최저 기준 + 내 모의고사·수능 행) — 서버 함수가 없으면 null */
export async function studentMinCheck() {
  try { return await rpc('kcue_student_min_check', { p_token: requireToken() }) } catch (e) { return null }
}

export async function studentConfirmMatch(appKey, sig) {
  return rpc('kcue_student_confirm_match', { p_token: requireToken(), p_app_key: appKey, p_sig: sig })
}

export async function studentSubmitResult(appKey, vals, confirm = false) {
  return rpc('kcue_student_submit_result', {
    p_token: requireToken(), p_app_key: appKey, p_vals: vals, p_confirm: !!confirm
  })
}

// ── 교사/관리자 ───────────────────────────────────────────────
export async function staffIsAllowed() {
  try {
    return !!(await rpc('kcue_is_staff', {}))
  } catch (e) {
    return false
  }
}

/** 학급 목록: [{ student_type, class_no, grad_year, students }] */
export async function staffClasses() {
  return rpc('kcue_staff_classes', {})
}

/** 한 학급 학생 전원 (재학생: classNo / 졸업생: gradYear) */
export async function staffListStudents(studentType, classNo, gradYear) {
  return rpc('kcue_staff_list_students', {
    p_student_type: studentType,
    p_class_no: classNo ?? null,
    p_grad_year: gradYear ?? null
  })
}

export async function staffFindStudents(query) {
  return rpc('kcue_staff_find_students', { p_query: String(query || '').trim() })
}

export async function staffFetchApps(student) {
  return rpc('kcue_staff_student_apps', {
    p_student_type: student.student_type,
    p_student_code: student.student_code,
    p_name_hash: student.name_hash
  })
}

/**
 * 추가입력: 대교협 전송·담임 입력에 없는 지원(종이 원서 등) 직접 추가 (교사·관리자)
 * @param p {student_type, class_no, student_no, grad_year, hakbun, name, univ_name, track, dept}
 */
export async function staffManualAdd(p) {
  return rpc('kcue_staff_manual_add', { p })
}

/** 추가입력한 지원 지우기 (교사·관리자) */
export async function staffManualDelete(appKey) {
  return rpc('kcue_staff_manual_delete', { p_app_key: appKey })
}

/** 합불 결과 지우기 (교사·관리자) */
export async function staffClearResult(appKey) {
  return rpc('kcue_staff_clear_result', { p_app_key: appKey })
}

/** 대입 통계(학급별) '*' 표시용: 지원 건별 대교협 시트 값 + 화면 입력 여부 */
export async function staffResultMarks(year) {
  return rpc('kcue_staff_result_marks', { p_year: String(year) })
}

/** 지원 건과 떨어진 학생·교사 입력 목록 + 다시 붙일 후보 */
export async function staffOrphanResults(year) {
  return rpc('kcue_staff_orphan_results', { p_year: String(year) })
}

/** 떨어진 입력을 새 지원 건에 붙이기 */
export async function staffOrphanAttach(oldKey, newKey) {
  return rpc('kcue_staff_orphan_attach', { p_old_key: oldKey, p_new_key: newKey })
}

/** 수능최저 참고 자료 (교사용) — 서버 함수가 없으면 null */
export async function staffMinCheck(student) {
  try {
    return await rpc('kcue_staff_min_check', {
      p_student_type: student.student_type,
      p_student_code: student.student_code,
      p_name_hash: student.name_hash
    })
  } catch (e) { return null }
}

export async function staffSubmitResult(appKey, vals, confirm = false) {
  return rpc('kcue_staff_submit_result', { p_app_key: appKey, p_vals: vals, p_confirm: !!confirm })
}

export async function staffSetMatch(appKey, sig) {
  return rpc('kcue_staff_set_match', { p_app_key: appKey, p_sig: sig })
}

export async function staffReview() {
  return rpc('kcue_staff_review', {})
}

export async function staffRebuild() {
  return rpc('kcue_staff_rebuild', {})
}

// ── 학생 패턴 관리 (교사·관리자) ──
export async function staffStudentAuthList(query = '', type = '') {
  return rpc('kcue_staff_student_auth_list', { p_query: String(query || '').trim(), p_type: String(type || '') })
}

export async function staffStudentAuthReset(studentCode) {
  return rpc('kcue_staff_student_auth_reset', { p_student_code: String(studentCode || '').trim() })
}

/** 학생 한 명의 등록 브라우저 목록: [{ device_id, created_at, last_used_at, user_agent }] */
export async function staffStudentDevices(studentCode) {
  return rpc('kcue_staff_student_devices', { p_student_code: String(studentCode || '').trim() })
}

export async function staffStudentDeviceRemove(studentCode, deviceId) {
  return rpc('kcue_staff_student_device_remove', {
    p_student_code: String(studentCode || '').trim(),
    p_device_id: String(deviceId || '')
  })
}
