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
