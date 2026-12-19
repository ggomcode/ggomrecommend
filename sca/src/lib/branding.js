import { supabase } from './supabase'

// ────────────────────────────────────────────────────────────────
// 꼼스카 이름 표시(브랜딩) - ggomsuite 설정과 연동
//  · 학교명   : ggomsuite public.config (key = 'school_name')            → 기본값 '우리학교'
//  · 카페 이름 : ggomsuite public.system_modules (id = 'sca').extra_config.cafeName → 기본값 '꼼스카'
// 원본 꼼스카의 configs.school_info 와 같은 모양({ name, name_en, level })으로 돌려주어
// 기존 화면 코드는 거의 그대로 사용합니다.  name = 학교명, name_en = 카페 이름
// ────────────────────────────────────────────────────────────────

export const DEFAULT_CAFE_NAME = '꼼스카'
export const DEFAULT_SCHOOL_NAME = '우리학교'

const LS_SCHOOL = 'pcm_school_name'    // ggomsuite 와 공유하는 캐시 키
const LS_CAFE = 'pcm_sca_cafe_name'

const clean = (v) => {
  const raw = v && typeof v === 'object' && 'value' in v ? v.value : v
  return String(raw ?? '').trim()
}

export function getCachedBranding() {
  let schoolName = ''
  let cafeName = ''
  try {
    schoolName = clean(localStorage.getItem(LS_SCHOOL))
    cafeName = clean(localStorage.getItem(LS_CAFE))
  } catch (e) { /* 저장소 접근 불가 시 기본값 사용 */ }
  return {
    schoolName: schoolName || DEFAULT_SCHOOL_NAME,
    cafeName: cafeName || DEFAULT_CAFE_NAME,
  }
}

const toSchoolInfo = ({ schoolName, cafeName }) => ({ name: schoolName, name_en: cafeName, level: '' })

export function getCachedSchoolInfo() {
  return toSchoolInfo(getCachedBranding())
}

/**
 * 학교명 → 학교장 직함 (ggomsuite formatSchoolPrincipalTitle 과 같은 규칙, '귀하' 제외)
 *  예) '포곡고' → '포곡고등학교장', '포곡고등학교' → '포곡고등학교장', '' → '우리학교장'
 */
export function formatPrincipalTitle(rawName) {
  const name = String(rawName ?? '').trim()
  if (!name || name === DEFAULT_SCHOOL_NAME) return '우리학교장'
  if (name.endsWith('학교장')) return name
  if (name.endsWith('고등학교')) return `${name}장`
  if (name.endsWith('고')) return `${name.slice(0, -1)}고등학교장`
  if (name.endsWith('학교')) return `${name}장`
  return `${name}장`
}

let pending = null

/** DB에서 최신 학교명/카페 이름을 읽어옵니다. (페이지당 1회만 실제 조회) */
export function loadBranding() {
  if (pending) return pending
  pending = (async () => {
    const pub = supabase.schema('public')
    const [cfg, mod] = await Promise.all([
      pub.from('config').select('value').eq('key', 'school_name').maybeSingle(),
      pub.from('system_modules').select('extra_config').eq('id', 'sca').maybeSingle(),
    ])

    const schoolName = clean(cfg.data?.value) || DEFAULT_SCHOOL_NAME
    const cafeName = clean(mod.data?.extra_config?.cafeName) || DEFAULT_CAFE_NAME

    try {
      if (schoolName !== DEFAULT_SCHOOL_NAME) localStorage.setItem(LS_SCHOOL, schoolName)
      localStorage.setItem(LS_CAFE, cafeName)
    } catch (e) { /* ignore */ }

    if (typeof document !== 'undefined') document.title = cafeName
    return { schoolName, cafeName }
  })().catch((err) => {
    console.warn('[branding] 설정 조회 실패, 캐시값 사용:', err)
    pending = null
    return getCachedBranding()
  })
  return pending
}

/**
 * 기존 `supabase.from('configs')...eq('key','school_info').maybeSingle()` 자리를 대신합니다.
 * 반환 모양: { data: { value: { name, name_en, level } } }
 */
export async function fetchSchoolInfoRow() {
  const branding = await loadBranding()
  return { data: { value: toSchoolInfo(branding) }, error: null }
}

// ── 통합 포털 이름 (ggomsuite 관리자 환경설정의 '시스템 이름', 예: '3학년 포털') ──
//  public.config (key = 'login_system_name'). 비어 있으면 '통합 포털'
export const DEFAULT_PORTAL_TITLE = '통합 포털'
const LS_PORTAL = 'pcm_login_system_name'   // ggomsuite 와 공유하는 캐시 키

export function getCachedPortalTitle() {
  try {
    return clean(localStorage.getItem(LS_PORTAL)) || DEFAULT_PORTAL_TITLE
  } catch (e) {
    return DEFAULT_PORTAL_TITLE
  }
}

/** DB에서 최신 포털 이름을 읽어옵니다. 실패하면 캐시값 (페이지당 1회만 실제 조회) */
let portalPending = null
export function loadPortalTitle() {
  if (!portalPending) portalPending = fetchPortalTitle()
  return portalPending
}
async function fetchPortalTitle() {
  try {
    const { data, error } = await supabase.schema('public')
      .from('config').select('value').eq('key', 'login_system_name').maybeSingle()
    if (error) throw error
    const title = clean(data?.value)
    try {
      if (title) localStorage.setItem(LS_PORTAL, title)
      else localStorage.removeItem(LS_PORTAL)
    } catch (e) { /* ignore */ }
    return title || DEFAULT_PORTAL_TITLE
  } catch (err) {
    console.warn('[branding] 포털 이름 조회 실패, 캐시값 사용:', err)
    portalPending = null
    return getCachedPortalTitle()
  }
}