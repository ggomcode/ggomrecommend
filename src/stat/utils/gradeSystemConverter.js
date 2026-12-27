/**
 * 내신 9등급제 ↔ 5등급제(2028 대입 개편) 누적 백분위 기반 환산 및 산점도 축/색상 유틸리티
 */

// 9등급제 표준 누적 백분위 곡선 (1등급 0% ~ 9등급 100%, 각 등급의 .5를 누적 비율 경계로 보간)
const GRADE_9_CURVE = [
  { grade: 1.0, pct: 0 },
  { grade: 1.5, pct: 4 },
  { grade: 2.5, pct: 11 },
  { grade: 3.5, pct: 23 },
  { grade: 4.5, pct: 40 },
  { grade: 5.5, pct: 60 },
  { grade: 6.5, pct: 77 },
  { grade: 7.5, pct: 89 },
  { grade: 8.5, pct: 96 },
  { grade: 9.0, pct: 100 }
]

// 5등급제 표준 누적 백분위 곡선 (1등급 0% ~ 5등급 100%, 10/24/32/24/10% 경계)
const GRADE_5_CURVE = [
  { grade: 1.0, pct: 0 },
  { grade: 1.5, pct: 10 },
  { grade: 2.5, pct: 34 },
  { grade: 3.5, pct: 66 },
  { grade: 4.5, pct: 90 },
  { grade: 5.0, pct: 100 }
]

/**
 * 9등급제 차트 상단 눈금(1~9, 양끝 0%~100%) 및 각 등급 비율 구간(4/7/12/17/20/17/12/7/4%) 정의
 */
export const NINE_GRADE_BANDS = [
  { grade: 1, label: '1', tickPct: 0, ratioText: '4%', startPct: 0, endPct: 4 },
  { grade: 2, label: '2', tickPct: 7.5, ratioText: '7%', startPct: 4, endPct: 11 },
  { grade: 3, label: '3', tickPct: 17, ratioText: '12%', startPct: 11, endPct: 23 },
  { grade: 4, label: '4', tickPct: 31.5, ratioText: '17%', startPct: 23, endPct: 40 },
  { grade: 5, label: '5', tickPct: 50, ratioText: '20%', startPct: 40, endPct: 60 },
  { grade: 6, label: '6', tickPct: 68.5, ratioText: '17%', startPct: 60, endPct: 77 },
  { grade: 7, label: '7', tickPct: 83, ratioText: '12%', startPct: 77, endPct: 89 },
  { grade: 8, label: '8', tickPct: 92.5, ratioText: '7%', startPct: 89, endPct: 96 },
  { grade: 9, label: '9', tickPct: 100, ratioText: '4%', startPct: 96, endPct: 100 }
]

// 실선: 내부 정수 등급 위치 (2~8, 양끝 0%·100%는 차트 외곽 테두리), 점선: .5 등급 누적 경계 (1.5~8.5)
export const NINE_GRADE_DIVIDERS = [7.5, 17, 31.5, 50, 68.5, 83, 92.5]
export const NINE_GRADE_MIDPOINTS = [4, 11, 23, 40, 60, 77, 89, 96]

/**
 * 5등급제 차트 상단 눈금(1~5, 양끝 0%~100%) 및 각 등급 비율 구간(10/24/32/24/10%) 정의
 */
export const FIVE_GRADE_BANDS = [
  { grade: 1, label: '1', tickPct: 0, ratioText: '10%', startPct: 0, endPct: 10 },
  { grade: 2, label: '2', tickPct: 22, ratioText: '24%', startPct: 10, endPct: 34 },
  { grade: 3, label: '3', tickPct: 50, ratioText: '32%', startPct: 34, endPct: 66 },
  { grade: 4, label: '4', tickPct: 78, ratioText: '24%', startPct: 66, endPct: 90 },
  { grade: 5, label: '5', tickPct: 100, ratioText: '10%', startPct: 90, endPct: 100 }
]

// 실선: 내부 정수 등급 위치 (2~4, 양끝 0%·100%는 차트 외곽 테두리), 점선: .5 등급 누적 경계 (1.5~4.5)
export const FIVE_GRADE_DIVIDERS = [22, 50, 78]
export const FIVE_GRADE_MIDPOINTS = [10, 34, 66, 90]

// 하위권 확대 시작점: 9등급제 5~9등급 (50% ~ 100%), 5등급제 3~5등급 (50% ~ 100%)
export const LOW_TIER_ZOOM_STARTS = { '9': 50, '5': 50 }

export const TOP_TIER_ZOOM_LIMITS = {
  '9': 50, // 9등급제 상위권 확대: 1~5등급 (0% ~ 50%)
  '5': 50  // 5등급제 상위권 확대: 1~3등급 (0% ~ 50%)
}

/**
 * 등급제('9'|'5') 및 확대 구간에 따른 축 눈금/선/백분위 범위 반환
 * @param zoom false(전체) | true·'top'(상위권 1~5 / 1~3.5등급) | 'low'(하위권 5~9 / 3.5~5등급)
 *   → fromPct ~ limitPct 구간을 0~100% 폭으로 펼침
 */
export function getScatterAxisConfig(targetGradeSystem = '9', zoom = false) {
  const zoomTopTier = zoom === true || zoom === 'top'
  const isFive = targetGradeSystem === '5'
  const baseBands = isFive ? FIVE_GRADE_BANDS : NINE_GRADE_BANDS
  const baseDividers = isFive ? FIVE_GRADE_DIVIDERS : NINE_GRADE_DIVIDERS
  const baseMidpoints = isFive ? FIVE_GRADE_MIDPOINTS : NINE_GRADE_MIDPOINTS

  if (zoom === 'low') {
    const fromPct = isFive ? LOW_TIER_ZOOM_STARTS['5'] : LOW_TIER_ZOOM_STARTS['9']
    const sc = (pct) => Number((((pct - fromPct) / (100 - fromPct)) * 100).toFixed(4))
    const bands = baseBands.filter((b) => b.tickPct >= fromPct).map((b) => ({ ...b, tickPct: sc(b.tickPct) }))
    return {
      bands,
      dividers: baseDividers.filter((d) => d > fromPct && d < 100).map(sc),
      midpoints: baseMidpoints.filter((m) => m > fromPct).map(sc),
      fromPct,
      limitPct: 100,
      overflowLabel: isFive ? '3등급 미만' : '5등급 미만'
    }
  }

  if (!zoomTopTier) {
    return {
      bands: baseBands,
      dividers: baseDividers,
      midpoints: baseMidpoints,
      fromPct: 0,
      limitPct: 100,
      overflowLabel: ''
    }
  }

  const limitPct = isFive ? TOP_TIER_ZOOM_LIMITS['5'] : TOP_TIER_ZOOM_LIMITS['9']
  const scale = (pct) => Number(((pct / limitPct) * 100).toFixed(4))

  const bands = baseBands
    .filter((b) => b.tickPct <= limitPct)
    .map((b) => ({ ...b, tickPct: scale(b.tickPct) }))


  const dividers = baseDividers.filter((d) => d > 0 && d < limitPct).map(scale)

  const midpoints = baseMidpoints.filter((m) => m < limitPct).map(scale)

  return {
    bands,
    dividers,
    midpoints,
    fromPct: 0,
    limitPct,
    overflowLabel: isFive ? '3등급 초과' : '5등급 초과'
  }
}

/**
 * 5개년 누적 시 기준 학년도와의 연도 차(0~4)에 따른 동일 톤 단계별 색상 팔레트
 */
export const MULTI_YEAR_COLOR_PALETTES = {
  pass: ['#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe'],
  pass_stage1: ['#059669', '#10b981', '#34d399', '#6ee7b7', '#a7f3d0'],
  stage1: ['#059669', '#10b981', '#34d399', '#6ee7b7', '#a7f3d0'],
  fail: ['#e11d48', '#f43f5e', '#fb7185', '#fda4af', '#fecdd3'],
  // 예비 번호를 받은 뒤 결과: 보라(바로 지원) / 남색(1차 합격 후). 파랑·초록·빨강과 겹치지 않게 보라는 밝은 쪽, 남색은 어두운 쪽 계열
  wait_pass: ['#7c3aed', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe'],
  wait_fail: ['#7c3aed', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe'],
  wait_pending: ['#7c3aed', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe'],
  wait_s1_pass: ['#312e81', '#3730a3', '#4338ca', '#6366f1', '#818cf8'],
  wait_s1_fail: ['#312e81', '#3730a3', '#4338ca', '#6366f1', '#818cf8']
}

export const MULTI_YEAR_LEGEND_PALETTE = ['#1e40af', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd']

function interpolateCurve(points, fromKey, toKey, value) {
  if (!points || points.length === 0) return value
  const first = points[0]
  const last = points[points.length - 1]
  if (value <= first[fromKey]) return first[toKey]
  if (value >= last[fromKey]) return last[toKey]

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]
    const p2 = points[i + 1]
    if (value >= p1[fromKey] && value <= p2[fromKey]) {
      const span = p2[fromKey] - p1[fromKey]
      if (span === 0) return p1[toKey]
      const ratio = (value - p1[fromKey]) / span
      return p1[toKey] + ratio * (p2[toKey] - p1[toKey])
    }
  }
  return last[toKey]
}

/**
 * 대입 학년도 기준 기본 내신 등급제 반환
 * - 2027학년도 대입 이하(= 2026학년도 학사): 9등급제 ('9')
 * - 2028학년도 대입 이상(= 2027학년도 학사~): 5등급제 ('5')
 */
export function getDefaultGradeSystemForYear(academicYear) {
  const y = Number(academicYear)
  if (!isNaN(y) && y >= 2028) return '5'
  return '9'
}

export function grade9ToPercentile(g9) {
  const clamped = Math.max(1.0, Math.min(9.0, Number(g9)))
  return interpolateCurve(GRADE_9_CURVE, 'grade', 'pct', clamped)
}

export function grade5ToPercentile(g5) {
  const clamped = Math.max(1.0, Math.min(5.0, Number(g5)))
  return interpolateCurve(GRADE_5_CURVE, 'grade', 'pct', clamped)
}

export function percentileToGrade5(pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct)))
  return Number(interpolateCurve(GRADE_5_CURVE, 'pct', 'grade', clamped).toFixed(2))
}

export function percentileToGrade9(pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct)))
  return Number(interpolateCurve(GRADE_9_CURVE, 'pct', 'grade', clamped).toFixed(2))
}

/**
 * 지원 레코드의 원내신 등급을 목표 표시 등급제('9' 또는 '5') 기준 좌표 및 표시 등급으로 변환
 */
export function resolveScatterPointPosition(rawGrade, sourceAcademicYear, targetGradeSystem = '9') {
  const g = Number(rawGrade)
  if (isNaN(g) || g < 1.0 || g > 9.0) return null

  // 2028학년도 이상이라도 5.0을 초과하는 수치가 들어오면 안전하게 9등급제 원자료로 간주
  let sourceSystem = getDefaultGradeSystemForYear(sourceAcademicYear)
  if (sourceSystem === '5' && g > 5.0) {
    sourceSystem = '9'
  }

  const pct = sourceSystem === '5' ? grade5ToPercentile(g) : grade9ToPercentile(g)

  if (targetGradeSystem === '5') {
    const displayGrade = sourceSystem === '5' ? Number(g.toFixed(2)) : percentileToGrade5(pct)
    return {
      rawGrade: Number(g.toFixed(2)),
      displayGrade,
      sourceSystem,
      targetSystem: '5',
      wasConverted: sourceSystem !== '5',
      percentile: Number(pct.toFixed(1)),
      leftPct: Math.max(0, Math.min(100, pct))
    }
  }

  const displayGrade = sourceSystem === '9' ? Number(g.toFixed(2)) : percentileToGrade9(pct)
  return {
    rawGrade: Number(g.toFixed(2)),
    displayGrade,
    sourceSystem,
    targetSystem: '9',
    wasConverted: sourceSystem !== '9',
    percentile: Number(pct.toFixed(1)),
    leftPct: Math.max(0, Math.min(100, pct))
  }
}

/**
 * 최근 5개년 누적 시 도형 종류와 기준 연도 대비 경과 연수(0~4)로 표시 색상 반환
 */
export function getMultiYearMarkerColor(markerType, baseYear, itemYear) {
  const palette = MULTI_YEAR_COLOR_PALETTES[markerType] || MULTI_YEAR_COLOR_PALETTES.fail
  const diff = Math.max(0, Math.min(palette.length - 1, Number(baseYear) - Number(itemYear || baseYear)))
  return palette[diff]
}
