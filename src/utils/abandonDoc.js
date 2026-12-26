// 지원서의 scanned_doc_url 칸에는 포기 신청 정보가 JSON 으로 함께 들어 있다.
// { abandon_requested: true, doc_url: '...' } 꼴 — 이 칸을 읽는 규칙을 한곳에 둔다.

function readDoc(r) {
  const raw = r?.scanned_doc_url
  if (!raw) return null
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return null
  }
}

/** 담임이 올린 포기 신청이 아직 처리되지 않았는지 */
export function hasAbandonRequest(r) {
  if (r.abandoned || r.is_abandoned) return false
  return readDoc(r)?.abandon_requested === true
}

/** 포기 신청에 붙은 서류 주소 (없으면 null) */
export function abandonDocUrl(r) {
  return readDoc(r)?.doc_url || null
}

/** 포기 화면에 보일 지원: 이미 포기했거나 포기 신청이 들어온 것 */
export function isAbandonCase(r) {
  return !!(r.abandoned || r.is_abandoned) || hasAbandonRequest(r)
}
