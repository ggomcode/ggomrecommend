// 로그인 상태 (관리자·교사는 Supabase Auth, 학생은 서버가 준 세션 토큰, 게스트는 임시 표)
import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '../utils/supabaseClient'
import { encryptText, decryptText, hashText } from '../utils/cryptoUtils'
import { studentLogin, studentMe, studentLogout, studentSignup } from '../api/studentAuthApi'
import {
  readSaved, writeSaved, signedOutValues, readGuestTicket, seatOfStudent,
  GUEST_TICKET_KEY, LAST_ACTIVITY_KEY,
} from './loginStorage.js'

const ACCOUNT_DOMAIN = 'ggomrecommend.ggomcode'
const SHARED_TEACHER = `teacher@${ACCOUNT_DOMAIN}`
const GUEST_NAME = '학교 관리자 (게스트)'
const STUDENT_TOKEN = /^[0-9a-f]{64}$/

// 로그아웃 뒤 로그인 화면으로 보낼 때 쓴다 (boot.js 에서 한 번 알려 준다)
let routerRef = null
export function bindLoginRouter(router) {
  routerRef = router
}

export const useLoginStore = defineStore('login', () => {
  // 브라우저에 남긴 값으로 시작 (값 이름은 loginStorage.js 의 표)
  const saved = readSaved(localStorage)
  const s = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, ref(v)]))
  const {
    token, userId, role, status, grade, classNo, teacherName,
    studentCode, studentName, studentPhone, gpaOverall, phoneLast4, seqNo, isEnrolled, gradYear, hasDisciplinary,
    guestModule,
  } = s

  /** null: 아직 확인 전 / false: Supabase 설정 없음(처음 설정 화면) / true: 준비됨 */
  const bootState = ref(null)

  const roleIs = (name) => computed(() => role.value === name)
  const isAdmin = roleIs('admin')
  const isTeacher = roleIs('teacher')
  const isStudent = roleIs('student')
  const isGuest = roleIs('guest')
  const isAuthenticated = computed(() => !!role.value || !!userId.value)
  const user = computed(() => (userId.value ? { id: userId.value } : null))

  const snapshot = () => Object.fromEntries(Object.entries(s).map(([k, r]) => [k, r.value]))
  const save = () => writeSaved(localStorage, snapshot(), { session: sessionStorage })
  const assign = (values) => { for (const [k, v] of Object.entries(values)) s[k].value = v }

  function signOutLocally() {
    assign(signedOutValues())
    localStorage.removeItem('ggs_guest_module')
    localStorage.removeItem(LAST_ACTIVITY_KEY)
    try { sessionStorage.removeItem(GUEST_TICKET_KEY) } catch { /* 사생활 보호 모드 */ }
    save()
  }

  /** 게스트 표가 살아 있으면 게스트로 되살린다 */
  function resumeGuest() {
    const ticket = readGuestTicket(sessionStorage)
    if (!ticket?.moduleId) return false
    guestModule.value = ticket.moduleId
    teacherName.value = GUEST_NAME
    return true
  }

  /** 앱을 열 때 한 번: 저장된 세션이 아직 유효한지 확인하고 상태를 맞춘다 */
  async function restoreSession() {
    if (bootState.value !== null) return
    if (!supabase) {
      bootState.value = false
      return
    }
    bootState.value = true
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        token.value = session.access_token
        await loadAccount(session.user.id)
      } else if (role.value === 'student' && studentCode.value) {
        // 학생은 Supabase 세션이 아니라 서버 세션 토큰으로 확인한다
        try { await loadAccount(userId.value) } catch (e) { console.warn('학생 세션 확인 실패:', e) }
      } else if (!(role.value === 'guest' && resumeGuest())) {
        signOutLocally()
      }
    } catch (e) {
      console.error('세션 확인 오류:', e)
      if (role.value !== 'student' && role.value !== 'guest') signOutLocally()
    }
  }

  /** Auth 로그인은 됐는데 profiles 줄이 없을 때: 가입 정보로 관리자·교사 프로필을 만들어 둔다 */
  async function repairStaffProfile(uid) {
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return null
      const meta = authUser.user_metadata || {}
      const email = authUser.email || ''
      let kind = meta.role
      if (!kind && (email.startsWith('admin') || email.includes('admin@'))) kind = 'admin'
      else if (!kind && (email.startsWith('teacher') || email.includes('teacher'))) kind = 'teacher'
      if (kind !== 'admin' && kind !== 'teacher') return null
      const profile = {
        id: uid,
        name: kind === 'admin' ? '관리자' : (meta.name || '교사'),
        phone_last4: meta.phone_last4 || '0000',
        role: kind,
        status: 'approved',
        is_enrolled: true,
        grade: meta.grade != null ? Number(meta.grade) : null,
        class_no: meta.class_no != null ? Number(meta.class_no) : null,
      }
      try {
        await supabase.from('profiles').upsert(profile, { onConflict: 'id' })
      } catch (e) {
        console.warn('프로필 복구 저장 경고:', e)
      }
      return profile
    } catch (e) {
      console.warn('프로필 복구 오류:', e)
      return null
    }
  }

  async function applyStaff(profile) {
    role.value = profile.role
    status.value = profile.status
    if (profile.role === 'admin') {
      assign({ grade: null, classNo: null, teacherName: '관리자' })
    } else {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      const meta = authUser?.user_metadata || {}
      grade.value = meta.grade != null ? Number(meta.grade) : null
      classNo.value = meta.class_no != null ? Number(meta.class_no) : null
      teacherName.value = profile.name === '관리자' ? '관리자' : await decryptText(profile.name)
    }
  }

  async function applyStudent(row, code, { phone = null } = {}) {
    const seat = seatOfStudent(row, code)
    assign({
      role: 'student',
      grade: seat.grade,
      classNo: seat.classNo,
      seqNo: seat.seqNo,
      studentCode: code,
      studentName: await decryptText(row.name),
      isEnrolled: row.is_enrolled !== false,
      gradYear: row.grad_year,
      hasDisciplinary: row.has_disciplinary || false,
    })
    if (row.gpa_overall != null) gpaOverall.value = String(row.gpa_overall)
    if (phone) {
      status.value = row.status
      studentPhone.value = phone
      phoneLast4.value = phone.slice(-4)
    } else {
      status.value = row.status || 'approved'
      phoneLast4.value = '****'
    }
  }

  /** 계정 정보를 읽어 상태에 반영 (관리자·교사 → profiles, 학생 → 서버 세션) */
  async function loadAccount(uid) {
    if (!supabase) return
    if (uid) userId.value = uid

    let profile = null
    if (uid) {
      const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
      profile = data || await repairStaffProfile(uid)
    }

    if (profile && (profile.role === 'admin' || profile.role === 'teacher')) {
      await applyStaff(profile)
      save()
      return
    }

    if (role.value === 'student') {
      // 학생 명단은 교사·관리자만 직접 읽는다. 학생 정보는 서버가 확인한 세션 토큰으로만 받는다
      if (!(token.value && STUDENT_TOKEN.test(String(token.value)))) {
        signOutLocally()
        return
      }
      const me = await studentMe(token.value)   // 네트워크 오류는 그대로 던진다 (로그아웃시키지 않음)
      if (!me) {
        signOutLocally()   // 세션 만료·무효 → 다시 로그인
        return
      }
      await applyStudent(me, me.student_code)
      save()
      return
    }

    if (profile) {
      role.value = profile.role
      status.value = profile.status
      if (profile.role === 'student') {
        assign({
          studentCode: profile.student_code,
          studentName: profile.name,
          phoneLast4: profile.phone_last4,
          isEnrolled: profile.is_enrolled,
          gradYear: profile.grad_year,
          hasDisciplinary: profile.has_disciplinary,
        })
      }
      save()
      return
    }

    throw new Error('사용자 프로필을 찾을 수 없습니다.')
  }

  /** 학교 관리자 비밀 접속 (임시 게스트, 기본 24시간) */
  function loginAsGuest(moduleId = 'stat', ticketData = null) {
    signOutLocally()
    assign({ role: 'guest', guestModule: moduleId, teacherName: GUEST_NAME, status: 'approved', userId: `guest_${moduleId}`, isEnrolled: false })
    const ticket = {
      moduleId,
      token: ticketData?.token || '',
      expiresAt: ticketData?.expiresAt || (Date.now() + 24 * 60 * 60 * 1000),
    }
    try { sessionStorage.setItem(GUEST_TICKET_KEY, JSON.stringify(ticket)) } catch { /* 사생활 보호 모드 */ }
    save()
  }

  const signIn = (email, password) => supabase.auth.signInWithPassword({ email, password })

  async function startStaffSession(session, uid) {
    token.value = session.access_token
    await loadAccount(uid)
  }

  /** 관리자 로그인 (처음 쓰는 아이디면 관리자 계정을 만든다) */
  async function signInAdmin(adminId, password) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    const email = `${adminId}@${ACCOUNT_DOMAIN}`
    const first = await signIn(email, password)
    if (!first.error) return startStaffSession(first.data.session, first.data.user.id)

    const made = await supabase.auth.signUp({ email, password, options: { data: { role: 'admin', name: '관리자' } } })
    if (made.error) throw new Error('관리자 계정 생성 및 설정에 실패했습니다: ' + (made.error.message || '인증 오류'))
    if (made.data?.session) return startStaffSession(made.data.session, made.data.user.id)

    const again = await signIn(email, password)
    if (again.error) throw new Error('관리자 설정 후 로그인 처리에 실패했습니다.')
    return startStaffSession(again.data.session, again.data.user.id)
  }

  /** 교사 로그인 (개별 아이디가 안 되면 공용 교사 계정으로 한 번 더) */
  async function signInTeacher(teacherId, password) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    const id = (teacherId || '').trim()
    if (!id) throw new Error('아이디를 입력해 주세요.')
    const email = id.includes('@') ? id : `${id}@${ACCOUNT_DOMAIN}`

    let res = await signIn(email, password)
    if (res.error && email !== SHARED_TEACHER) {
      const shared = await signIn(SHARED_TEACHER, password)
      if (!shared.error && shared.data?.session) res = shared
    }
    if (res.error || !res.data?.session) throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
    await startStaffSession(res.data.session, res.data.user.id)
  }

  /** 학생 로그인 (재학생·졸업생 공통). 학번·전화번호 확인은 서버가 한다 */
  async function loginStudent(code, password, enrolled = true) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    const cleanCode = String(code).trim()
    const digits = String(password || '').trim().replace(/\D/g, '')
    if (!digits) throw new Error('비밀번호(전화번호)를 입력해 주세요.')

    let res
    try {
      res = await studentLogin(cleanCode, digits, enrolled)
    } catch (e) {
      if (e.isRejected) e.studentCode = cleanCode
      throw e
    }
    if (!res?.token || !res?.student) throw new Error('로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.')

    token.value = res.token
    await applyStudent(res.student, cleanCode, { phone: digits })
    save()
  }

  /** 학생 가입 (확인·저장은 서버가 한다. 이름은 여기서 암호화해 보낸다) */
  async function signUpStudent({
    studentCode: code, name, phone, parentPhone, isEnrolled: enrolled, gradYear: year,
    registrationCode, applyRural = false, ruralType = '유형I', ruralSelfCheck = false,
  }) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    const digits = String(phone || '').replace(/\D/g, '')
    if (digits.length < 10) throw new Error('전화번호(010...) 10~11자리를 정확히 입력해 주세요.')
    const plainName = name.trim()
    const res = await studentSignup({
      student_code: String(code || '').trim(),
      is_enrolled: Boolean(enrolled),
      grad_year: !enrolled && year ? Number(year) : null,
      registration_code: String(registrationCode || '').trim(),
      name_enc: await encryptText(plainName),
      name_hash: await hashText(plainName),
      phone: digits,
      parent_phone: String(parentPhone || '').replace(/[^0-9]/g, ''),
      apply_rural: !!applyRural,
      rural_type: ruralType,
      rural_self_check: !!ruralSelfCheck,
    })
    signOutLocally()
    return { isAutoApproved: !!res?.isAutoApproved }
  }

  async function signOut() {
    if (role.value === 'student' && token.value) await studentLogout(token.value)   // 서버 세션도 끝낸다
    if (supabase) await supabase.auth.signOut()
    signOutLocally()
    routerRef?.push('/login')
  }

  return {
    token, userId, user, role, status, grade, classNo, teacherName,
    studentCode, studentName, studentPhone, gpaOverall, phoneLast4, seqNo, isEnrolled, gradYear, hasDisciplinary,
    bootState, isAdmin, isTeacher, isStudent, isGuest, isAuthenticated,
    guestModule, loginAsGuest,
    restoreSession, signInAdmin, signInTeacher, loginStudent, signUpStudent, logout: signOut,
  }
})
