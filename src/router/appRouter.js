import { createRouter, createWebHistory } from 'vue-router'
import { useLoginStore } from '../stores/loginStore.js'
import { readGuestTicket } from '../stores/loginStorage.js'
import { checkRuralSystemOpenStatus } from '../api/ruralApi.js'
import { checkExamIntentSystemEnabled } from '../api/examIntentApi.js'
import { checkJuniorCollegeSystemEnabled } from '../api/juniorCollegeApi.js'
import { isKcueStatSystemEnabled } from '../api/statApi.js'
import {
  isModuleSecretAccessEnabled, getModuleIdByPath, MODULE_ROUTE_MAP,
  verifySecretAccessToken, CODE_TO_MODULE_MAP, fetchSuiteModules,
} from '../api/suiteModulesApi.js'
import { buildRoutes } from './routeTable.js'
import { createAccessGuard } from './accessGuard.js'

/** 이미 로그인한 사람이 로그인 화면에 오면 자기 화면으로 */
function loginGate(to) {
  if (to.query.error) return true
  const auth = useLoginStore()
  if (auth.isGuest && auth.guestModule) return MODULE_ROUTE_MAP[auth.guestModule] || '/stat'
  if (auth.isAdmin || auth.isTeacher || auth.isStudent) return '/select-system'
  return undefined
}

const nav = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: buildRoutes({ loginGate }),
})

nav.beforeEach(createAccessGuard({
  getAuth: useLoginStore,
  session: sessionStorage,
  now: () => Date.now(),
  readGuestTicket,
  MODULE_ROUTE_MAP,
  CODE_TO_MODULE_MAP,
  getModuleIdByPath,
  verifySecretAccessToken,
  isModuleSecretAccessEnabled,
  fetchSuiteModules,
  isKcueStatSystemEnabled,
  checkRuralSystemOpenStatus,
  checkJuniorCollegeSystemEnabled,
  checkExamIntentSystemEnabled,
}))

// 새 배포 뒤 캐시된 화면 조각을 못 찾으면 한 번만 새로고침한다
nav.onError((error, to) => {
  if (!error?.message?.includes('Failed to fetch dynamically imported module')) return
  const key = 'module_import_retry_' + (to?.path || 'app')
  if (sessionStorage.getItem(key)) {
    sessionStorage.removeItem(key)
    console.error('[Router] 화면 조각을 불러오지 못했습니다:', error)
    return
  }
  sessionStorage.setItem(key, '1')
  window.location.reload()
})

export default nav
