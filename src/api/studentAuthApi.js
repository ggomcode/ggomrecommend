// 학생 로그인·내 정보·회원가입 (서버 확인) — 서버: scratch/kcue_supabase_phase24_enrolled_students_lockdown.sql
//  · 학생 명단(enrolled_students)은 교사·관리자만 직접 읽고 씀. 학생 화면은 이 함수들로만 접근
import { supabase } from '../utils/supabaseClient'

const TOKEN_KEY = 'pcm_token'

/** 지금 저장된 학생 세션 토큰 (학생으로 로그인한 경우만) */
export function getStudentToken() {
  try {
    if (localStorage.getItem('pcm_role') !== 'student') return null
    const t = localStorage.getItem(TOKEN_KEY)
    return t && /^[0-9a-f]{64}$/.test(t) ? t : null
  } catch (e) {
    return null
  }
}

/** 교사·관리자로 로그인했는가 (Supabase 로그인 세션이 있는가) */
export async function hasStaffSession() {
  if (!supabase) return false
  try {
    const { data } = await supabase.auth.getSession()
    return !!data?.session
  } catch (e) {
    return false
  }
}

function friendly(error) {
  const msg = String(error?.message || error || '')
  if (/Could not find the function|schema cache/.test(msg)) return new Error('서버 설정이 아직 끝나지 않았습니다. 선생님께 알려 주세요. (24단계 SQL)')
  const map = {
    NEED_CODE: '학번을 입력해 주세요.',
    NEED_PHONE: '비밀번호(전화번호)를 입력해 주세요.',
    LOCKED: '여러 번 틀려 잠시 로그인이 막혔습니다. 15분 뒤에 다시 시도해 주세요.',
    NOT_FOUND: '등록된 학생 정보를 찾을 수 없습니다. 학번을 확인해 주세요.',
    PENDING: '관리자의 회원가입 승인을 대기 중입니다.',
    BAD_CREDENTIALS: '학번 또는 비밀번호(전화번호)가 올바르지 않습니다.',
    BAD_PHONE: '전화번호(010...) 10~11자리를 정확히 입력해 주세요.',
    BAD_REG_CODE: '가입코드가 올바르지 않습니다. 다시 확인해 주세요.',
    NEED_NAME: '이름을 입력해 주세요.',
    BAD_CODE: '학번은 3학년 5자리 숫자여야 합니다 (예: 30105).',
    BAD_SEQ: '학번의 출석 번호가 올바르지 않습니다.',
    NAME_MISMATCH: '입력하신 학번과 성명이 기존 등록된 학생 정보와 일치하지 않습니다.\n학번과 성명을 오타 없이 정확하게 입력해 주세요.',
    NAME_UNVERIFIABLE: '이 학번은 이름 확인 정보가 없어 직접 수정할 수 없습니다. 담임 선생님께 문의해 주세요.',
    NOT_IN_ROSTER: '입력한 학번은 등록된 재학생 명렬표에 없습니다.\n학번을 정확히 확인해 주세요.',
  }
  if (map[msg]) return new Error(map[msg])
  if (msg.startsWith('BAD_CLASS:')) return new Error(`학번의 반 번호가 존재하지 않습니다. (1반 ~ ${msg.split(':')[1]}반 범위로 입력해 주세요)`)
  if (msg.startsWith('REJECTED:')) {
    const reason = msg.slice('REJECTED:'.length)
    const e = new Error(`회원가입 신청이 반려되었습니다.${reason ? ` (반려 사유: ${reason})` : ''}\n'학생 회원가입 신청'에서 가입 정보를 수정하여 다시 제출해 주세요.`)
    e.isRejected = true
    e.rejectionReason = reason
    return e
  }
  return new Error(msg || '서버 오류가 발생했습니다.')
}

async function rpc(name, params) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw friendly(error)
  return data
}

/** 학생 로그인 → { token, student } */
export const studentLogin = (code, phone, isEnrolled = true) =>
  rpc('app_student_login', { p_code: String(code || '').trim(), p_phone: String(phone || ''), p_is_enrolled: isEnrolled })

/** 토큰 → 내 정보 (만료·무효면 null) */
export const studentMe = (token) => rpc('app_student_me', { p_token: token })

export async function studentLogout(token) {
  if (!token) return
  try { await rpc('app_student_logout', { p_token: token }) } catch (e) { /* 무시 */ }
}

/** 회원가입·정보 수정 → { isAutoApproved, student_code } */
export const studentSignup = (payload) => rpc('app_student_signup', { p: payload })

/** 학번 → 학생 id (이름·연락처는 받지 않음) */
export const studentIdByCode = (code) => rpc('app_student_id_by_code', { p_code: String(code || '').trim() })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** id 또는 학번 → 학생 id */
export async function resolveStudentId(idOrCode) {
  const v = String(idOrCode || '').trim()
  if (!v) return null
  if (UUID_RE.test(v)) return v
  try { return (await studentIdByCode(v)) || null } catch (e) { return null }
}
