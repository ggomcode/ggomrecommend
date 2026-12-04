// ────────────────────────────────────────────────────────────────
// 키오스크(태블릿) 기기 정보
//  · 관리자가 태블릿에서 한 번 등록하면 kiosk_id + 기기 전용 열쇠(secret)가 이 기기에만 저장됩니다.
//  · 이후 QR 발급은 이 열쇠로만 하므로, 태블릿에 교사/관리자 로그인을 유지할 필요가 없습니다.
// ────────────────────────────────────────────────────────────────

const LS_KIOSK = 'pcm_sca_kiosk'

/** 이 기기에 저장된 키오스크 등록 정보 { id, secret, name, zoneId } 또는 null */
export function getKioskCredentials() {
  try {
    const raw = localStorage.getItem(LS_KIOSK)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.id && parsed?.secret ? parsed : null
  } catch (e) {
    return null
  }
}

export function saveKioskCredentials(creds) {
  localStorage.setItem(LS_KIOSK, JSON.stringify(creds))
}

export function clearKioskCredentials() {
  localStorage.removeItem(LS_KIOSK)
}

/**
 * 이 기기의 키오스크 등록 해제 (관리자 로그인 상태에서 호출)
 * 서버에서 사용 중지 → 남은 열쇠로는 QR 발급 불가, 이 기기의 등록 정보 삭제
 */
export async function unregisterThisKiosk(supabase) {
  const creds = getKioskCredentials()
  if (creds) {
    const { error } = await supabase.rpc('kiosk_set_active', { p_kiosk_id: creds.id, p_active: false })
    if (error) console.warn('[kiosk] 서버 사용 중지 실패(기기 정보는 삭제):', error.message)
  }
  clearKioskCredentials()
}

/** 꼼스카 앱 기본 주소 (예: /ggomrecommend/sca/) */
export function getScaBasePath() {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.endsWith('/') ? base : base + '/'}sca/`
}

/** 키오스크 화면 주소 */
export function getKioskPath() {
  return `${getScaBasePath()}?kiosk`
}

/** 학생 휴대폰이 열게 될 QR 주소 (전체 URL) */
export function getScanUrl(token) {
  return `${window.location.origin}${getScaBasePath()}?t=${encodeURIComponent(token)}`
}
