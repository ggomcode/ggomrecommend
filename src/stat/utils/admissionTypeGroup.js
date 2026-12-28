// 전형 유형 분류 (대입 통계 '전형 유형별 지원 현황'과 학급별 '전형 유형별 지원과 합격'이 같은 규칙을 씀)
//  - 전문대는 전형유형 구분이 일반대와 달라(일반전형·특별전형 등) 따로 셈
//  - 일반대는 전형유형 + 전형명(대) 글자로 판정: 교과 → 종합 → 논술 → 실기·특기 순, 어디에도 없으면 기타
export const ADMISSION_TYPE_GROUPS = ['학생부교과', '학생부종합', '논술', '실기/실적', '기타', '전문대']

export function admissionTypeGroup(app) {
  if (!app) return '기타'
  if (app.schoolType === '전문대') return '전문대'
  const t = `${app.admissionType || ''} ${app.admissionMajorType || ''}`
  if (t.includes('교과')) return '학생부교과'
  if (t.includes('종합')) return '학생부종합'
  if (t.includes('논술')) return '논술'
  if (t.includes('실기') || t.includes('특기')) return '실기/실적'
  return '기타'
}
