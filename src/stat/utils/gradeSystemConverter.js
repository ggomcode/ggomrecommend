/**
 * 내신 9등급제 ↔ 5등급제(2028 대입 개편) 누적 백분위 기반 환산 및 산점도 축/색상 유틸리티
 */

// 9등급제 표준 누적 백분위 경계 (정수 k등급을 해당 등급 구간의 중앙에 배치, .5를 등급 경계로 보간)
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

// 5등급제 표준 누적 백분위 경계 (1등급 10%, 2등급 24%, 3등급 32%, 4등급 24%, 5등급 10%)
const GRADE_5_CURVE = [
  { grade: 1.0, pct: 0 },
  { grade: 1.5, pct: 10 },
  { grade: 2.5, pct: 34 },
  { grade: 3.5, pct: 66 },
  { grade: 4.5, pct: 90 },
  { grade: 5.0, pct: 100 }
]

/**
 * 9등급제 차트 상단 구간 라벨 및 세로 경계선 정의 (선형 1.0~9.0 축 기준: .5 경계선, 정수 등급 중앙선)
 */
export const NINE_GRADE_BANDS = [
  { grade: 1, label: '1등급대', ratioText: '4%', startPct: 0, endPct: 6.25, midPct: 3.125 },
  { grade: 2, label: '2등급대', ratioText: '7%', startPct: 6.25, endPct: 18.75, midPct: 12.5 },
  { grade: 3, label: '3등급대', ratioText: '12%', startPct: 18.75, endPct: 31.25, midPct: 25 },
  { grade: 4, label: '4등급대', ratioText: '17%', startPct: 31.25, endPct: 43.75, midPct: 37.5 },
  { grade: 5, label: '5등급대', ratioText: '20%', startPct: 43.75, endPct: 56.25, midPct: 50 },
  { grade: 6, label: '6등급대', ratioText: '17%', startPct: 56.25, endPct: 68.75, midPct: 62.5 },
  { grade: 7, label: '7등급대', ratioText: '12%', startPct: 68.75, endPct: 81.25, midPct: 75 },
  { grade: 8, label: '8등급대', ratioText: '7%', startPct: 81.25, endPct: 93.75, midPct: 87.5 },
  { grade: 9, label: '9등급대', ratioText: '4%', startPct: 93.75, endPct: 100, midPct: 96.875 }
]

export const NINE_GRADE_DIVIDERS = [6.25, 18.75, 31.25, 43.75, 56.25, 68.75, 81.25, 93.75]
export const NINE_GRADE_MIDPOINTS = [12.5, 25, 37.5, 50, 62.5, 75, 87.5]

/**
 * 5등급제 차트 상단 눈금 및 세로 경계선 정의 (구간 폭이 누적 % 비율과 일치)
 */
export const FIVE_GRADE_BANDS = [
  { grade: 1, label: '1등급대', ratioText: '10%', startPct: 0, endPct: 10, midPct: 5 },
  { grade: 2, label: '2등급대', ratioText: '24%', startPct: 10, endPct: 34, midPct: 22 },
  { grade: 3, label: '3등급대', ratioText: '32%', startPct: 34, endPct: 66, midPct: 50 },
  { grade: 4, label: '4등급대', ratioText: '24%', startPct: 66, endPct: 90, midPct: 78 },
  { grade: 5, label: '5등급대', ratioText: '10%', startPct: 90, endPct: 100, midPct: 95 }
]

export const FIVE_GRADE_DIVIDERS = [10, 34, 66, 90]
export const FIVE_GRADE_MIDPOINTS = [5, 22, 50, 78, 95]

/**
 * 5개년 누적 시 기준 학년도와의 연도 차(0~4)에 따른 동일 톤 단계별 색상 팔레트
 */
export const MULTI_YEAR_COLOR_PALETTES = {
  pass: ['#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe'],
  stage1: ['#059669', '#10b981', '#34d399', '#6ee7b7', '#a7f3d0'],
  fail: ['#e11d48', '#f43f5e', '#fb7185', '#fda4af', '#fecdd3']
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
  const leftPct = ((displayGrade - 1.0) / 8.0) * 100
  return {
    rawGrade: Number(g.toFixed(2)),
    displayGrade,
    sourceSystem,
    targetSystem: '9',
    wasConverted: sourceSystem !== '9',
    percentile: Number(pct.toFixed(1)),
    leftPct: Math.max(0, Math.min(100, leftPct))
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
