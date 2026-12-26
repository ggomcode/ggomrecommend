// 화면 주소 목록. access 는 누가 들어올 수 있는지 (accessGuard.js 의 canEnter 참고)
//   admin    관리자
//   staff    관리자·교사 (+ 그 모듈 게스트)
//   signedIn 로그인한 누구나 (+ 그 모듈 게스트)
//   student  학생
const view = (name) => () => import(`../views/${name}.vue`)

const page = (path, name, access = null, more = {}) => ({
  path,
  component: view(name),
  ...(access ? { meta: { access } } : {}),
  ...more,
})

/** loginGate: 로그인 화면에 들어올 때 이미 로그인했으면 보낼 곳을 돌려준다 */
export function buildRoutes({ loginGate }) {
  return [
    { path: '/', redirect: { path: '/login' } },
    page('/server-error', 'OfflineView'),
    page('/welcome', 'FirstRunView'),
    page('/login', 'SignInView', null, { beforeEnter: loginGate }),
    page('/calendar', 'SignInView', null, { alias: '/calendar/' }),
    page('/guest/:moduleId', 'SignInView'),

    page('/select-system', 'PortalView', 'signedIn'),
    page('/admin', 'RecommendAdminView', 'admin'),
    page('/system-settings', 'SystemSettingsAdminView', 'admin'),
    page('/teacher', 'HomeroomView', 'admin'),
    page('/rollbook', 'RollbookView', 'staff'),
    page('/student', 'StudentView', 'student'),
    page('/rural', 'RuralView', 'signedIn'),
    page('/exam-intent', 'ExamIntentStudentView', 'student'),
    page('/exam-intent-manage', 'ExamIntentAdminView', 'signedIn'),
    page('/junior-college', 'JuniorCollegeView', 'signedIn'),
    page('/stat', 'StatView', 'staff'),
    page('/stat-simple', 'StatSimpleView', 'staff'),
    page('/kcue-result', 'KcueResultStudentView', 'student'),
    page('/kcue-result-manage', 'KcueResultManageView', 'staff'),
    // 비밀 링크 전용 (앱 로그인 없이 서버가 본인 확인). 토큰 없이 오면 출입 검사가 막는다
    page('/kcue-result-entry', 'KcueResultEntryView'),
    page('/grade-openchat', 'GradeOpenchatEntryView'),

    { path: '/:pathMatch(.*)*', redirect: '/login' },
  ]
}
