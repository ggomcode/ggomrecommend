/**
 * 대입 학년도 자동 계산 (전체 시스템 공통)
 * - 한국시간 3월 1일 0시에 다음 대입 학년도로 넘어감 (기기 시간대와 무관)
 *   예: 2026.03.01 ~ 2027.02.28 → '2027' 대입, 2027.03.01 부터 → '2028' 대입
 * - 최소 2027 보장
 */
export function getCurrentAcademicYear(date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000)
  const y = kst.getUTCFullYear()
  const m = kst.getUTCMonth() + 1 // 1 ~ 12
  const calc = m >= 3 ? y + 1 : y
  return String(Math.max(calc, 2027))
}

/** 숫자형 대입 학년도 (예: 2027) */
export function getAdmissionYearNumber(date = new Date()) {
  return Number(getCurrentAcademicYear(date))
}

/** 이번 대입 수험생(고3)의 학교 학년도 = 대입 학년도 - 1 (예: 2027 대입 → 2026학년도 고3) */
export function getSeniorSchoolYear(date = new Date()) {
  return getAdmissionYearNumber(date) - 1
}

/** 대입 학년도의 마지막 날 'YYYY.MM.DD' (예: 2027 대입 → '2027.02.28') */
export function getAdmissionYearEndLabel(date = new Date()) {
  const y = getAdmissionYearNumber(date)
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  return `${y}.02.${leap ? '29' : '28'}`
}

/** 2027 대입 확정 원장(정적 아카이브 applications.json)을 써도 되는 학년도인지 */
export function isArchive2027Year(date = new Date()) {
  return getCurrentAcademicYear(date) === '2027'
}
