/**
 * 학교장추천(학추) 전형 자료 공통 규칙 — 순수 함수 (DB·브라우저 의존 없음)
 *  admin.js 에서 옮겨 옴. admin.js 는 같은 이름으로 다시 내보냄.
 */

export function normalizeQuotaLimitRaw(rawVal) {
  if (rawVal == null || rawVal === '') return null
  const str = String(rawVal).trim()
  if (!str) return null

  // 0 < n < 1 소수인 경우 (엑셀 백분율 셀 raw 값) -> "3%" 로 정규화
  const num = parseFloat(str)
  if (!isNaN(num) && num > 0 && num < 1 && !str.includes('%')) {
    const pct = parseFloat((num * 100).toPrecision(10))
    return `${pct}%`
  }

  return str
}

export function sortRegionalRows(rows) {
  function getRegionPriority(regStr) {
    const clean = String(regStr || '').trim()
    if (clean.includes('서울')) return 1
    if (clean.includes('경기')) return 2
    if (clean.includes('인천')) return 3
    if (clean.includes('사관')) return 5
    if (clean.includes('경찰')) return 6
    return 4 // 기타지역
  }

  const sorted = [...rows].sort((a, b) => {
    const regA = String(a.region || '').trim()
    const regB = String(b.region || '').trim()

    const prioA = getRegionPriority(regA)
    const prioB = getRegionPriority(regB)

    if (prioA !== prioB) {
      return prioA - prioB
    }

    if (prioA === 4 && prioB === 4 && regA !== regB) {
      return regA.localeCompare(regB, 'ko')
    }

    const univA = String(a.univ_name || '').trim()
    const univB = String(b.univ_name || '').trim()

    if (univA !== univB) {
      return univA.localeCompare(univB, 'ko')
    }

    const trackA = String(a.track_name || '').trim()
    const trackB = String(b.track_name || '').trim()

    return trackA.localeCompare(trackB, 'ko')
  })

  return sorted.map((row, idx) => ({
    ...row,
    seq_no: idx + 1
  }))
}

export function normalizeUnivName(name) {
  if (!name) return ''
  let clean = String(name).trim()

  const UNIV_MAP = {
    '서울대': '서울대학교',
    '연세대': '연세대학교',
    '고려대': '고려대학교',
    '성균관대': '성균관대학교',
    '한양대': '한양대학교',
    '서강대': '서강대학교',
    '이화여대': '이화여자대학교',
    '이화대': '이화여자대학교',
    '중앙대': '중앙대학교',
    '경희대': '경희대학교',
    '한국외대': '한국외국어대학교',
    '외대': '한국외국어대학교',
    '서울시립대': '서울시립대학교',
    '시립대': '서울시립대학교',
    '건국대': '건국대학교',
    '동국대': '동국대학교',
    '홍익대': '홍익대학교',
    '국민대': '국민대학교',
    '숭실대': '숭실대학교',
    '세종대': '세종대학교',
    '단국대': '단국대학교',
    '아주대': '아주대학교',
    '인하대': '인하대학교',
    '가톨릭대': '가톨릭대학교',
    '명지대': '명지대학교',
    '상명대': '상명대학교',
    '가천대': '가천대학교',
    '인천대': '인천대학교',
    '경기대': '경기대학교',
    '수원대': '수원대학교',
    '한성대': '한성대학교',
    '서경대': '서경대학교',
    '삼육대': '삼육대학교',
    '서울여대': '서울여자대학교',
    '덕성여대': '덕성여자대학교',
    '동덕여대': '동덕여자대학교',
    '성신여대': '성신여자대학교',
    '한국공학대': '한국공학대학교',
    '한국항공대': '한국항공대학교',
    '한양대(에리카)': '한양대학교(ERICA)',
    '한양대(ERICA)': '한양대학교(ERICA)',
    '한국외대(글로벌)': '한국외국어대학교(글로벌)',
    '중앙대(다빈치)': '중앙대학교(다빈치)',
  }

  if (UNIV_MAP[clean]) return UNIV_MAP[clean]

  if (clean.endsWith('대') && !clean.endsWith('대학교')) {
    return clean + '학교'
  }

  return clean
}
