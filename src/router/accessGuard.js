// 화면을 옮길 때마다 하는 출입 검사.
// 쓰는 함수(로그인 상태, 모듈 설정 확인 등)는 밖에서 넘겨받는다 — 가짜 함수로 시험할 수 있게.

/** 로그인 확인 없이 여는 주소 */
const OPEN_PATHS = new Set(['/server-error', '/calendar', '/calendar/'])

/** 교사가 들어갈 수 있는 주소 (나머지는 포털로) */
const TEACHER_PATHS = new Set(['/rollbook', '/stat', '/kcue-result-manage', '/select-system', '/login'])

/** 비밀 링크로만 여는 화면 → 그 모듈 */
const SECRET_ONLY = { '/kcue-result-entry': 'kcue_result', '/grade-openchat': 'grade_openchat' }

const isOff = (mod) => mod.isEnabled === false || mod.isEnabled === 'false'

/** 게스트가 그 모듈 화면을 열 수 있는지 (출석 교사용 게스트는 출석부도) */
export const guestMayOpen = (guestModule, moduleId) =>
  !!moduleId && (moduleId === guestModule || (guestModule === 'rollbook_teacher' && moduleId === 'rollbook'))

/** 주소의 access 값으로 들어갈 수 있는지 */
export function canEnter(access, auth, guestOk) {
  if (access === 'admin') return auth.isAdmin
  if (access === 'staff') return auth.isAdmin || auth.isTeacher || guestOk
  if (access === 'signedIn') return auth.isAdmin || auth.isTeacher || auth.isStudent || guestOk
  if (access === 'student') return auth.isStudent
  return true
}

/**
 * d = {
 *   getAuth, session, now,
 *   MODULE_ROUTE_MAP, CODE_TO_MODULE_MAP, getModuleIdByPath,
 *   verifySecretAccessToken, isModuleSecretAccessEnabled, fetchSuiteModules,
 *   isKcueStatSystemEnabled, checkRuralSystemOpenStatus, checkJuniorCollegeSystemEnabled, checkExamIntentSystemEnabled,
 *   readGuestTicket,
 * }
 */
export function createAccessGuard(d) {
  const moduleHome = (id) => d.MODULE_ROUTE_MAP[id] || '/stat'
  const toLogin = (error, module) => ({ path: '/login', query: module !== undefined ? { error, module } : { error } })
  const endGuest = (auth) => { if (auth.isGuest) auth.logout() }

  /** 모듈 대문이 꺼져 있으면 포털로 보낸다 (주소 → 확인) */
  const SWITCHES = [
    {
      paths: ['/stat', '/stat-simple'],
      open: async (auth) => {
        if (!(await d.isKcueStatSystemEnabled())) return false
        if (auth.isGuest) return true   // 게스트는 비밀 통로 확인으로 판단
        const stat = (await d.fetchSuiteModules()).find((m) => m.id === 'stat')
        return !(stat && isOff(stat))
      },
    },
    { paths: ['/rural'], open: async () => (await d.checkRuralSystemOpenStatus()).isEnabled === true },
    { paths: ['/junior-college'], open: async () => !!(await d.checkJuniorCollegeSystemEnabled()) },
    {
      paths: ['/exam-intent', '/exam-intent-manage'],
      open: async (auth, path) => {
        if (!(await d.checkExamIntentSystemEnabled())) return false
        return !(path === '/exam-intent' && auth.isStudent && !auth.isEnrolled)   // 졸업생은 못 들어감
      },
    },
    {
      paths: ['/kcue-result', '/kcue-result-manage'],
      open: async () => {
        const mod = (await d.fetchSuiteModules()).find((m) => m.id === 'kcue_result')
        return !!mod && !isOff(mod)
      },
    },
  ]

  /** 비밀 링크(?sec= / ?token= / /guest/코드/토큰)로 들어올 때. 해당 없으면 undefined */
  async function secretEntry(to, auth) {
    const fromGuestPath = to.path.startsWith('/guest/')
    let token = to.query.sec || to.query.token || null
    if (!token && !fromGuestPath) return undefined

    let moduleId
    if (fromGuestPath) {
      const [code, tail] = to.path.replace(/^\/guest\/?/, '').split('/')
      moduleId = d.CODE_TO_MODULE_MAP[code] || code || null
      if (!token && tail) token = tail
    } else {
      moduleId = d.getModuleIdByPath(to.path)
    }

    if (!token) {
      endGuest(auth)
      return toLogin('secret_invalid')
    }

    // 토큰 풀기·확인 (모듈 코드, 발급일, 24시간)
    const check = await d.verifySecretAccessToken(token, moduleId)
    if (!check.valid) {
      endGuest(auth)
      return toLogin(check.reason === 'expired' ? 'secret_expired' : 'secret_invalid', moduleId || 'stat')
    }
    const mod = check.moduleId || moduleId

    // 관리자가 이 모듈의 비밀 통로를 열어 두었는지
    if (!(await d.isModuleSecretAccessEnabled(mod))) {
      endGuest(auth)
      return toLogin('secret_closed', mod)
    }

    // 합불 입력·학년 카톡방: 게스트 세션 없이 확인 화면만 연다 (자료는 서버가 본인 확인 뒤에만 내려준다)
    if (mod === 'kcue_result') {
      return fromGuestPath || to.path !== '/kcue-result-entry' ? { path: '/kcue-result-entry', query: { sec: token } } : true
    }
    if (mod === 'grade_openchat') {
      if (!fromGuestPath && to.path === '/grade-openchat') return true
      const g = String(to.query?.g || '')
      return { path: '/grade-openchat', query: { sec: token, ...(['1', '2', '3'].includes(g) ? { g } : {}) } }
    }

    // 게스트 세션 시작 (이미 관리자·교사면 그대로)
    if (!auth.isAdmin && !auth.isTeacher) auth.loginAsGuest(mod, { ...check, token })
    return fromGuestPath ? { path: moduleHome(mod), query: { sec: token } } : true
  }

  /** 게스트 세션 중 이동: 자기 모듈 안에서만, 표 기한과 통로 열림을 다시 확인 */
  async function guestMove(to, auth) {
    if (!guestMayOpen(auth.guestModule, d.getModuleIdByPath(to.path))) {
      return to.path !== '/login' ? moduleHome(auth.guestModule) : undefined
    }
    const ticket = d.readGuestTicket(d.session, d.now())
    if (!ticket || ticket.moduleId !== auth.guestModule) {
      auth.logout()
      return toLogin('secret_expired', auth.guestModule)
    }
    if (await d.isModuleSecretAccessEnabled(auth.guestModule)) return true
    auth.logout()
    return toLogin('secret_closed', auth.guestModule)
  }

  return async function accessGuard(to) {
    if (OPEN_PATHS.has(to.path)) return true
    const auth = d.getAuth()
    await auth.restoreSession()

    // ?secret=… 주소는 받지 않고, 있던 게스트 세션도 끝낸다
    if (to.query.secret !== undefined) {
      endGuest(auth)
      return toLogin('secret_invalid')
    }

    const viaSecret = await secretEntry(to, auth)
    if (viaSecret !== undefined) return viaSecret

    if (SECRET_ONLY[to.path]) return toLogin('secret_invalid', SECRET_ONLY[to.path])

    if (auth.isGuest) {
      const moved = await guestMove(to, auth)
      if (moved !== undefined) return moved
    }

    if (auth.initialized === false && to.path !== '/welcome') return '/welcome'
    if (auth.initialized === true && to.path === '/welcome') return '/login'

    if (auth.isTeacher && !TEACHER_PATHS.has(to.path)) return '/select-system'

    const sw = SWITCHES.find((s) => s.paths.includes(to.path))
    if (sw && !(await sw.open(auth, to.path))) return '/select-system'

    const guestOk = auth.isGuest && guestMayOpen(auth.guestModule, d.getModuleIdByPath(to.path))
    if (!canEnter(to.meta?.access, auth, guestOk)) return '/login'
    return undefined
  }
}
