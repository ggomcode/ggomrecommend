import { ref, computed } from 'vue'
import { useLoginStore } from '../stores/loginStore.js'

/**
 * 학생 이름·학년반 마스킹 단계 (4단계 순환):
 * -1: MASK_MODES.FULL_MASK (0단계) - 학년·반·번호 및 이름 전체 마스킹 (예: "*학년 *반 *번", "***") — 합격자 간단 통계 Secret 접속경로 강제 적용
 *  0: MASK_MODES.LAST_ONLY (1단계, 기본 디폴트) - 맨 뒤 한 글자만 표시 (예: "홍길동" -> "**동", "이민" -> "**")
 *  1: MASK_MODES.FIRST_AND_LAST (2단계) - 맨 앞글자(성)와 맨 뒷글자 표시 (예: "홍길동" -> "홍*동", 2글자는 성 가림 "고윤" -> "*윤")
 *  2: MASK_MODES.UNMASKED (3단계) - 모든 이름 다 보임 (예: "홍길동")
 */
export const MASK_MODES = {
  FULL_MASK: -1,
  LAST_ONLY: 0,
  FIRST_AND_LAST: 1,
  UNMASKED: 2
}

// 관리자의 현재 마스킹 모드 (기본값: 0 - 1단계 LAST_ONLY)
export const adminMaskMode = ref(MASK_MODES.LAST_ONLY)

/**
 * '합격자 간단 통계 Secret 접속경로'(/stat-simple 또는 guestModule === 'stat_simple') 여부 판별
 * - 학교 관리자 Secret 접속경로(guestModule === 'stat', /stat)는 1단계(LAST_ONLY) 유지
 */
export function isStatSimpleSecretContext() {
  try {
    const auth = useLoginStore()
    if (auth.isGuest && auth.guestModule === 'stat_simple') return true
  } catch (e) {}
  try {
    if (typeof window !== 'undefined' && /\/stat-simple\/?$/.test(window.location.pathname || '')) {
      return true
    }
  } catch (e) {}
  return false
}

/**
 * 현재 사용자/접속 경로 기준 실효 마스킹 단계 결정
 */
export function resolveMaskMode(forceLevel = null) {
  if (forceLevel !== null && forceLevel !== undefined) {
    return forceLevel
  }
  if (isStatSimpleSecretContext()) {
    return MASK_MODES.FULL_MASK
  }
  try {
    const auth = useLoginStore()
    if (auth.isTeacher) {
      // 교사는 무조건 1단계(맨 뒤 한 글자만 표시) 고정
      return MASK_MODES.LAST_ONLY
    }
    if (auth.isAdmin) {
      return adminMaskMode.value
    }
    // 학교 관리자 Secret 접속(게스트 'stat') 등은 기본 1단계 유지
    return MASK_MODES.LAST_ONLY
  } catch (e) {
    return adminMaskMode.value
  }
}

export function isFullMaskActive(forceLevel = null) {
  return resolveMaskMode(forceLevel) === MASK_MODES.FULL_MASK
}

/**
 * 관리자 전용 마스킹 모드 순환 함수:
 * 1단계(**동) -> 2단계(홍*동) -> 3단계(전체공개) -> 0단계(학년·반·이름 전체마스킹) -> 1단계로 순환
 * *주의*: 교사 및 게스트는 마스킹을 변경할 수 없습니다.
 */
export function cycleAdminMaskMode() {
  try {
    const auth = useLoginStore()
    if (!auth.isAdmin) return // 교사는 마스킹 변경 불가!
  } catch (e) {}
  const order = [
    MASK_MODES.LAST_ONLY,
    MASK_MODES.FIRST_AND_LAST,
    MASK_MODES.UNMASKED,
    MASK_MODES.FULL_MASK
  ]
  const idx = order.indexOf(adminMaskMode.value)
  adminMaskMode.value = order[(idx + 1) % order.length]
}

export const adminMaskToggle = computed({
  get: () => adminMaskMode.value !== MASK_MODES.UNMASKED,
  set: () => cycleAdminMaskMode()
})

/**
 * 학생 이름 마스킹 처리 함수:
 * - 합격자 간단 통계 Secret 접속경로: 0단계(이름 전체 '*' 마스킹) 고정
 * - 학교 관리자 Secret 접속경로 / 교사: 1단계(맨 뒤 한 글자만 표시) 고정
 * - 관리자: 0·1·2·3단계 순환
 */
export function maskName(name, forceLevel = null) {
  if (!name) return ''
  const str = String(name).trim()
  if (!str) return ''

  const mode = resolveMaskMode(forceLevel)

  // 0단계: 이름 전체 마스킹 (예: "홍길동" -> "***")
  if (mode === MASK_MODES.FULL_MASK) {
    return '*'.repeat(Math.max(1, str.length))
  }

  // 3단계: 모든 이름 다 보임
  if (mode === MASK_MODES.UNMASKED) {
    return str
  }

  // 2단계: 맨 앞글자 성과 맨 뒷글자 표시 (단, 2글자 이름은 성 가림: '*윤')
  if (mode === MASK_MODES.FIRST_AND_LAST) {
    if (str.length <= 1) return '*'
    if (str.length === 2) return '*' + str[1]
    return str[0] + '*'.repeat(str.length - 2) + str[str.length - 1]
  }

  // 1단계(디폴트): 맨 뒤 한 글자만 보임 (단, 2글자 이름은 2글자 모두 '**'로 마스킹)
  if (str.length <= 1) return '*'
  if (str.length === 2) return '**'
  return '*'.repeat(str.length - 1) + str[str.length - 1]
}

/**
 * 학년·반·번호 전체 문자열 마스킹 (예: 0단계 -> "*학년 *반 *번" / 졸업생 -> "졸업생 *번")
 */
export function maskStudentGradeClass(app, forceLevel = null) {
  if (!app) return ''
  const isGrad = !!(app.isGraduate || app.classNum === '졸업생')
  if (isFullMaskActive(forceLevel)) {
    return isGrad ? '졸업 *번' : '*학년 *반 *번'
  }
  if (isGrad) {
    return `졸업 ${app.studentNum || '-'}`
  }
  return `${app.grade || 3}학년 ${app.classNum || '-'}반 ${app.studentNum || '-'}번`
}

/**
 * 축약형 반-번호 마스킹 (예: 0단계 -> "*-*" / 일반 -> "2-15")
 */
export function maskShortClassNum(app, forceLevel = null) {
  if (!app) return ''
  if (isFullMaskActive(forceLevel)) {
    return '*-*'
  }
  return `${app.classNum || ''}-${app.studentNum || ''}`
}

/**
 * 반/번호 배지 마스킹 (예: 0단계 -> "*반 *번" 또는 "*반")
 */
export function maskClassBadge(classNum, studentNum = null, forceLevel = null) {
  if (isFullMaskActive(forceLevel)) {
    if (studentNum !== null && studentNum !== undefined && studentNum !== '') {
      return '*반 *번'
    }
    return classNum ? '*반' : ''
  }
  const cPart = classNum ? `${classNum}반` : ''
  const nPart = (studentNum !== null && studentNum !== undefined && studentNum !== '') ? `${studentNum}번` : ''
  return [cPart, nPart].filter(Boolean).join(' ')
}

/**
 * 내신 등급 숫자 마스킹 (예: 0단계 / 합격자 간단 통계 Secret 접속경로 -> "*.**")
 */
export function maskGpa(gradeVal, forceLevel = null) {
  if (gradeVal === null || gradeVal === undefined || gradeVal === '' || gradeVal === '-') {
    return '-'
  }
  if (isFullMaskActive(forceLevel)) {
    return '*.**'
  }
  return gradeVal
}

export const adminMaskLabel = computed(() => {
  if (adminMaskMode.value === MASK_MODES.FULL_MASK) return '전체 마스킹: *학년 *반 ***'
  if (adminMaskMode.value === MASK_MODES.LAST_ONLY) return '마스킹: **동'
  if (adminMaskMode.value === MASK_MODES.FIRST_AND_LAST) return '마스킹: 홍*동'
  return '이름 전체공개'
})

export const adminMaskTooltip = computed(() => {
  if (adminMaskMode.value === MASK_MODES.FULL_MASK) {
    return '0단계 [전체 마스킹]: 학년·반·번호(*학년 *반 *번)와 이름(***)이 모두 마스킹됩니다. 클릭 시 1단계(기본 마스킹: **동)로 전환됩니다.'
  }
  if (adminMaskMode.value === MASK_MODES.LAST_ONLY) {
    return '1단계 [기본 디폴트 마스킹]: 맨 뒷글자(**동)만 표시 (2글자 이름은 ** 전체 마스킹). 클릭 시 2단계(성과 맨뒷글자 총 2개 표시: 홍*동)로 전환됩니다.'
  }
  if (adminMaskMode.value === MASK_MODES.FIRST_AND_LAST) {
    return '2단계 [부분 마스킹]: 성+맨뒷글자(홍*동, 2글자는 성 가림 *윤) 표시 중. 클릭 시 3단계(이름 전체 공개: 홍길동)로 전환됩니다.'
  }
  return '3단계 [이름 전체공개]: 모든 이름이 표시 중. 클릭 시 0단계(학년·반·이름 전체 마스킹)로 전환됩니다.'
})
