/**
 * 의·치·한·약·수 계열 정밀 판정 헬퍼
 * - 학과명 앞쪽에 수식어/타 전공명(수산생명, 스포츠, 식물, 바이오, 창의 등)이 붙지 않은
 *   순수 의예·의학·치의예·치의학·한의예·한의학·약학·제약학·한약학·수의예·수의학 및 지역의사 계열만 허용
 * - 각 계열의 인문/자연 분리 모집 표기(예: 의예과(인문), 한의예과-자연, [자연]약학과 등) 및 '지역의사' 허용
 */

const EXCLUDED_MEDICAL_KEYWORDS_RE =
  /약과학|창의|바이오|신약|스포츠|식물|수산|생명|공학|융합|보건|행정|의료|치료|치위생|치기공|임상|의류|한약자원|재활|간호/

// 학과명 앞쪽에 붙을 수 있는 모집단위 구분 태그만 제한적으로 제거 (예: [인문], (자연), 인문 한의예과 등)
const LEADING_TRACK_TAG_RE =
  /^(?:[\[(]\s*(?:인문|자연|인문계|자연계|인문계열|자연계열|공통|지역의사|지역인재)\s*[\])]\s*|(?:인문|자연)(?:계|계열)?[\s\-_·/]+|지역의사(?:\s*(?:전형|선발|트랙|계열|제))?[\s(\[\-_·/]*)?/

const SEP = '(?=$|[\\s(\\[\\-_,·/]|인문|자연)'

const STRICT_MEDICAL_PREFIX_RE = new RegExp(
  `^(?:` +
    `지역의사|` +
    `의예|의학(?:과|부|계열|전공|대학)?${SEP}|의과대학|` +
    `치의예|치의학(?:과|부|계열|전공|대학)?${SEP}|치과대학|` +
    `한의예|한의학(?:과|부|계열|전공|대학)?${SEP}|한의과대학|` +
    `수의예|수의학(?:과|부|계열|전공|대학)?${SEP}|수의과대학|` +
    `약학(?:과|부|전공|계열|대학)?${SEP}|제약학(?:과|부|전공)?${SEP}|한약학(?:과|부|전공)?${SEP}` +
  `)`
)

export function isMedicalDept(dept) {
  const raw = String(dept || '').trim()
  if (!raw) return false
  if (EXCLUDED_MEDICAL_KEYWORDS_RE.test(raw)) return false

  // '지역의사' 단독 또는 '지역의사의예과' 등 지역의사 명칭은 즉시 허용
  if (/^지역의사/.test(raw)) return true

  const normalized = raw.replace(LEADING_TRACK_TAG_RE, '').trim()
  if (!normalized) return false
  return STRICT_MEDICAL_PREFIX_RE.test(normalized)
}
