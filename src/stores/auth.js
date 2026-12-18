import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '../utils/supabaseClient'
import { hashPhone } from '../utils/phoneUtils'
import { encryptText, decryptText, hashText } from '../utils/cryptoUtils'
import { studentLogin, studentMe, studentLogout, studentSignup } from '../api/studentAuthApi'

let _router = null

export function setRouter(router) {
  _router = router
}

export const useAuthStore = defineStore('auth', () => {
  // 로컬 스토리지 보존 상태 로드
  const token = ref(localStorage.getItem('pcm_token') || null)
  const userId = ref(localStorage.getItem('pcm_user_id') || null)
  const role = ref(localStorage.getItem('pcm_role') || null)
  const status = ref(localStorage.getItem('pcm_status') || null)
  
  // 교사 전용 상태
  const grade = ref(localStorage.getItem('pcm_grade') != null ? Number(localStorage.getItem('pcm_grade')) : null)
  const classNo = ref(localStorage.getItem('pcm_class_no') != null ? Number(localStorage.getItem('pcm_class_no')) : null)
  const teacherName = ref(localStorage.getItem('pcm_teacher_name') || null)

  // 학생 전용 상태
  const studentCode = ref(localStorage.getItem('pcm_student_code') || null)
  const studentName = ref(localStorage.getItem('pcm_student_name') || null)
  const studentPhone = ref(localStorage.getItem('pcm_student_phone') || null)
  const gpaOverall = ref(localStorage.getItem('pcm_gpa_overall') || null)
  const phoneLast4 = ref(localStorage.getItem('pcm_phone_last4') || null)
  const seqNo = ref(localStorage.getItem('pcm_seq_no') != null ? Number(localStorage.getItem('pcm_seq_no')) : null)
  const isEnrolled = ref(localStorage.getItem('pcm_is_enrolled') != null ? localStorage.getItem('pcm_is_enrolled') === 'true' : true)
  const gradYear = ref(localStorage.getItem('pcm_grad_year') != null ? Number(localStorage.getItem('pcm_grad_year')) : null)
  const hasDisciplinary = ref(localStorage.getItem('pcm_has_disciplinary') === 'true')

  // 게스트(학교 관리자 Secret 접속) 상태
  const guestModule = ref(localStorage.getItem('pcm_guest_module') || null)

  // null = 아직 체크 안함 / false = 미설정(Supabase 없음) / true = 설정 완료
  const initialized = ref(null)

  const isAdmin = computed(() => role.value === 'admin')
  const isTeacher = computed(() => role.value === 'teacher')
  const isStudent = computed(() => role.value === 'student')
  const isGuest = computed(() => role.value === 'guest')
  const isAuthenticated = computed(() => isAdmin.value || isTeacher.value || isStudent.value || isGuest.value || !!userId.value || !!role.value)

  // Supabase 세션 상태 동기화 및 런타임 체크
  async function checkStatus() {
    if (initialized.value !== null) return
    
    if (!supabase) {
      initialized.value = false // Supabase 정보 누락으로 설정(welcome) 화면으로 이동
      return
    }

    initialized.value = true

    // 현재 저장된 세션 확인 및 갱신
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        token.value = session.access_token
        await fetchProfile(session.user.id)
      } else {
        // 학생 로그인은 Supabase Auth 세션이 아니라 enrolled_students DB 및 localStorage (pcm_role = 'student') 기반입니다.
        if (role.value === 'student' && studentCode.value) {
          try {
            await fetchProfile(userId.value)
          } catch (e) {
            console.warn('Student profile sync fallback on checkStatus:', e)
          }
        } else if (role.value === 'guest') {
          // 학교 관리자 Secret 접속(게스트) 세션 검증
          let validGuest = false
          try {
            const ticketStr = sessionStorage.getItem('pcm_guest_ticket')
            if (ticketStr) {
              const ticket = JSON.parse(ticketStr)
              if (ticket && ticket.moduleId && ticket.expiresAt && Date.now() < ticket.expiresAt) {
                guestModule.value = ticket.moduleId
                teacherName.value = '학교 관리자 (게스트)'
                validGuest = true
              }
            }
          } catch (e) {}

          if (!validGuest) {
            clearAuthStates()
          }
        } else {
          clearAuthStates()
        }
      }
    } catch (e) {
      console.error('Session sync error:', e)
      if (role.value !== 'student' && role.value !== 'guest') {
        clearAuthStates()
      }
    }
  }

  // 사용자 프로필 가져오기 및 상태 바인딩 (자동 복구 내장)
  async function fetchProfile(uId) {
    if (!supabase) return
    if (uId) userId.value = uId

    // 1. 관리자 및 교사 프로필 검사 (profiles)
    let adminTeacherData = null
    if (uId) {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uId)
        .maybeSingle()
      adminTeacherData = data
    }

    // [프로필 자동 복구/생성] Supabase Auth 로그인은 성공했으나 profiles 테이블에 레코드가 없는 경우
    if (!adminTeacherData && uId) {
      try {
        const { data: { user: authUser } } = await supabase.auth.getUser()
        if (authUser) {
          const meta = authUser.user_metadata || {}
          const userEmail = authUser.email || ''
          let inferredRole = meta.role
          if (!inferredRole) {
            if (userEmail.startsWith('admin') || userEmail.includes('admin@')) inferredRole = 'admin'
            else if (userEmail.startsWith('teacher') || userEmail.includes('teacher')) inferredRole = 'teacher'
          }

          if (inferredRole === 'admin' || inferredRole === 'teacher') {
            const newProfile = {
              id: uId,
              name: inferredRole === 'admin' ? '관리자' : (meta.name || '교사'),
              phone_last4: meta.phone_last4 || '0000',
              role: inferredRole,
              status: 'approved',
              is_enrolled: true,
              grade: meta.grade != null ? Number(meta.grade) : null,
              class_no: meta.class_no != null ? Number(meta.class_no) : null
            }
            try {
              await supabase.from('profiles').upsert(newProfile, { onConflict: 'id' })
            } catch (e) {
              console.warn('Auto-repair profile upsert warning:', e)
            }
            adminTeacherData = newProfile
          }
        }
      } catch (e) {
        console.warn('Profile recovery error during fetchProfile:', e)
      }
    }

    if (adminTeacherData && (adminTeacherData.role === 'admin' || adminTeacherData.role === 'teacher')) {
      role.value = adminTeacherData.role
      status.value = adminTeacherData.status
      if (adminTeacherData.role === 'admin') {
        grade.value = null
        classNo.value = null
        teacherName.value = '관리자'
      } else {
        const { data: { user: authUser } } = await supabase.auth.getUser()
        const meta = authUser?.user_metadata || {}
        grade.value = meta.grade != null ? Number(meta.grade) : null
        classNo.value = meta.class_no != null ? Number(meta.class_no) : null
        teacherName.value = adminTeacherData.name === '관리자' ? '관리자' : await decryptText(adminTeacherData.name)
      }
      _persist()
      return
    }

    // 2. 학생 프로필 검사 (enrolled_students 마스터 원장 100% 통합)
    // 학생 정보는 서버 확인을 거친 세션 토큰으로만 읽음 (학생 명단은 교사·관리자만 직접 읽을 수 있음, 24단계)
    let studentData = null
    if (role.value === 'student' && token.value && /^[0-9a-f]{64}$/.test(String(token.value))) {
      try {
        studentData = await studentMe(token.value)
      } catch (e) {
        console.warn('student session check failed:', e)
        throw e   // 네트워크 오류 등은 로그아웃시키지 않음 (호출부에서 경고만)
      }
      if (!studentData) {
        // 세션이 만료·무효 (또는 예전 방식으로 로그인한 상태) → 다시 로그인
        clearAuthStates()
        return
      }
    } else if (role.value === 'student') {
      clearAuthStates()
      return
    }

    if (studentData) {
      role.value = 'student'
      status.value = studentData.status || 'approved'
      studentCode.value = studentData.student_code
      studentName.value = await decryptText(studentData.name)
      if (studentData.gpa_overall != null) gpaOverall.value = String(studentData.gpa_overall)
      phoneLast4.value = '****'
      isEnrolled.value = studentData.is_enrolled !== false
      gradYear.value = studentData.grad_year
      hasDisciplinary.value = studentData.has_disciplinary || false

      const sCodeStr = String(studentData.student_code || '')
      let pGrade = studentData.grade
      let pClass = studentData.class_no
      let pSeq = studentData.student_no || studentData.seq_no
      if (pGrade == null && sCodeStr.length === 5 && sCodeStr.startsWith('3')) {
        pGrade = parseInt(sCodeStr.substring(0, 1))
        pClass = parseInt(sCodeStr.substring(1, 3))
        pSeq = parseInt(sCodeStr.substring(3, 5))
      }
      grade.value = pGrade
      classNo.value = pClass
      seqNo.value = pSeq
      _persist()
      return
    }

    if (adminTeacherData) {
      role.value = adminTeacherData.role
      status.value = adminTeacherData.status
      if (adminTeacherData.role === 'student') {
        studentCode.value = adminTeacherData.student_code
        studentName.value = adminTeacherData.name
        phoneLast4.value = adminTeacherData.phone_last4
        isEnrolled.value = adminTeacherData.is_enrolled
        gradYear.value = adminTeacherData.grad_year
        hasDisciplinary.value = adminTeacherData.has_disciplinary
      }
      _persist()
      return
    }

    if (role.value === 'student' && studentCode.value) {
      // 로컬 스토리지에 이미 학생으로 인증된 경우 상태 유지
      return
    }

    throw new Error('사용자 프로필을 찾을 수 없습니다.')
  }

  function _persist() {
    if (token.value) localStorage.setItem('pcm_token', token.value)
    else localStorage.removeItem('pcm_token')

    if (userId.value) localStorage.setItem('pcm_user_id', userId.value)
    else localStorage.removeItem('pcm_user_id')

    if (role.value === 'guest') {
      let hasValidTicket = false
      try {
        const ticketStr = sessionStorage.getItem('pcm_guest_ticket')
        if (ticketStr) {
          const t = JSON.parse(ticketStr)
          if (t && t.expiresAt && Date.now() < t.expiresAt) hasValidTicket = true
        }
      } catch (e) {}

      if (hasValidTicket) localStorage.setItem('pcm_role', 'guest')
      else localStorage.removeItem('pcm_role')
    } else if (role.value) {
      localStorage.setItem('pcm_role', role.value)
    } else {
      localStorage.removeItem('pcm_role')
    }

    if (status.value) localStorage.setItem('pcm_status', status.value)
    else localStorage.removeItem('pcm_status')

    if (grade.value != null) localStorage.setItem('pcm_grade', grade.value)
    else localStorage.removeItem('pcm_grade')

    if (classNo.value != null) localStorage.setItem('pcm_class_no', classNo.value)
    else localStorage.removeItem('pcm_class_no')

    if (teacherName.value) localStorage.setItem('pcm_teacher_name', teacherName.value)
    else localStorage.removeItem('pcm_teacher_name')

    if (studentCode.value) localStorage.setItem('pcm_student_code', studentCode.value)
    else localStorage.removeItem('pcm_student_code')

    if (studentName.value) localStorage.setItem('pcm_student_name', studentName.value)
    else localStorage.removeItem('pcm_student_name')

    if (studentPhone.value) localStorage.setItem('pcm_student_phone', studentPhone.value)
    else localStorage.removeItem('pcm_student_phone')

    if (gpaOverall.value) localStorage.setItem('pcm_gpa_overall', gpaOverall.value)
    else localStorage.removeItem('pcm_gpa_overall')

    if (phoneLast4.value) localStorage.setItem('pcm_phone_last4', phoneLast4.value)
    else localStorage.removeItem('pcm_phone_last4')

    if (seqNo.value != null) localStorage.setItem('pcm_seq_no', seqNo.value)
    else localStorage.removeItem('pcm_seq_no')

    localStorage.setItem('pcm_is_enrolled', isEnrolled.value ? 'true' : 'false')

    if (gradYear.value != null) localStorage.setItem('pcm_grad_year', gradYear.value)
    else localStorage.removeItem('pcm_grad_year')

    localStorage.setItem('pcm_has_disciplinary', hasDisciplinary.value ? 'true' : 'false')

    if (guestModule.value) localStorage.setItem('pcm_guest_module', guestModule.value)
    else localStorage.removeItem('pcm_guest_module')

    if (token.value) {
      localStorage.setItem('pcm_last_activity', String(Date.now()))
    }
  }

  function clearAuthStates() {
    token.value = null
    userId.value = null
    role.value = null
    status.value = null
    guestModule.value = null
    grade.value = null
    classNo.value = null
    teacherName.value = null
    studentCode.value = null
    studentName.value = null
    studentPhone.value = null
    gpaOverall.value = null
    phoneLast4.value = null
    seqNo.value = null
    isEnrolled.value = true
    gradYear.value = null
    hasDisciplinary.value = false
    localStorage.removeItem('pcm_guest_module')
    localStorage.removeItem('pcm_last_activity')
    try {
      sessionStorage.removeItem('pcm_guest_ticket')
    } catch (e) {}
    _persist()
  }

  // 학교 관리자 Secret 접속 (임시 게스트 로그인)
  function loginAsGuest(moduleId = 'stat', tokenData = null) {
    clearAuthStates()
    role.value = 'guest'
    guestModule.value = moduleId
    teacherName.value = '학교 관리자 (게스트)'
    status.value = 'approved'
    userId.value = `guest_${moduleId}`
    isEnrolled.value = false

    const expiresAt = tokenData?.expiresAt || (Date.now() + 24 * 60 * 60 * 1000)
    const token = tokenData?.token || ''

    try {
      sessionStorage.setItem('pcm_guest_ticket', JSON.stringify({
        moduleId,
        token,
        expiresAt
      }))
    } catch (e) {}

    _persist()
  }

  // 관리자 로그인 (최초 실행 시 자동 계정 생성 지원)
  async function loginAdmin(adminId, password) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    
    const email = `${adminId}@ggomrecommend.ggomcode`
    
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    })

    if (error) {
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            role: 'admin',
            name: '관리자'
          }
        }
      })

      if (signUpError) {
        throw new Error('관리자 계정 생성 및 설정에 실패했습니다: ' + (signUpError.message || '인증 오류'))
      }

      if (signUpData?.session) {
        token.value = signUpData.session.access_token
        await fetchProfile(signUpData.user.id)
        return
      } else {
        const { data: retryData, error: retryError } = await supabase.auth.signInWithPassword({
          email,
          password
        })
        if (retryError) throw new Error('관리자 설정 후 로그인 처리에 실패했습니다.')
        token.value = retryData.session.access_token
        await fetchProfile(retryData.user.id)
        return
      }
    }

    token.value = data.session.access_token
    await fetchProfile(data.user.id)
  }

  // 교사 로그인 (단일/개별 teacher 아이디 로그인)
  async function loginTeacher(teacherId, password) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    
    const rawInput = (teacherId || '').trim()
    if (!rawInput) throw new Error('아이디를 입력해 주세요.')

    let email = rawInput.includes('@') ? rawInput : `${rawInput}@ggomrecommend.ggomcode`

    let { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    })

    // 입력된 아이디 실패 시 통합 teacher@ggomrecommend.ggomcode fallback
    if (error && email !== 'teacher@ggomrecommend.ggomcode') {
      const fallbackRes = await supabase.auth.signInWithPassword({
        email: 'teacher@ggomrecommend.ggomcode',
        password
      })
      if (!fallbackRes.error && fallbackRes.data?.session) {
        data = fallbackRes.data
        error = null
      }
    }

    if (error || !data?.session) {
      throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
    }

    token.value = data.session.access_token
    await fetchProfile(data.user.id)
  }

  // 학생 로그인 (enrolled_students 마스터 기반 통합 로그인 - 재학생/졸업생 공통)
  async function loginStudent(studentCodeVal, password, isEnrolledParam = true) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
    
    const cleanCode = String(studentCodeVal).trim()
    const cleanPasswordDigits = String(password || '').trim().replace(/\D/g, '')
    if (!cleanPasswordDigits) {
      throw new Error('비밀번호(전화번호)를 입력해 주세요.')
    }
    // 1·2. 학번·전화번호 확인은 서버가 함 (24단계). 성공하면 세션 토큰과 내 정보(연락처 해시 제외)를 받음
    let res
    try {
      res = await studentLogin(cleanCode, cleanPasswordDigits, isEnrolledParam)
    } catch (e) {
      if (e.isRejected) e.studentCode = cleanCode
      throw e
    }
    const targetRow = res?.student
    if (!res?.token || !targetRow) throw new Error('로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.')

    // 3. 인증 성공 시 세션 생성
    const sCodeStr = String(cleanCode || '')
    let pGrade = targetRow.grade
    let pClass = targetRow.class_no
    let pSeq = targetRow.student_no || targetRow.seq_no
    if (pGrade == null && sCodeStr.length === 5 && sCodeStr.startsWith('3')) {
      pGrade = parseInt(sCodeStr.substring(0, 1))
      pClass = parseInt(sCodeStr.substring(1, 3))
      pSeq = parseInt(sCodeStr.substring(3, 5))
    }

    token.value = res.token
    role.value = 'student'
    status.value = targetRow.status
    grade.value = pGrade
    classNo.value = pClass
    seqNo.value = pSeq
    studentCode.value = cleanCode
    studentName.value = await decryptText(targetRow.name)
    studentPhone.value = cleanPasswordDigits
    if (targetRow.gpa_overall != null) gpaOverall.value = String(targetRow.gpa_overall)
    phoneLast4.value = cleanPasswordDigits.slice(-4)
    isEnrolled.value = targetRow.is_enrolled !== false
    gradYear.value = targetRow.grad_year
    hasDisciplinary.value = targetRow.has_disciplinary || false
    _persist()
  }

  // 학생 회원가입 (enrolled_students 마스터 원장에 저장 - profiles 미생성)
  async function signUpStudent({ studentCode: sCode, name, phone, parentPhone, isEnrolled: enrolled, gradYear: gYear, registrationCode, applySchoolRecommend = true, applyRural = false, ruralType = '유형I', ruralSelfCheck = false }) {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')

    const cleanPhone = String(phone || '').replace(/\D/g, '')
    if (cleanPhone.length < 10) {
      throw new Error('전화번호(010...) 10~11자리를 정확히 입력해 주세요.')
    }
    // 가입코드·학번·이름 확인과 저장은 서버가 함 (24단계). 이름은 여기서 암호화해서 보냄
    const encName = await encryptText(name.trim())
    const nameHash = await hashText(name.trim())
    const res = await studentSignup({
      student_code: String(sCode || '').trim(),
      is_enrolled: Boolean(enrolled),
      grad_year: !enrolled && gYear ? Number(gYear) : null,
      registration_code: String(registrationCode || '').trim(),
      name_enc: encName,
      name_hash: nameHash,
      phone: cleanPhone,
      parent_phone: String(parentPhone || '').replace(/[^0-9]/g, ''),
      apply_rural: !!applyRural,
      rural_type: ruralType,
      rural_self_check: !!ruralSelfCheck
    })
    const isAutoApproved = !!res?.isAutoApproved

    clearAuthStates()
    return { isAutoApproved }
  }

  // 로그아웃
  async function logout() {
    // 학생: 서버 세션도 끝냄
    if (role.value === 'student' && token.value) {
      await studentLogout(token.value)
    }
    if (supabase) {
      await supabase.auth.signOut()
    }
    clearAuthStates()
    _router?.push('/login')
  }

  const user = computed(() => userId.value ? { id: userId.value } : null)

  return {
    token, userId, user, role, status, grade, classNo, teacherName,
    studentCode, studentName, studentPhone, gpaOverall, phoneLast4, seqNo, isEnrolled, gradYear, hasDisciplinary,
    initialized, isAdmin, isTeacher, isStudent, isGuest, isAuthenticated,
    guestModule, loginAsGuest,
    checkStatus, loginAdmin, loginTeacher, loginStudent, signUpStudent, logout
  }
})
