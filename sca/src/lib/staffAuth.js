import { supabase } from './supabase'

// ────────────────────────────────────────────────────────────────
// 교사/관리자 로그인 - ggomsuite 계정과 통합
//  · ggomsuite 와 같은 Supabase 로그인 세션을 공유하므로, ggomsuite 에서 로그인한 교사는
//    꼼스카에 자동으로 들어옵니다. (반대로 꼼스카에서 로그인해도 ggomsuite 에 로그인됩니다)
//  · 권한(admin/teacher)은 ggomsuite 의 public.profiles 를 기준으로 판단하고,
//    꼼스카용 sca.profiles 행은 자동으로 만들어/갱신합니다.
// ────────────────────────────────────────────────────────────────

const EMAIL_DOMAIN = 'ggomrecommend.ggomcode'   // ggomsuite 와 동일
const SHARED_TEACHER_EMAIL = `teacher@${EMAIL_DOMAIN}`
const STAFF_ROLES = ['admin', 'teacher']

/** 현재 공유 세션이 교사/관리자이면 꼼스카 사용자 객체를 반환, 아니면 null */
export async function resolveStaffFromSession() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) return null
  return syncStaffProfile(session.user)
}

/** ggomsuite 교사/관리자 아이디·비밀번호로 로그인 (ggomsuite 로그인 규칙과 동일) */
export async function loginStaff(rawId, password) {
  const id = String(rawId || '').trim()
  if (!id) throw new Error('아이디를 입력해 주세요.')
  const email = id.includes('@') ? id : `${id}@${EMAIL_DOMAIN}`

  let { data, error } = await supabase.auth.signInWithPassword({ email, password })

  // ggomsuite 와 동일: 개별 아이디 실패 시 통합 교사 계정으로 재시도
  if (error && email !== SHARED_TEACHER_EMAIL) {
    const retry = await supabase.auth.signInWithPassword({ email: SHARED_TEACHER_EMAIL, password })
    if (!retry.error && retry.data?.session) {
      data = retry.data
      error = null
    }
  }
  if (error || !data?.user) throw new Error('아이디 또는 비밀번호가 일치하지 않습니다.')

  const staff = await syncStaffProfile(data.user, id)
  if (!staff) {
    await supabase.auth.signOut({ scope: 'local' })
    throw new Error('교사 또는 관리자 계정이 아닙니다.')
  }
  return staff
}

/** 교사/관리자 로그아웃 (같은 브라우저의 ggomsuite 로그인도 함께 해제됩니다) */
export async function logoutStaff() {
  try {
    // 이미 로그아웃된 상태면 서버에 요청하지 않음 (불필요한 403 콘솔 오류 방지)
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    // 서버에서 이미 끝난 로그인이면 403 이 나올 수 있으나, 이 경우에도 브라우저의 로그인 정보는 지워집니다.
    await supabase.auth.signOut({ scope: 'local' })
  } catch (e) { /* 이미 로그아웃된 경우 무시 */ }
}

async function syncStaffProfile(user, typedId) {
  // 1) ggomsuite 권한 확인
  const { data: ggomProfile } = await supabase
    .schema('public')
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  const meta = user.user_metadata || {}
  const role = ggomProfile?.role || meta.role
  if (!STAFF_ROLES.includes(role)) return null

  // 2) 표시 이름: ggomsuite 가 로그인 시 저장해 둔 교사명 → 메타데이터 → 기본값
  let cachedName = ''
  try { cachedName = (localStorage.getItem('pcm_teacher_name') || '').trim() } catch (e) { /* ignore */ }
  const fullName = role === 'admin'
    ? '관리자'
    : (cachedName || meta.name || (typedId && !typedId.includes('@') ? typedId : '') || '교사')

  const username = (user.email || user.id).split('@')[0]
  const profile = { id: user.id, username, full_name: fullName, role, updated_at: new Date().toISOString() }

  // 3) 꼼스카 프로필 생성/갱신 (감독 배정, 대리 예약 등에서 참조)
  const { data: saved, error } = await supabase
    .from('profiles')
    .upsert(profile, { onConflict: 'id' })
    .select()
    .maybeSingle()
  if (error) console.warn('[staffAuth] sca.profiles 갱신 실패:', error.message)

  return { ...(saved || profile), full_name: fullName }
}
