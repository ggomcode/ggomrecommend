import { ref, computed, reactive, shallowReactive, markRaw } from 'vue'
import { useLoginStore } from '../../stores/loginStore.js'
// 2027 원장은 Supabase 에서 읽음 (앱 안에는 두지 않음)
const rawAppsData = []
export { rawAppsData }
import { SENIOR_BENCHMARK_APPLICATIONS } from '../data/seniorBenchmarkApplications.js'
import { MULTI_YEAR_STATS, computeYearMultiYearStats } from '../data/multiYearStats.js'
import { onlyEntered, inputRateOf } from '../utils/passRate.js'
import {
  fetchAndParseKcueYearData,
  fetchBasicSchoolStats,
  STANDARD_KCUE_YEARS,
  getActualGoogleSheetTabs,
  fetchAndParseKcueMockData,
  groupMockRecordsByStudent,
  DEFAULT_CSAT_PASS_RATE_BENCHMARK,
  latestSheetSyncedAt
} from '../../api/statApi.js'
import { supabase } from '../../utils/supabaseClient'
import { schoolName } from '../../utils/schoolConfig'
import officialStatsData from '../data/officialStats.json'
import * as XLSX from 'xlsx'
import {
  MASK_MODES,
  adminMaskMode,
  cycleAdminMaskMode,
  adminMaskToggle,
  maskName,
  maskStudentGradeClass,
  maskShortClassNum,
  maskClassBadge,
  maskGpa,
  isFullMaskActive,
  adminMaskLabel,
  adminMaskTooltip,
  isStatSimpleSecretContext
} from '../../utils/maskUtils'

/**
 * 대입 학년도 자동 계산 규칙:
 * 오늘 날짜가 3월 1일 ~ 이듬해 2월 말일이면 다음 연도 대입학년도로 계산 (최소 2027학년도 보장)
 * 예: 2026년 3월 1일 ~ 2027년 2월 28일 -> '2027'학년도 대입, 2027년 3월 1일 00:00(한국시간)부터 '2028'
 * (기기 시간대와 무관하게 한국시간 기준으로 전환)
 */
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import { getClassStudentCounts } from '../../api/schoolClassesApi.js'
import { admissionTypeGroup } from '../utils/admissionTypeGroup.js'
export { getCurrentAcademicYear }

/**
 * 특정 학년의 대입 학년도 계산:
 * - 3학년 (기본): getCurrentAcademicYear() (예: 2026.11 기준 '2027', 2027.05 기준 '2028')
 * - 2학년: 기본 대입학년도 + 1년 (예: 2026.11 기준 '2028', 2027.05 기준 '2029')
 * - 1학년: 기본 대입학년도 + 2년 (예: 2026.11 기준 '2029', 2027.05 기준 '2030')
 */
export function getGradeAdmissionYear(grade = 3, date = new Date()) {
  const base = Number(getCurrentAcademicYear(date))
  const g = Number(grade)
  if (g === 2) return String(base + 1)
  if (g === 1) return String(base + 2)
  return String(base)
}

/**
 * 모집시기 및 대학구분 필터 옵션
 */
export const SCOPE_OPTIONS = [
  { value: 'ALL', label: '전체(수시+정시)', period: 'ALL', schoolType: 'ALL' },
  { value: 'SUSI_ALL', label: '수시 전체', period: '수시', schoolType: 'ALL' },
  { value: 'JUNGSI_ALL', label: '정시 전체', period: '정시', schoolType: 'ALL' },
  { value: 'SUSI_UNIV', label: '수시 일반대', period: '수시', schoolType: '일반대' },
  { value: 'JUNGSI_UNIV', label: '정시 일반대', period: '정시', schoolType: '일반대' },
  { value: 'SUSI_COLLEGE', label: '수시 전문대', period: '수시', schoolType: '전문대' },
  { value: 'JUNGSI_COLLEGE', label: '정시 전문대', period: '정시', schoolType: '전문대' }
]

// Global state
export const applications = ref([])
const officialStats = ref(officialStatsData)

// 학생별 모의고사 성적 전역 상태 (2027모의가채점 탭 연계)
export const mockExamRecords = ref([])
export const studentMockExamsMap = ref(new Map())
export const isLoadingMockExams = ref(false)
export const currentMockLoadedYear = ref(null)

// 수능최저 시트(2027수능최저, 2028수능최저) 전역 상태
export const csatMinScoreTable = ref([])
export const isLoadingCsatMinScore = ref(false)
export const loadedCsatMinScoreYear = ref('')

// [신규] '수능최저충족률' 시트 전역 상태 및 로더
export const csatPassRateTable = ref([])
export const isLoadingCsatPassRate = ref(false)

// [신규] 대입통계시스템 전체 AI 심층 분석 리포트 전역 상태
export const comprehensiveAiReport = ref(null)
export const isLoadingComprehensiveAiReport = ref(false)

/**
 * Supabase DB에서 대입통계시스템 전체 AI 심층 분석 리포트를 비동기 로드
 */
export async function loadComprehensiveAiReport(academicYear, forceReload = false) {
  const yr = String(academicYear || selectedAcademicYear?.value || '2027')
  if (!forceReload && comprehensiveAiReport.value && comprehensiveAiReport.value.academicYear === yr) {
    return comprehensiveAiReport.value
  }
  isLoadingComprehensiveAiReport.value = true
  try {
    const { fetchComprehensiveAiReport } = await import('../../api/geminiApi.js')
    const report = await fetchComprehensiveAiReport(yr)
    comprehensiveAiReport.value = report
    return report
  } catch (err) {
    console.warn(`[useStatData] 전체 AI 분석 리포트(${yr}) 로드 실패:`, err)
    comprehensiveAiReport.value = null
    return null
  } finally {
    isLoadingComprehensiveAiReport.value = false
  }
}

/**
 * 구글 시트 '수능최저충족률' 탭의 실제 통계 데이터를 비동기 로드
 */
export async function loadCsatPassRateData(forceReload = false) {
  if (!forceReload && csatPassRateTable.value.length > 0) {
    return csatPassRateTable.value
  }
  isLoadingCsatPassRate.value = true
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const { fetchCsatPassRateTable } = await import('../../api/statApi.js')
    const records = await fetchCsatPassRateTable(sheetId, forceReload)
    if (records && records.length > 0) {
      csatPassRateTable.value = records
      console.log(`[useStatData] '수능최저충족률' 데이터 ${records.length}건 로드 완료`)
    }
    return records
  } catch (err) {
    console.warn(`[useStatData] '수능최저충족률' 데이터 로드 실패:`, err)
    return []
  } finally {
    isLoadingCsatPassRate.value = false
  }
}

/**
 * 구글 시트 '{year}수능최저' 탭의 정규화 데이터를 비동기 로드
 */
export async function loadCsatMinScoreData(year = '2027', forceReload = false) {
  if (!forceReload && csatMinScoreTable.value.length > 0 && loadedCsatMinScoreYear.value === year) {
    return csatMinScoreTable.value
  }
  isLoadingCsatMinScore.value = true
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const { fetchCsatMinScoreTable } = await import('../../api/statApi.js')
    const records = await fetchCsatMinScoreTable(sheetId, year, forceReload)
    if (records && records.length > 0) {
      csatMinScoreTable.value = records
      loadedCsatMinScoreYear.value = year
      console.log(`[useStatData] '${year}수능최저' 데이터 ${records.length}건 로드 완료`)
    }
    return records
  } catch (err) {
    console.warn(`[useStatData] '${year}수능최저' 데이터 로드 실패:`, err)
    return []
  } finally {
    isLoadingCsatMinScore.value = false
  }
}

/**
 * 구글 시트 모의고사 탭의 성적 데이터를 비동기 로드 및 복호화
 * @param {boolean} forceReload 강제 재로드 여부
 * @param {string|null} targetYear 대상 대입학년도 (미지정 시 selectedAcademicYear 사용)
 */
export async function loadMockExamData(forceReload = false, targetYear = null) {
  const yr = targetYear ? String(targetYear) : (selectedAcademicYear?.value || '2027')
  // 합격자 간단 통계 Secret 링크: 모의고사 성적은 화면에 안 쓰고 서버도 이 링크에는 내주지 않음
  if (isStatSimpleSecretContext()) return []
  if (!forceReload && mockExamRecords.value.length > 0 && String(currentMockLoadedYear.value) === yr) {
    return mockExamRecords.value
  }
  isLoadingMockExams.value = true
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const records = await fetchAndParseKcueMockData(sheetId, null, null, forceReload, yr)
    currentMockLoadedYear.value = yr
    if (records && records.length > 0) {
      mockExamRecords.value = records
      studentMockExamsMap.value = groupMockRecordsByStudent(records)
      console.log(`[useStatData] ${yr}대입 모의고사 성적 ${records.length}건 로드 완료 (학생수: ${studentMockExamsMap.value.size}명)`)
    } else {
      mockExamRecords.value = []
      studentMockExamsMap.value = new Map()
    }
    return records || []
  } catch (err) {
    console.warn(`[useStatData] ${yr}대입 모의고사 성적 로드 실패:`, err)
    mockExamRecords.value = []
    studentMockExamsMap.value = new Map()
    return []
  } finally {
    isLoadingMockExams.value = false
  }
}

// ==========================================================
// 📈 3개년 코호트 모의고사 성적 추적 & 비교분석 상태 및 로더
// ==========================================================
export const cohortTrackingData = ref({
  currentGrade: 2,
  admissionYear: '2028',
  academicSchoolYear: '2026',
  sheetsInfo: [],
  recordsByGrade: { 1: [], 2: [], 3: [] },
  studentsTimeline: [],
  summary: {
    totalStudents: 0,
    trackedMultiYearCount: 0,
    improvedCount: 0,
    maintainedCount: 0,
    declinedCount: 0,
    grade1Avg: { kor: '-', math: '-', eng: '-', inq: '-', hist: '-', overall: '-' },
    grade2Avg: { kor: '-', math: '-', eng: '-', inq: '-', hist: '-', overall: '-' },
    grade3Avg: { kor: '-', math: '-', eng: '-', inq: '-', hist: '-', overall: '-' },
    deltas: { kor: null, math: null, eng: null, inq: null, overall: null }
  }
})
export const isLoadingCohortTracking = ref(false)

/**
 * 코호트 모의고사 성적 데이터 비동기 로드 및 비교분석
 * - 고2(2028대입): 고1(2026모의결과) ➔ 고2(2027모의결과) 2개년 성적만 비교 (고3 때는 고3 메뉴 사용)
 * - 고1(2029대입): 해당 학년도 고1(2027모의결과) 모의고사 성적만 회차별 분석 (내년에 고2가 되면 고2 메뉴 사용)
 * @param {number} targetGrade 현재 학년 (2: 고2 - 2028대입, 1: 고1 - 2029대입)
 * @param {boolean} forceReload 강제 재로드 여부
 */
export async function loadCohortMockTracking(targetGrade = 2, forceReload = false) {
  isLoadingCohortTracking.value = true
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const baseSchoolYear = Number(getCurrentAcademicYear()) - 1 // 2026

    let yearConfigs = []
    let admYear = ''

    if (Number(targetGrade) === 2) {
      admYear = String(baseSchoolYear + 2) // '2028'
      const g1Year = String(baseSchoolYear) // '2026'
      const g2Year = String(baseSchoolYear + 1) // '2027'
      yearConfigs = [
        { 
          gradeNum: 1, 
          label: '고1 성적', 
          examTitle: `${Number(baseSchoolYear) - 1}년 전국연합`, 
          year: g1Year, 
          tabName: `${g1Year}모의결과` 
        },
        { 
          gradeNum: 2, 
          label: '고2 성적(현재)', 
          examTitle: `${baseSchoolYear}년 전국연합`, 
          year: g2Year, 
          tabName: `${g2Year}모의결과` 
        }
      ]
    } else {
      // 고1의 경우 해당 학년도 고1 성적만 단일 연동
      admYear = String(baseSchoolYear + 3) // '2029'
      const g1Year = String(baseSchoolYear + 1) // '2027'
      yearConfigs = [
        { 
          gradeNum: 1, 
          label: '고1 성적(현재)', 
          examTitle: `${baseSchoolYear}년 전국연합`, 
          year: g1Year, 
          tabName: `${g1Year}모의결과` 
        }
      ]
    }

    const sheetsInfo = []
    const recordsByGrade = { 1: [], 2: [] }

    for (const conf of yearConfigs) {
      try {
        const records = await fetchAndParseKcueMockData(sheetId, null, null, forceReload, conf.year)
        let gradeMatched = []

        if (records && records.length > 0) {
          if (conf.gradeNum === 1) {
            // 해당 시트에서 1학년 데이터만 정확히 선별
            gradeMatched = records.filter(r => Number(r.grade) === 1)
            gradeMatched.forEach(r => {
              recordsByGrade[1].push({ ...r, cohortGrade: 1, sheetYear: conf.year })
            })
          } else if (conf.gradeNum === 2) {
            // '2027모의결과' 등 대상 시트에서 2학년 데이터만 정확히 선별 (다른 학년 데이터 절대 제외)
            gradeMatched = records.filter(r => Number(r.grade) === 2)
            gradeMatched.forEach(r => {
              recordsByGrade[2].push({ ...r, cohortGrade: 2, sheetYear: conf.year })
            })
          }
        }

        const count = gradeMatched.length
        sheetsInfo.push({
          grade: conf.gradeNum,
          label: conf.label,
          examTitle: conf.examTitle,
          year: conf.year,
          tabName: conf.tabName,
          count,
          status: count > 0 ? 'connected' : 'empty'
        })
      } catch (err) {
        sheetsInfo.push({
          grade: conf.gradeNum,
          label: conf.label,
          examTitle: conf.examTitle,
          year: conf.year,
          tabName: conf.tabName,
          count: 0,
          status: 'empty'
        })
      }
    }

    // 학생별 타임라인 매핑 (이름 기준)
    const studentMap = new Map()

    const addRecordToStudent = (r, gNum) => {
      const name = String(r.name || '').trim()
      if (!name) return
      if (!studentMap.has(name)) {
        studentMap.set(name, {
          name,
          classNum: r.classNum || '',
          studentNum: r.studentNum || '',
          grade1Exams: [],
          grade2Exams: []
        })
      }
      const st = studentMap.get(name)
      if (r.classNum) st.classNum = r.classNum
      if (r.studentNum) st.studentNum = r.studentNum
      if (gNum === 1) st.grade1Exams.push(r)
      else if (gNum === 2) st.grade2Exams.push(r)
    }

    recordsByGrade[1].forEach(r => addRecordToStudent(r, 1))
    if (recordsByGrade[2]) {
      recordsByGrade[2].forEach(r => addRecordToStudent(r, 2))
    }

    // 평균 등급 계산 헬퍼
    const calcAvg = (exams, key) => {
      const valid = exams.map(e => e[key]).filter(v => v !== null && v !== undefined && !isNaN(v) && Number(v) > 0)
      if (valid.length === 0) return null
      const sum = valid.reduce((a, b) => a + Number(b), 0)
      return Math.round((sum / valid.length) * 100) / 100
    }

    const calcOverall = (kor, math, eng, inq1, inq2) => {
      const parts = [kor, math, eng, inq1, inq2].filter(v => v !== null && v !== undefined && !isNaN(v) && Number(v) > 0)
      if (parts.length === 0) return null
      const sum = parts.reduce((a, b) => a + Number(b), 0)
      return Math.round((sum / parts.length) * 100) / 100
    }

    const studentsTimeline = []
    let improvedCount = 0
    let maintainedCount = 0
    let declinedCount = 0
    let trackedMultiYearCount = 0

    studentMap.forEach((st) => {
      const sortExams = (arr) => arr.sort((a, b) => (Number(a.monthOrder) || 0) - (Number(b.monthOrder) || 0))
      st.grade1Exams = sortExams(st.grade1Exams)
      st.grade2Exams = sortExams(st.grade2Exams)

      // 고1 평균
      const g1Kor = calcAvg(st.grade1Exams, 'korGrade')
      const g1Math = calcAvg(st.grade1Exams, 'mathGrade')
      const g1Eng = calcAvg(st.grade1Exams, 'engGrade')
      const g1Hist = calcAvg(st.grade1Exams, 'histGrade')
      const g1Inq1 = calcAvg(st.grade1Exams, 'inq1Grade')
      const g1Inq2 = calcAvg(st.grade1Exams, 'inq2Grade')
      const g1Inq = (g1Inq1 && g1Inq2) ? Math.round(((g1Inq1 + g1Inq2) / 2) * 100) / 100 : (g1Inq1 || g1Inq2 || null)
      const g1Overall = calcOverall(g1Kor, g1Math, g1Eng, g1Inq1, g1Inq2)

      // 고2 평균
      const g2Kor = calcAvg(st.grade2Exams, 'korGrade')
      const g2Math = calcAvg(st.grade2Exams, 'mathGrade')
      const g2Eng = calcAvg(st.grade2Exams, 'engGrade')
      const g2Hist = calcAvg(st.grade2Exams, 'histGrade')
      const g2Inq1 = calcAvg(st.grade2Exams, 'inq1Grade')
      const g2Inq2 = calcAvg(st.grade2Exams, 'inq2Grade')
      const g2Inq = (g2Inq1 && g2Inq2) ? Math.round(((g2Inq1 + g2Inq2) / 2) * 100) / 100 : (g2Inq1 || g2Inq2 || null)
      const g2Overall = calcOverall(g2Kor, g2Math, g2Eng, g2Inq1, g2Inq2)

      // 고1 ➔ 고2 비교
      let deltaOverall = null
      let trend = 'SINGLE'
      if (g1Overall !== null && g2Overall !== null) {
        trackedMultiYearCount++
        deltaOverall = Math.round((g1Overall - g2Overall) * 100) / 100
        if (deltaOverall >= 0.1) {
          trend = 'UP'
          improvedCount++
        } else if (deltaOverall <= -0.1) {
          trend = 'DOWN'
          declinedCount++
        } else {
          trend = 'SAME'
          maintainedCount++
        }
      }

      const calcDelta = (b, c) => (b !== null && c !== null) ? Math.round((b - c) * 100) / 100 : null

      studentsTimeline.push({
        ...st,
        g1: { kor: g1Kor, math: g1Math, eng: g1Eng, hist: g1Hist, inq: g1Inq, overall: g1Overall },
        g2: { kor: g2Kor, math: g2Math, eng: g2Eng, hist: g2Hist, inq: g2Inq, overall: g2Overall },
        deltas: {
          kor: calcDelta(g1Kor, g2Kor),
          math: calcDelta(g1Math, g2Math),
          eng: calcDelta(g1Eng, g2Eng),
          inq: calcDelta(g1Inq, g2Inq),
          overall: deltaOverall
        },
        trend
      })
    })

    studentsTimeline.sort((a, b) => {
      const cA = Number(a.classNum) || 99
      const cB = Number(b.classNum) || 99
      if (cA !== cB) return cA - cB
      const nA = Number(a.studentNum) || 99
      const nB = Number(b.studentNum) || 99
      return nA - nB
    })

    const cohortAvg = (items, path) => {
      const vals = items.map(it => path(it)).filter(v => v !== null && v !== undefined && !isNaN(v))
      if (vals.length === 0) return '-'
      const sum = vals.reduce((a, b) => a + Number(b), 0)
      return (sum / vals.length).toFixed(2)
    }

    const g1Avg = {
      kor: cohortAvg(studentsTimeline, s => s.g1.kor),
      math: cohortAvg(studentsTimeline, s => s.g1.math),
      eng: cohortAvg(studentsTimeline, s => s.g1.eng),
      inq: cohortAvg(studentsTimeline, s => s.g1.inq),
      hist: cohortAvg(studentsTimeline, s => s.g1.hist),
      overall: cohortAvg(studentsTimeline, s => s.g1.overall)
    }

    const g2Avg = {
      kor: cohortAvg(studentsTimeline, s => s.g2.kor),
      math: cohortAvg(studentsTimeline, s => s.g2.math),
      eng: cohortAvg(studentsTimeline, s => s.g2.eng),
      inq: cohortAvg(studentsTimeline, s => s.g2.inq),
      hist: cohortAvg(studentsTimeline, s => s.g2.hist),
      overall: cohortAvg(studentsTimeline, s => s.g2.overall)
    }

    const cohortDelta = (a1, a2) => {
      if (a1 === '-' || a2 === '-') return null
      return Math.round((Number(a1) - Number(a2)) * 100) / 100
    }

    const deltas = {
      kor: cohortDelta(g1Avg.kor, g2Avg.kor),
      math: cohortDelta(g1Avg.math, g2Avg.math),
      eng: cohortDelta(g1Avg.eng, g2Avg.eng),
      inq: cohortDelta(g1Avg.inq, g2Avg.inq),
      overall: cohortDelta(g1Avg.overall, g2Avg.overall)
    }

    cohortTrackingData.value = {
      currentGrade: Number(targetGrade),
      admissionYear: admYear,
      academicSchoolYear: String(baseSchoolYear),
      sheetsInfo,
      recordsByGrade,
      studentsTimeline,
      summary: {
        totalStudents: studentsTimeline.length,
        trackedMultiYearCount,
        improvedCount,
        maintainedCount,
        declinedCount,
        grade1Avg: g1Avg,
        grade2Avg: g2Avg,
        deltas
      }
    }

    return cohortTrackingData.value
  } catch (err) {
    console.error('[useStatData] loadCohortMockTracking error:', err)
    return null
  } finally {
    isLoadingCohortTracking.value = false
  }
}

// Academic Year State & Multi-Year Sheet Management
const currentAcademicYear = getCurrentAcademicYear() // 오늘(2026.11 기준) '2027' 대입
const savedYear = localStorage.getItem('ggs_stat_selected_year')
// 저장된 연도가 유효하고 현재 대입 학년도 이상일 때만 유지 (과거 연도이거나 유효하지 않은 경우 현재 대입 학년도로 기본 선택)
const initialYear = (savedYear && STANDARD_KCUE_YEARS.includes(savedYear) && Number(savedYear) >= Number(currentAcademicYear))
  ? savedYear
  : currentAcademicYear
const selectedAcademicYear = ref(initialYear)
localStorage.setItem('ggs_stat_selected_year', initialYear)

const selectedScope = ref(localStorage.getItem('ggs_stat_selected_scope') || 'SUSI_ALL')
const availableAcademicYears = ref([...STANDARD_KCUE_YEARS])

// 연도 및 시기별 인메모리 캐시 (예: '2027_수시', '2026_수시', '2027_정시')
const yearlyApplicationsCache = ref({})
const isLoadingYearData = ref(false)
const hasLoadedYearData = ref(false)
const yearDataError = ref(null)
const basicSchoolStats = ref({})
// 반별 3학년 학생 수 { 대입학년도: { 반: 명 } } — 학교 설정 입력값, 없으면 (지금 학년도만) 학생 관리 명단으로 셈
const classStudentCountsByYear = ref({})
async function loadClassStudentCounts(admissionYear, forceReload = false) {
  const y = String(admissionYear)
  if (!forceReload && classStudentCountsByYear.value[y]) return
  try {
    const res = await getClassStudentCounts(Number(y) - 1, 3)
    classStudentCountsByYear.value = { ...classStudentCountsByYear.value, [y]: res?.counts || {} }
  } catch (e) { /* 없으면 '-' */ }
}

let activeLoadSeq = 0
let initInFlightPromise = null

// 권한은 서버가 판단하고, 캐시는
// 나가기·로그아웃 때 resetStatSessionData() 로 비움
function syncAuthCacheState() {}

export function resetStatSessionData() {
  activeLoadSeq++
  yearlyApplicationsCache.value = {}
  applications.value = []
  yearDataError.value = null
  isLoadingYearData.value = false
  hasLoadedYearData.value = false
  initInFlightPromise = null
}

// 5개년 반응형 통계 상태 및 사용자 동기화 영구 저장소
const reactiveMultiYearStats = reactive(JSON.parse(JSON.stringify(MULTI_YEAR_STATS)))
const LOCAL_STORAGE_MULTI_YEAR_KEY = 'ggs_multi_year_custom_stats_v3'
const SUPABASE_MULTI_YEAR_CONFIG_KEY = 'multi_year_custom_stats_v3'

// 5개년 추이: 연도별 수시 원자료(행) 보관 → 상단 드롭다운 필터(학급·계열·전형·세부전형·지역)로 즉석 재집계
//  (저장된 요약 통계는 필터를 모르므로, 원자료가 있는 연도는 원자료로 다시 계산한다)
const multiYearRawRows = shallowReactive({})

function applyMultiYearMerge(parsed) {
  if (!parsed || typeof parsed !== 'object') return
  if (parsed.byYear) {
    Object.keys(parsed.byYear).forEach(y => {
      if (reactiveMultiYearStats.byYear[y]) {
        reactiveMultiYearStats.byYear[y] = {
          ...reactiveMultiYearStats.byYear[y],
          ...parsed.byYear[y]
        }
      }
    })
  }
  if (Array.isArray(parsed.targetUnivComparison)) {
    parsed.targetUnivComparison.forEach(pTarget => {
      let targetName = pTarget.groupName
      if (targetName === '설·포·연·고' || targetName === '설포연고') targetName = '설·카·포·연·고'
      if (targetName === '5대 과기원') targetName = '과기원'

      const found = reactiveMultiYearStats.targetUnivComparison.find(t => t.groupName === targetName)
      if (found) {
        found.data = { ...found.data, ...pTarget.data }
        found.avgGrade = { ...found.avgGrade, ...pTarget.avgGrade }
      }
    })
  }
}

// 로컬 스토리지에 캐시된 5개년 커스텀 통계 우선 로드
try {
  const localCached = localStorage.getItem(LOCAL_STORAGE_MULTI_YEAR_KEY)
  if (localCached) {
    applyMultiYearMerge(JSON.parse(localCached))
  }
} catch (e) {
  console.warn('Failed to parse local multi-year stats:', e)
}

// 2027년도 기본 원자료 기반 5개년 통계 자동 보정 (의치한약수 1건, 설카포연고, 과기원 정합성 보장)
try {
  const init2027 = computeYearMultiYearStats('2027', rawAppsData, null)
  if (init2027) {
    reactiveMultiYearStats.byYear['2027'] = {
      ...reactiveMultiYearStats.byYear['2027'],
      ...init2027
    }
    reactiveMultiYearStats.targetUnivComparison.forEach(t => {
      if (init2027.targetUnivSummary && init2027.targetUnivSummary[t.groupName]) {
        t.data['2027'] = init2027.targetUnivSummary[t.groupName].count
        t.avgGrade['2027'] = init2027.targetUnivSummary[t.groupName].avgGrade
      }
    })
  }
} catch (e) {
  console.warn('Failed to compute initial 2027 multi-year stats:', e)
}

// Supabase config에 등록된 5개년 통계 로드
async function loadRemoteMultiYearStats() {
  if (!supabase) return
  try {
    const { data, error } = await supabase
      .from('config')
      .select('value')
      .eq('key', SUPABASE_MULTI_YEAR_CONFIG_KEY)
      .maybeSingle()
    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      applyMultiYearMerge(parsed)
      localStorage.setItem(LOCAL_STORAGE_MULTI_YEAR_KEY, JSON.stringify({
        byYear: reactiveMultiYearStats.byYear,
        targetUnivComparison: reactiveMultiYearStats.targetUnivComparison
      }))
    }
  } catch (e) {
    console.warn('Failed to load remote multi-year stats from Supabase:', e)
  }
}

async function saveMultiYearStats() {
  const payload = {
    byYear: reactiveMultiYearStats.byYear,
    targetUnivComparison: reactiveMultiYearStats.targetUnivComparison
  }
  const strPayload = JSON.stringify(payload)
  try {
    localStorage.setItem(LOCAL_STORAGE_MULTI_YEAR_KEY, strPayload)
  } catch (e) {
    console.warn('Failed to save to localStorage:', e)
  }

  if (supabase) {
    try {
      await supabase
        .from('config')
        .upsert({ key: SUPABASE_MULTI_YEAR_CONFIG_KEY, value: strPayload }, { onConflict: 'key' })
    } catch (e) {
      console.warn('Failed to save multi-year stats to Supabase:', e)
    }
  }
}

// 공식 통계 요약 헬퍼: 구글 시트 '기본통계' 탭의 3학년 학생 수를 우선 반영
function updateOfficialStats(strYear, appsList) {
  const basic = basicSchoolStats.value?.[strYear]
  const yData = reactiveMultiYearStats.byYear[strYear]
  // 학교 설정(학년도별 3학년 학생 수) 값 우선, 없으면 reactiveMultiYearStats. 둘 다 없으면 비움 ('-')
  const baselineTotalStudents = Number(basic?.totalStudents || yData?.totalStudents) || null

  if (appsList && appsList.length > 0) {
    const studentKeys = new Set(appsList.map(a => a.studentKey))
    const totalApps = appsList.length
    const applicantStudents = studentKeys.size
    const metroApps = appsList.filter(a => a.isMetro).length
    const metroRate = totalApps > 0 ? Number(((metroApps / totalApps) * 100).toFixed(1)) : 0
    const applicantRate = baselineTotalStudents > 0
      ? Number(((applicantStudents / baselineTotalStudents) * 100).toFixed(1))
      : null
    const regionCounts = {}
    for (const a of appsList) if (a.region) regionCounts[a.region] = (regionCounts[a.region] || 0) + 1
    const regionalBreakdown = REGION_ORDER
      .map(region => ({
        region,
        count: regionCounts[region] || 0,
        rate: totalApps > 0 ? Number((((regionCounts[region] || 0) / totalApps) * 100).toFixed(2)) : 0,
        metro: METRO_REGIONS.has(region)
      }))
      .filter(r => r.count > 0)
      .sort((x, y) => y.count - x.count)

    officialStats.value = {
      ...officialStatsData,
      academicYear: Number(strYear),
      totalStudents: baselineTotalStudents, // 3학년 재학생 총원 (학교 설정 값, 없으면 null)
      applicantStudents: applicantStudents, // 실제 원서접수 학생 수
      regionalBreakdown,
      applicantRate: applicantRate,
      totalApplications: totalApps,
      avgApplicationsPerStudent: applicantStudents > 0 ? Number((totalApps / applicantStudents).toFixed(1)) : 0,
      metroBreakdown: {
        metro: { count: metroApps, rate: metroRate },
        nonMetro: { count: totalApps - metroApps, rate: Number((100 - metroRate).toFixed(1)) },
        total: totalApps
      }
    }
  } else {
    officialStats.value = null
  }
}

/**
 * 특정 연도와 모집시기의 데이터 로드 (캐시 우선)
 */
export async function loadPeriodData(year, period = '수시', forceReload = false) {
  syncAuthCacheState()
  const strYear = String(year)
  const cacheKey = `${strYear}_${period}`

  if (!forceReload && yearlyApplicationsCache.value[cacheKey] && yearlyApplicationsCache.value[cacheKey].length > 0) {
    return yearlyApplicationsCache.value[cacheKey]
  }

  // 대교협 자료는 Supabase 에서 읽음 (시트 ID 불필요)
  const loaded = await fetchAndParseKcueYearData(null, strYear, period, null, { throwOnError: true })
  if (loaded && loaded.length > 0) {
    yearlyApplicationsCache.value[cacheKey] = loaded
    return loaded
  }
  return []
}

/**
 * 현재 선택 학년도 이전의 졸업생 선배 수시 지원 실적 데이터 통합 조회 (캐시 지원)
 * 예: 2027 대입 선택 시 -> 2026, 2025, 2024 수시 데이터 병합 로드
 */
export async function getSeniorApplications(currentYear = '2027', forceReload = false) {
  const strYear = String(currentYear || '2027')
  const cacheKey = `SENIOR_APPS_${strYear}`

  if (!forceReload && yearlyApplicationsCache.value[cacheKey] && yearlyApplicationsCache.value[cacheKey].length > 0) {
    return yearlyApplicationsCache.value[cacheKey]
  }

  // 기준 연도보다 이전의 모든 학년도 선별 (최신 졸업생 순)
  const candidateYears = ['2028', '2027', '2026', '2025', '2024', '2023']
    .filter(y => parseInt(y, 10) < parseInt(strYear, 10))

  if (candidateYears.length === 0) {
    return []
  }

  try {
    // 병렬로 과거 수시 데이터 로드
    const results = await Promise.all(
      candidateYears.map(y => loadPeriodData(y, '수시', forceReload).catch(err => {
        console.warn(`[getSeniorApplications] ${y}수시 로드 실패:`, err)
        return []
      }))
    )

    const merged = []
    candidateYears.forEach((y, idx) => {
      const apps = results[idx] || []
      const seniorLabel = `${y.slice(2)}대입 선배`
      for (const app of apps) {
        merged.push({
          ...app,
          academicYear: y,
          seniorYear: y,
          seniorLabel,
          isSenior: true
        })
      }
    })

    if (merged.length > 0) {
      yearlyApplicationsCache.value[cacheKey] = merged
      console.log(`[useStatData] ${strYear} 기준 과거 선배 수시 데이터 ${merged.length}건 로드 완료 (연도: ${candidateYears.join(', ')})`)
      return merged
    }

    // 구글 시트 연결 실패 또는 오프라인 시 공인 졸업생 선배 벤치마크 데이터베이스 자동 연동
    const benchmarkSeniors = SENIOR_BENCHMARK_APPLICATIONS.filter(a => candidateYears.includes(String(a.academicYear)))
    if (benchmarkSeniors.length > 0) {
      yearlyApplicationsCache.value[cacheKey] = benchmarkSeniors
      console.log(`[useStatData] ${strYear} 기준 과거 선배 공인 벤치마크 데이터 ${benchmarkSeniors.length}건 연동 완료`)
      return benchmarkSeniors
    }
  } catch (err) {
    console.warn(`[getSeniorApplications] 과거 선배 수시 데이터 로드 중 오류:`, err)
    const fallbackSeniors = SENIOR_BENCHMARK_APPLICATIONS.filter(a => candidateYears.includes(String(a.academicYear)))
    if (fallbackSeniors.length > 0) {
      return fallbackSeniors
    }
  }

  return SENIOR_BENCHMARK_APPLICATIONS.filter(a => candidateYears.includes(String(a.academicYear)))
}

/**
 * 특정 대입 학년도의 전체 지원자 데이터(수시+정시) 독립 조회
 */
export async function getApplicationsForAcademicYear(targetYear = '2027', forceReload = false) {
  syncAuthCacheState()
  const strYear = String(targetYear)
  const combinedKey = `${strYear}_ALL_COMBINED`

  if (!forceReload && yearlyApplicationsCache.value[combinedKey] && yearlyApplicationsCache.value[combinedKey].length > 0) {
    return yearlyApplicationsCache.value[combinedKey]
  }

  try {
    const susiApps = await loadPeriodData(strYear, '수시', forceReload)
    const jungsiApps = await loadPeriodData(strYear, '정시', forceReload).catch(() => [])
    const combined = [...(susiApps || []), ...(jungsiApps || [])]
    if (combined.length > 0) {
      yearlyApplicationsCache.value[combinedKey] = combined
      return combined
    }
  } catch (e) {
    console.warn(`[getApplicationsForAcademicYear] Failed for ${strYear}:`, e)
  }

  return []
}

/**
 * 대입통계시스템 전체 AI 심층 분석을 위한 원시 집계 데이터 컴파일
 */
export async function compileComprehensiveStatPayload(academicYear) {
  const yr = String(academicYear || selectedAcademicYear?.value || '2027')
  const sName = (schoolName.value && schoolName.value !== '우리학교') ? schoolName.value : '우리고등학교'

  // 1. 해당 학년도 applications 데이터 가져오기
  const allApps = await getApplicationsForAcademicYear(yr)
  // 합격률은 합불이 입력된 지원만으로 계산 (미입력 제외)
  const apps = onlyEntered(allApps)

  // 2. 수시 지원 통계 요약 집계
  const totalApps = allApps.length
  const enteredApps = apps.length
  const inputRate = inputRateOf(allApps)
  const isPass = (a) => {
    const final = String(a.finalStage || a.result || a.passStatus || '').trim()
    if (final.includes('불합')) return false
    return final.includes('합격') || final.includes('충원') || final.includes('최초') || String(a.registerStatus || '').trim() === 'Y'
  }
  const passedApps = apps.filter(isPass)
  const totalPassed = passedApps.length
  const overallPassRate = enteredApps > 0 ? Number(((totalPassed / enteredApps) * 100).toFixed(1)) : 0

  // 전형유형별 (교과 vs 종합)
  const gyogwaApps = apps.filter(a => String(a.admissionType || '').includes('교과'))
  const gyogwaPassed = gyogwaApps.filter(isPass).length
  const gyogwaRate = gyogwaApps.length > 0 ? Number(((gyogwaPassed / gyogwaApps.length) * 100).toFixed(1)) : 0

  const jonghapApps = apps.filter(a => String(a.admissionType || '').includes('종합'))
  const jonghapPassed = jonghapApps.filter(isPass).length
  const jonghapRate = jonghapApps.length > 0 ? Number(((jonghapPassed / jonghapApps.length) * 100).toFixed(1)) : 0

  // 일반 vs 농어촌/기회균형
  const generalApps = apps.filter(a => !a.isRural && !a.isOpportunity)
  const generalPassed = generalApps.filter(isPass).length
  const generalRate = generalApps.length > 0 ? Number(((generalPassed / generalApps.length) * 100).toFixed(1)) : 0

  const ruralApps = apps.filter(a => a.isRural || a.isOpportunity)
  const ruralPassed = ruralApps.filter(isPass).length
  const ruralRate = ruralApps.length > 0 ? Number(((ruralPassed / ruralApps.length) * 100).toFixed(1)) : 0

  // 수능최저 유무
  const hasMinApps = apps.filter(a => a.hasMinScore || a.csatMinCriteria)
  const hasMinPassed = hasMinApps.filter(isPass).length
  const hasMinRate = hasMinApps.length > 0 ? Number(((hasMinPassed / hasMinApps.length) * 100).toFixed(1)) : 0

  const noMinApps = apps.filter(a => !a.hasMinScore && !a.csatMinCriteria)
  const noMinPassed = noMinApps.filter(isPass).length
  const noMinRate = noMinApps.length > 0 ? Number(((noMinPassed / noMinApps.length) * 100).toFixed(1)) : 0

  // 3. 대학 그룹별 집계 (UnivGroupPassRateWidget과 동일 매처)
  const univGroupMatchers = {
    SKYSSHE: (u) => (u.includes('서울대') || u.includes('연세대') || u.includes('고려대') || u.includes('서강대') || u.includes('성균관대') || u.includes('한양대') || u.includes('이화여대') || u.includes('KAIST') || u.includes('포스텍')) && !u.includes('세종') && !u.includes('미래') && !u.includes('ERICA'),
    JKYSKDHS: (u) => (u.includes('중앙대') || u.includes('경희대') || u.includes('한국외국어대') || u.includes('한국외대') || u.includes('서울시립대') || u.includes('건국대') || u.includes('동국대') || u.includes('홍익대') || u.includes('숙명여대')) && !u.includes('글로컬') && !u.includes('WISE'),
    KSSDAGIEK: (u) => (u.includes('국민대') || u.includes('숭실대') || u.includes('세종대') || u.includes('단국대') || u.includes('아주대') || u.includes('인하대') || u.includes('경기대') || u.includes('가천대')),
    JIGEOK_EDU: (u) => (u.includes('강원대') || u.includes('충북대') || u.includes('충남대') || u.includes('전북대') || u.includes('전남대') || u.includes('경북대') || u.includes('부산대') || u.includes('경상국립대') || u.includes('제주대') || u.includes('교육대') || u.includes('교대')),
    SPECIAL: (u) => (u.includes('사관학교') || u.includes('경찰대') || u.includes('GIST') || u.includes('DGIST') || u.includes('UNIST') || u.includes('KENTECH'))
  }

  const groupStats = {
    ALL: {
      total: enteredApps,
      passed: totalPassed,
      passRate: overallPassRate,
      gyogwaRate,
      jonghapRate,
      ruralRate,
      minScoreRate: hasMinRate
    }
  }

  for (const [gId, matcher] of Object.entries(univGroupMatchers)) {
    const gApps = apps.filter(a => matcher(String(a.univName || '')))
    const gPassed = gApps.filter(isPass).length
    const gRate = gApps.length > 0 ? Number(((gPassed / gApps.length) * 100).toFixed(1)) : 0
    const gGyogwa = gApps.filter(a => String(a.admissionType || '').includes('교과'))
    const gGyogwaRate = gGyogwa.length > 0 ? Number(((gGyogwa.filter(isPass).length / gGyogwa.length) * 100).toFixed(1)) : 0
    const gJonghap = gApps.filter(a => String(a.admissionType || '').includes('종합'))
    const gJonghapRate = gJonghap.length > 0 ? Number(((gJonghap.filter(isPass).length / gJonghap.length) * 100).toFixed(1)) : 0
    const gRural = gApps.filter(a => a.isRural || a.isOpportunity)
    const gRuralRate = gRural.length > 0 ? Number(((gRural.filter(isPass).length / gRural.length) * 100).toFixed(1)) : 0
    const gMin = gApps.filter(a => a.hasMinScore || a.csatMinCriteria)
    const gMinRate = gMin.length > 0 ? Number(((gMin.filter(isPass).length / gMin.length) * 100).toFixed(1)) : 0

    groupStats[gId] = {
      total: gApps.length,
      passed: gPassed,
      passRate: gRate,
      gyogwaRate: gGyogwaRate,
      jonghapRate: gJonghapRate,
      ruralRate: gRuralRate,
      minScoreRate: gMinRate
    }
  }

  // 4. 내신 등급대별 집계
  const bandConfigs = [
    { id: '1', min: 1.0, max: 1.99 },
    { id: '2', min: 2.0, max: 2.99 },
    { id: '3', min: 3.0, max: 3.99 },
    { id: '4', min: 4.0, max: 4.99 },
    { id: '5', min: 5.0, max: 5.99 },
    { id: '6', min: 6.0, max: 6.99 },
    { id: '7_9', min: 7.0, max: 9.99 }
  ]
  const bandStats = {
    ALL: {
      total: enteredApps,
      passed: totalPassed,
      passRate: overallPassRate,
      gyogwaRate,
      jonghapRate
    }
  }

  bandConfigs.forEach(b => {
    const bApps = apps.filter(a => {
      const g = a.allSubjectGrade ?? a.score9Grade
      return g !== null && g !== undefined && g >= b.min && g <= b.max
    })
    const bPassed = bApps.filter(isPass).length
    const bRate = bApps.length > 0 ? Number(((bPassed / bApps.length) * 100).toFixed(1)) : 0
    const bGyogwa = bApps.filter(a => String(a.admissionType || '').includes('교과'))
    const bGyogwaRate = bGyogwa.length > 0 ? Number(((bGyogwa.filter(isPass).length / bGyogwa.length) * 100).toFixed(1)) : 0
    const bJonghap = bApps.filter(a => String(a.admissionType || '').includes('종합'))
    const bJonghapRate = bJonghap.length > 0 ? Number(((bJonghap.filter(isPass).length / bJonghap.length) * 100).toFixed(1)) : 0

    bandStats[b.id] = {
      total: bApps.length,
      passed: bPassed,
      passRate: bRate,
      gyogwaRate: bGyogwaRate,
      jonghapRate: bJonghapRate
    }
  })

  // 5. 모의고사 성적 집계 (고3, 고2, 고1)
  let mockGradesData = { 3: { hasData: false }, 2: { hasData: false }, 1: { hasData: false } }
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const baseRecords = await loadMockExamData(false, yr).catch(() => [])
    const [rec2028, rec2026] = await Promise.all([
      fetchAndParseKcueMockData(sheetId, null, null, false, '2028').catch(() => []),
      fetchAndParseKcueMockData(sheetId, null, null, false, '2026').catch(() => [])
    ])
    const allRecords = [...(baseRecords || []), ...(rec2028 || []), ...(rec2026 || [])]

    const computeSubjAvg = (recs, getter) => {
      const v = recs.map(getter).filter(n => n && !isNaN(n) && Number(n) > 0)
      return v.length > 0 ? (v.reduce((a, b) => a + Number(b), 0) / v.length).toFixed(2) : '-'
    }

    [1, 2, 3].forEach(gNum => {
      const gradeRecs = allRecords.filter(r => Number(r.grade) === gNum)
      if (gradeRecs.length > 0) {
        const kor = computeSubjAvg(gradeRecs, r => r.korGrade)
        const math = computeSubjAvg(gradeRecs, r => r.mathGrade)
        const eng = computeSubjAvg(gradeRecs, r => r.engGrade)
        const inq1 = computeSubjAvg(gradeRecs, r => r.inq1Grade)
        const inq2 = computeSubjAvg(gradeRecs, r => r.inq2Grade)
        const inq = (inq1 !== '-' && inq2 !== '-') ? (((Number(inq1) + Number(inq2)) / 2)).toFixed(2) : (inq1 !== '-' ? inq1 : inq2)
        const valid = [kor, math, eng, inq].filter(x => x !== '-').map(Number)
        const overall = valid.length > 0 ? (valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2) : '-'
        mockGradesData[gNum] = {
          hasData: true,
          sampleCount: gradeRecs.length,
          overallAvg: overall,
          korAvg: kor,
          mathAvg: math,
          engAvg: eng,
          inqAvg: inq
        }
      }
    })
  } catch (e) {
    console.warn('모의고사 데이터 집계 중 오류:', e)
  }

  return {
    academicYear: yr,
    schoolName: sName,
    summary: {
      totalApps,
      enteredApps,
      inputRate,
      totalPassed,
      overallPassRate,
      gyogwa: { total: gyogwaApps.length, passed: gyogwaPassed, passRate: gyogwaRate },
      jonghap: { total: jonghapApps.length, passed: jonghapPassed, passRate: jonghapRate },
      general: { total: generalApps.length, passed: generalPassed, passRate: generalRate },
      rural: { total: ruralApps.length, passed: ruralPassed, passRate: ruralRate },
      hasMinScore: { total: hasMinApps.length, passed: hasMinPassed, passRate: hasMinRate },
      noMinScore: { total: noMinApps.length, passed: noMinPassed, passRate: noMinRate }
    },
    groupStats,
    bandStats,
    mockGradesData
  }
}

// 화면이 한 번 그려질 때까지 기다림 (창이 뒤에 있어 그리기가 멈춰도 80ms 뒤에는 진행)
function paintLoadingFrame() {
  return new Promise((resolve) => {
    const done = () => setTimeout(resolve, 0)
    const timer = setTimeout(resolve, 80)
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { clearTimeout(timer); done() })
  })
}

async function applyYearAndScope(year, scope, forceReload = false) {
  syncAuthCacheState()
  const seq = ++activeLoadSeq
  const strYear = String(year)
  selectedAcademicYear.value = strYear
  selectedScope.value = scope
  localStorage.setItem('ggs_stat_selected_year', strYear)
  localStorage.setItem('ggs_stat_selected_scope', scope)
  // 대입통계시스템 전체 AI 분석 리포트 비동기 동반 로드
  loadComprehensiveAiReport(strYear)
  loadClassStudentCounts(strYear, forceReload)
  yearDataError.value = null

  isLoadingYearData.value = true
  // 로딩 표시를 먼저 화면에 그린 뒤 진행 (이미 받아 둔 학년도는 바로 끝나서, 그리지 않으면
  //  다시 계산하는 동안 예전 숫자가 멈춘 채 보임)
  await paintLoadingFrame()
  if (seq !== activeLoadSeq) return

  // 무한 로딩 방지 비상 타임아웃 세이프가드 (30초 초과 시 강제 해제 - fetchWithTimeout 30초와 정합)
  const safeguardTimer = setTimeout(() => {
    if (seq === activeLoadSeq && isLoadingYearData.value) {
      console.warn('[useStatData] Safeguard timer triggered: force clearing isLoadingYearData')
      applications.value = []
      updateOfficialStats(strYear, [])
      yearDataError.value = '데이터 응답 시간이 초과되었습니다. 네트워크 상태를 확인한 뒤 [다시 불러오기]를 눌러 주세요.'
      isLoadingYearData.value = false
      hasLoadedYearData.value = true
    }
  }, 30000)

  try {
    // 1. 구글 시트의 '기본통계' 탭 로드
    if (forceReload || Object.keys(basicSchoolStats.value).length === 0) {
      try {
        const sheetId = null // 대교협 자료는 Supabase 에서 읽음
        const basic = await fetchBasicSchoolStats(sheetId, forceReload)
        if (seq !== activeLoadSeq) return
        if (basic && typeof basic === 'object') {
          basicSchoolStats.value = basic
        }
      } catch (err) {
        console.warn('[useStatData] fetchBasicSchoolStats error caught:', err)
      }
    }

    let combined = []
    if (scope === 'ALL') {
      const susiApps = await loadPeriodData(strYear, '수시', forceReload)
      const jungsiApps = await loadPeriodData(strYear, '정시', forceReload).catch(() => [])
      combined = [...susiApps, ...jungsiApps]
    } else if (scope.startsWith('JUNGSI')) {
      combined = await loadPeriodData(strYear, '정시', forceReload)
    } else {
      // SUSI_*
      combined = await loadPeriodData(strYear, '수시', forceReload)
    }

    if (seq !== activeLoadSeq) return

    applications.value = combined
    updateOfficialStats(strYear, combined)
    // 연도 변경 시 해당 학년도의 모의고사 성적 동기화 (2026/2025 등 모의 탭 미존재 시 빈 배열로 안전 초기화)
    loadMockExamData(forceReload, strYear).catch(e => console.warn(e))

    if (combined.length === 0) {
      const periodLabel = scope.startsWith('JUNGSI') ? '정시' : '수시'
      yearDataError.value = `${strYear}대입 ${periodLabel} 자료가 Supabase 에 없거나 비어 있습니다.`
    }
  } catch (e) {
    if (seq !== activeLoadSeq) return
    console.warn(`[useStatData] applyYearAndScope failed:`, e)
    applications.value = []
    updateOfficialStats(strYear, [])
    yearDataError.value = e.message || '데이터를 불러오는 중 오류가 발생했습니다.'
  } finally {
    clearTimeout(safeguardTimer)
    if (seq === activeLoadSeq) {
      isLoadingYearData.value = false
      hasLoadedYearData.value = true
    }
  }
}

async function setAcademicYear(year, forceReload = false) {
  await applyYearAndScope(year, selectedScope.value, forceReload)
}

async function setScope(scope) {
  await applyYearAndScope(selectedAcademicYear.value, scope, false)
}

async function initYearSheets(forceReload = false) {
  syncAuthCacheState()
  isLoadingYearData.value = true
  try {
    const sheetId = null // 대교협 자료는 Supabase 에서 읽음
    const [basic] = await Promise.all([
      fetchBasicSchoolStats(sheetId, forceReload).catch(() => ({})),
      loadRemoteMultiYearStats().catch(() => {})
    ])
    if (basic && typeof basic === 'object') {
      basicSchoolStats.value = basic
    }
    availableAcademicYears.value = [...STANDARD_KCUE_YEARS].sort((a, b) => Number(b) - Number(a))

    // 초기 로드 실행
    await applyYearAndScope(selectedAcademicYear.value, selectedScope.value, forceReload)
  } catch (e) {
    console.warn('Failed to load KCUE year sheets in useStatData:', e)
    yearDataError.value = e?.message || '통계 시트 초기화 중 오류가 발생했습니다.'
    isLoadingYearData.value = false
    hasLoadedYearData.value = true
  }
}

async function ensureStatDataInitialized(forceReload = false) {
  syncAuthCacheState()
  if (forceReload) {
    return initYearSheets(true)
  }
  if (hasLoadedYearData.value && applications.value.length > 0 && !yearDataError.value) {
    return
  }
  if (initInFlightPromise) {
    return initInFlightPromise
  }
  initInFlightPromise = initYearSheets(false).finally(() => {
    initInFlightPromise = null
  })
  return initInFlightPromise
}

/**
 * 특정 학년도의 구글 시트 원자료를 읽어와 5개년 비교 통계에 자동 집계 및 등록
 * @param {string|number} year 대상 학년도 (예: '2025')
 * @param {boolean} forceReload 강제 재조회 여부
 */
async function generateMultiYearStatsForYear(year, forceReload = true) {
  const strYear = String(year)
  const sheetId = null // 대교협 자료는 Supabase 에서 읽음
  const tabName = `${strYear}수시`

  // 2. 기본통계 로드 (3학년 학생 수)
  if (forceReload || Object.keys(basicSchoolStats.value).length === 0) {
    const basic = await fetchBasicSchoolStats(sheetId, forceReload)
    if (basic && typeof basic === 'object') {
      basicSchoolStats.value = basic
    }
  }

  // 3. 해당 연도 수시 원자료 가져오기
  const rows = await fetchAndParseKcueYearData(sheetId, strYear, '수시')
  if (!rows || rows.length === 0) {
    throw new Error(`${strYear}대입 수시 지원 자료가 Supabase 에 없습니다. (대교협 수시 xlsx 를 올렸는지 확인)`)
  }

  // 필터별 재집계를 위해 원자료 보관 (화면 밖 저장 없음: 메모리에만)
  multiYearRawRows[strYear] = markRaw(rows)

  // 4. 통계 계산
  const totalStudents = basicSchoolStats.value?.[strYear]?.totalStudents || null
  const computedStats = computeYearMultiYearStats(strYear, rows, totalStudents)
  if (!computedStats) {
    throw new Error(`'${tabName}' 통계 계산에 실패했습니다.`)
  }

  // 5. reactiveMultiYearStats에 적용
  reactiveMultiYearStats.byYear[strYear] = {
    ...(reactiveMultiYearStats.byYear[strYear] || {}),
    ...computedStats
  }

  // 대학군 비교 표 업데이트
  reactiveMultiYearStats.targetUnivComparison.forEach(t => {
    if (computedStats.targetUnivSummary && computedStats.targetUnivSummary[t.groupName]) {
      t.data[strYear] = computedStats.targetUnivSummary[t.groupName].count
      t.avgGrade[strYear] = computedStats.targetUnivSummary[t.groupName].avgGrade
    }
  })

  // 6. 영구 저장
  await saveMultiYearStats()

  return {
    success: true,
    year: strYear,
    totalApplications: computedStats.totalApplications,
    applicantStudents: computedStats.applicantStudents,
    avgGrade: computedStats.avgGrade
  }
}

/**
 * 구글 시트에 존재하는 모든 수시 탭을 자동 감지하여 5개년 통계에 일괄 생성/동기화
 */
async function syncAllAvailableSheetYears(forceReload = false) {
  // 대교협 자료는 Supabase 에 있음 → 비교 대상 학년도마다 Supabase 에서 읽어 봄 (자료 없는 해는 실패로 표시)
  const matchedYears = [...reactiveMultiYearStats.years].sort()

  if (matchedYears.length === 0) {
    throw new Error('비교할 대입 연도가 없습니다.')
  }

  const results = []
  for (const y of matchedYears) {
    try {
      const res = await generateMultiYearStatsForYear(y, forceReload)
      results.push({ year: y, success: true, count: res.totalApplications, students: res.applicantStudents, avgGrade: res.avgGrade })
    } catch (err) {
      results.push({ year: y, success: false, error: err.message })
    }
  }
  return results
}

/**
 * 특정 연도의 5개년 통계를 초기화
 */
async function resetMultiYearStatsForYear(year) {
  const strYear = String(year)
  const defaultYear = MULTI_YEAR_STATS.byYear[strYear]
  if (defaultYear) {
    reactiveMultiYearStats.byYear[strYear] = JSON.parse(JSON.stringify(defaultYear))
  } else {
    reactiveMultiYearStats.byYear[strYear] = { hasData: false, totalApplications: null }
  }
  reactiveMultiYearStats.targetUnivComparison.forEach(t => {
    const defaultTarget = MULTI_YEAR_STATS.targetUnivComparison.find(dt => dt.groupName === t.groupName)
    t.data[strYear] = defaultTarget?.data[strYear] ?? null
    t.avgGrade[strYear] = defaultTarget?.avgGrade[strYear] ?? null
  })
  await saveMultiYearStats()
}


// Filters
// 5개년 추이 분석 전용 대상 (학급 대신): ENROLLED 재학생 · ALL 재학생+졸업생 · 졸업생
const multiYearClass = ref('ENROLLED')
const selectedClass = ref('ENROLLED') // ALL, ENROLLED, 1..11, 졸업생
// 탭별 학급 기본값: '대입 통계'는 재학생+졸업생(ALL), 그 밖의 탭('대입 통계(학급별)' 등)은 재학생 전체(ENROLLED)
const defaultClass = ref('ENROLLED')
const defaultClassForTab = (tabId) => (tabId === 'university' ? 'ALL' : 'ENROLLED')
// 탭에 들어갈 때 호출: 학급을 직접 바꾸지 않았으면(= 이전 탭 기본값 그대로면) 새 탭 기본값으로 맞춤
function applyTabDefaultClass(tabId) {
  const next = defaultClassForTab(tabId)
  if (selectedClass.value === defaultClass.value) selectedClass.value = next
  defaultClass.value = next
}
const selectedField = ref('ALL') // ALL, 인문, 자연, 예체능
const selectedType = ref('ALL') // ALL, 교과, 종합, 실기, 논술
const selectedMajorType = ref('ALL') // ALL, 일반학생, GROUP_RURAL, GROUP_OPP_NON_RURAL, or specific admissionMajorType
const selectedRegion = ref('ALL') // ALL, METRO, NON_METRO, or specific region
const searchKeyword = ref('')

// 상단 드롭다운 필터(학급·계열·전형·세부전형·지역) 판정 — 범위(수시/정시)·검색어는 제외
//  현재 학년도 화면(filteredApplications)과 5개년 추이 재집계가 같은 규칙을 쓰도록 한 곳에 둔다.
// 위쪽 공통 필터 전체(학급·계열·전형·세부전형·지역 + 검색어). 지난 학년도 자료를 쓰는 탭(산점도 등)도 같은 규칙으로 거름
function matchesTopFilters(app) {
  if (!matchesDropdownFilters(app)) return false
  const kw = searchKeyword.value.trim().toLowerCase()
  if (kw) {
    const text = `${app.name} ${app.univName} ${app.dept} ${app.admissionMajorType} ${app.admissionDetailType} ${app.classNum}반`.toLowerCase()
    if (!text.includes(kw)) return false
  }
  return true
}

function matchesDropdownFilters(app, cls = selectedClass.value) {
  // Class filter (cls 를 넘기면 위쪽 학급 칸 대신 그 값으로: 5개년 종합 비교표는 항상 'ALL')
  if (cls === 'ENROLLED') {
    if (app.isGraduate || app.classNum === '졸업생') return false
  } else if (cls === '졸업생' || cls === 'GRADUATE') {
    if (!app.isGraduate && app.classNum !== '졸업생') return false
  } else if (cls !== 'ALL') {
    if (String(app.classNum) !== String(cls)) return false
  }
  // Field filter
  if (selectedField.value !== 'ALL' && app.field !== selectedField.value) return false
  // Admission type filter
  if (selectedType.value !== 'ALL') {
    if (!String(app.admissionType || '').includes(selectedType.value)) return false
  }
  // Major Type (전형명(대) - 대교협 구글시트 J열) filter
  if (selectedMajorType.value !== 'ALL') {
    if (selectedMajorType.value === 'GROUP_RURAL') {
      // 농어촌 (기회균형 및 고른기회 포함)
      if (!app.isRural && !app.admissionMajorType?.includes('농어촌') && !app.admissionDetailType?.includes('농어촌')) return false
    } else if (selectedMajorType.value === 'GROUP_OPP_NON_RURAL') {
      // 농어촌 외 기회균형 및 고른기회
      const isRuralApp = app.isRural || app.admissionMajorType?.includes('농어촌') || app.admissionDetailType?.includes('농어촌')
      const isOppApp = app.isOpportunity ||
        app.admissionMajorType?.includes('기회균형') ||
        app.admissionMajorType?.includes('고른기회') ||
        app.admissionMajorType?.includes('사회배려') ||
        app.admissionMajorType?.includes('수급자')
      if (isRuralApp || !isOppApp) return false
    } else if (selectedMajorType.value === 'GROUP_REC') {
      // 지역균형/학교장추천
      if (!app.isRecommendation && app.admissionMajorType !== '지역균형선발' && !app.admissionMajorType?.includes('추천')) return false
    } else if (app.admissionMajorType !== selectedMajorType.value) {
      return false
    }
  }
  // Region filter
  if (selectedRegion.value === 'METRO') {
    if (!app.isMetro) return false
  } else if (selectedRegion.value === 'NON_METRO') {
    if (app.isMetro) return false
  } else if (selectedRegion.value !== 'ALL') {
    if (app.region !== selectedRegion.value) return false
  }
  return true
}

const isDropdownFilterActive = computed(() =>
  selectedClass.value !== 'ALL' || selectedField.value !== 'ALL' || selectedType.value !== 'ALL' ||
  selectedMajorType.value !== 'ALL' || selectedRegion.value !== 'ALL'
)

// 지원 한 건 → 그 학생의 모의결과·가채점 성적 (대입 통계(학급별) examsFor 와 같은 찾기)
function mockExamsForApp(a) {
  const map = studentMockExamsMap.value
  if (!map || !map.size) return []
  if (a.studentKey && map.has(a.studentKey)) return map.get(a.studentKey)
  const name = String(a.name || '').trim()
  if (!name) return []
  const cn = `${String(a.classNum || '').trim()}-${String(a.studentNum || '').trim()}`
  const hits = [...map.entries()].filter(([k]) => k.includes(name))
  const exact = hits.find(([k]) => k.includes(cn))
  if (exact) return exact[1]
  return hits.length === 1 ? hits[0][1] : []
}

// 5개년 추이: 원자료가 있는 연도는 현재 필터로 재집계, 없는 연도는 저장된 요약(필터 미반영) 사용
function buildMultiYear(cls) {
  const scope = selectedScope.value
  const byYear = {}
  const targetSummary = {}
  const unfilteredYears = []
  // 지금 보고 있는 학년도는 화면에 불러온 최신 수시 지원 행(다른 탭과 같은 자료)을 우선 사용
  //  (저장해 둔 요약·묶음 자료는 수능 성적이 들어오기 전 것일 수 있음)
  const curYear = String(selectedAcademicYear.value || '')
  const curSusi = (applications.value || []).filter(a => a && String(a.period || '수시') !== '정시')
  for (const y of reactiveMultiYearStats.years) {
    const stored = reactiveMultiYearStats.byYear[y]
    const rows = (y === curYear && curSusi.length) ? curSusi : multiYearRawRows[y]
    if (!rows || rows.length === 0) {
      byYear[y] = stored
      if (stored?.hasData) unfilteredYears.push(y)
      continue
    }
    const picked = rows.filter(app => {
      // 5개년 추이는 수시 원자료 기준: 범위가 4년제/전문대로 좁혀져 있으면 그 구분만 반영
      const isCollege = app.schoolType === '전문대'
      if ((scope === 'SUSI_UNIV' || scope === 'JUNGSI_UNIV') && isCollege) return false
      if ((scope === 'SUSI_COLLEGE' || scope === 'JUNGSI_COLLEGE') && !isCollege) return false
      return matchesDropdownFilters(app, cls)
    })
    // 재학생 수 분모: 전체·재학생일 때만 의미 있음 (특정 반·졸업생은 연도별 인원을 알 수 없어 비율 미표시)
    const baseTotal = basicSchoolStats.value?.[y]?.totalStudents || stored?.totalStudents || null
    const totalStudents = (cls === 'ALL' || cls === 'ENROLLED') ? baseTotal : null
    // 수능최저 충족 판정: 지원 행에 수능 성적이 없으면 그 학년도 모의결과·가채점 성적으로 (불러온 학년도만)
    const lookup = (String(currentMockLoadedYear.value) === String(y) && studentMockExamsMap.value.size) ? mockExamsForApp : null
    const computedStats = picked.length > 0
      ? computeYearMultiYearStats(y, picked, totalStudents, lookup)
      : { year: Number(y), academicYear: `${y}대입`, hasData: true, totalStudents, applicantStudents: 0, applicantRate: totalStudents ? 0 : null, totalApplications: 0 }
    byYear[y] = { ...(stored || {}), ...computedStats, totalStudents }
    if (computedStats.targetUnivSummary) targetSummary[y] = computedStats.targetUnivSummary
    else targetSummary[y] = null
  }
  const targetUnivComparison = reactiveMultiYearStats.targetUnivComparison.map(t => {
    const data = { ...t.data }
    const avgGrade = { ...t.avgGrade }
    for (const y of Object.keys(targetSummary)) {
      const s = targetSummary[y]?.[t.groupName]
      data[y] = s ? s.count : 0
      avgGrade[y] = s ? s.avgGrade : null
    }
    return { ...t, data, avgGrade }
  })
  return { byYear, targetUnivComparison, unfilteredYears }
}
const filteredMultiYear = computed(() => buildMultiYear(selectedClass.value))
// 5개년 추이 분석: 위쪽 학급 칸 대신 전용 대상(재학생 / 재학생+졸업생 / 졸업생)으로 (계열·전형 등 다른 필터는 그대로)
const filteredMultiYearAllClasses = computed(() => buildMultiYear(multiYearClass.value))

export {
  MASK_MODES,
  adminMaskMode,
  cycleAdminMaskMode,
  adminMaskToggle,
  maskName,
  maskStudentGradeClass,
  maskShortClassNum,
  maskClassBadge,
  maskGpa,
  isFullMaskActive,
  adminMaskLabel,
  adminMaskTooltip
}

// Standalone Helper: Format grade
export function formatGrade(val) {
  if (val === null || val === undefined || isNaN(val)) return '-'
  return Number(val).toFixed(2)
}

// Standalone Helper: Format 5-digit student code (예: 3학년 1반 1번 -> "30101")
export function formatStudentCode(st) {
  if (!st) return ''
  const directCode = st.student_code || st.studentCode
  if (directCode && String(directCode).trim().length === 5) {
    return String(directCode).trim()
  }
  if (st.isGraduate || st.classNum === '졸업생') {
    const rawNum = String(st.studentNum || '').trim()
    if (rawNum.length === 5) return rawNum
    if (/^\d+$/.test(rawNum) && rawNum.length <= 5) {
      return rawNum.padStart(5, '0')
    }
    return rawNum || '졸업생'
  }
  const g = String(st.grade || 3).trim()
  const c = parseInt(st.classNum, 10)
  const n = parseInt(st.studentNum, 10)
  if (!isNaN(c) && !isNaN(n)) {
    return `${g}${String(c).padStart(2, '0')}${String(n).padStart(2, '0')}`
  }
  if (st.studentNum && String(st.studentNum).length === 5) {
    return String(st.studentNum)
  }
  return `${st.classNum}-${st.studentNum}`
}

export const TOP_TIER_TARGET_UNIVS = [
  '서울대학교(서울)', '포항공과대학교(포항)', '연세대학교(서울)', '고려대학교(서울)',
  '서강대학교(서울)', '성균관대학교(서울)', '성균관대학교(수원)', '한양대학교(서울)',
  '이화여자대학교(서울)', '한국과학기술원', '울산과학기술원', '대구경북과학기술원',
  '광주과학기술원', '한국에너지공과대학교'
]

// 반별 학생 수 (학교마다 다르므로 기본값 없음 → 반별 총원은 '-' 로 표시)
export const CLASS_STUDENT_COUNTS = {}

export const REGION_ORDER = ['경기', '서울', '충남', '강원', '충북', '대전', '전북', '인천', '경북', '세종', '대구', '울산', '광주', '경남', '전남', '부산', '제주']
export const METRO_REGIONS = new Set(['경기', '서울', '인천'])

// Composable
export function useStatData() {
  const auth = useLoginStore()

  // Privacy Mask Rule:
  // - Teacher: ALWAYS masked (true). Student names are permanently protected.
  // - Admin: can toggle on/off.
  const isPrivacyMasked = computed(() => {
    if (auth.isTeacher) return true
    return adminMaskToggle.value
  })

  // Reset all filters
  const resetFilters = () => {
    selectedClass.value = defaultClass.value
    selectedField.value = 'ALL'
    selectedType.value = 'ALL'
    selectedMajorType.value = 'ALL'
    selectedRegion.value = 'ALL'
    searchKeyword.value = ''
  }

  // Filtered applications
  // Scope filter (모집시기 및 대학구분)
  const isInSelectedScope = (app) => {
    const p = app.period ? String(app.period).trim() : ''
    const isJungsi = p.includes('정시') || p.includes('추가')
    const isSusi = !isJungsi // 정시/추가가 아니면 수시 탭 데이터이므로 기본 수시로 판정 (수시, 수시1차, 수시2차 포함)
    const isCollege = app.schoolType === '전문대'

    if (selectedScope.value === 'SUSI_ALL') return isSusi
    if (selectedScope.value === 'JUNGSI_ALL') return isJungsi
    if (selectedScope.value === 'SUSI_UNIV') return isSusi && !isCollege
    if (selectedScope.value === 'JUNGSI_UNIV') return isJungsi && !isCollege
    if (selectedScope.value === 'SUSI_COLLEGE') return isSusi && isCollege
    if (selectedScope.value === 'JUNGSI_COLLEGE') return isJungsi && isCollege
    return true
  }

  const isGraduateApp = (app) => app.isGraduate || app.classNum === '졸업생'

  // 현재 범위(수시/정시·4년제/전문대)에 지원한 졸업생 수 (재학생+졸업생 선택 시 대상 인원에 더함)
  const scopeGraduateCount = computed(() => {
    const keys = new Set()
    for (const app of applications.value || []) {
      if (isGraduateApp(app) && isInSelectedScope(app)) keys.add(app.studentKey)
    }
    return keys.size
  })

  // 현재 범위(수시/정시·4년제/전문대)의 전체 지원 건수 — '선택: n/전체건' 의 분모
  //  (불러온 자료에는 다른 범위(예: 전문대)도 섞여 있으므로 범위 밖 건은 분모에서 뺌)
  const scopeApplicationCount = computed(() => {
    let n = 0
    for (const app of applications.value || []) if (isInSelectedScope(app)) n++
    return n
  })

  const filteredApplications = computed(() => {
    return applications.value.filter(app => {
      if (!isInSelectedScope(app)) return false
      return matchesTopFilters(app)
    })
  })

  // Target total student count for current selection (Class-specific or overall)
  const currentTargetTotalStudents = computed(() => {
    if (!applications.value || applications.value.length === 0) return '-'
    const cls = Number(selectedClass.value)
    if (!isNaN(cls) && cls >= 1 && cls <= 30) {
      return classStudentCountsByYear.value[selectedAcademicYear.value]?.[cls] || CLASS_STUDENT_COUNTS[cls] || '-'
    }
    if (selectedClass.value === '졸업생' || selectedClass.value === 'GRADUATE') {
      return currentStats.value.totalStudents
    }
    const enrolled = currentEnrolledTotal.value
    if (!enrolled) return '-'   // 학교 설정에 3학년 학생 수가 없으면 비율을 계산하지 않음
    if (selectedClass.value === 'ALL') {
      return enrolled + scopeGraduateCount.value
    }
    return enrolled
  })

  // 3학년 재학생 총원: 구글 시트 '기본통계' 탭의 3학년 학생 수 우선 사용
  const currentEnrolledTotal = computed(() => {
    const basic = basicSchoolStats.value?.[selectedAcademicYear.value]
    if (basic && basic.totalStudents) {
      return Number(basic.totalStudents)
    }
    return Number(officialStats.value?.totalStudents) || 0
  })

  // Dynamic label for enrolled card
  const enrolledLabel = computed(() => {
    const cls = Number(selectedClass.value)
    if (!isNaN(cls) && cls >= 1 && cls <= 30) {
      return `${cls}반 재학생`
    }
    if (selectedClass.value === 'ENROLLED') {
      return '3학년 재학생 (전체 반)'
    }
    if (selectedClass.value === '졸업생' || selectedClass.value === 'GRADUATE') {
      return '졸업생 지원자'
    }
    if (selectedClass.value === 'ALL' && scopeGraduateCount.value > 0) {
      return '재학생+졸업생'
    }
    return '3학년 재학생'
  })

  // Dynamic label for applicant card
  const applicantLabel = computed(() => {
    if (selectedClass.value === '졸업생' || selectedClass.value === 'GRADUATE') {
      return '졸업생 지원자'
    }
    if (selectedScope.value === 'SUSI_ALL') return '수시 지원자'
    if (selectedScope.value === 'SUSI_UNIV') return '수시 일반대 지원자'
    if (selectedScope.value === 'SUSI_COLLEGE') return '수시 전문대 지원자'
    if (selectedScope.value === 'JUNGSI_ALL') return '정시 지원자'
    if (selectedScope.value === 'JUNGSI_UNIV') return '정시 일반대 지원자'
    if (selectedScope.value === 'JUNGSI_COLLEGE') return '정시 전문대 지원자'
    return '대입 지원자'
  })

  // Dynamic subtitle for enrolled card
  const enrolledSubText = computed(() => {
    if (!applications.value || applications.value.length === 0) return '데이터 미등록'
    const sName = (schoolName.value && schoolName.value !== '우리학교') ? schoolName.value : '우리고'
    const cls = Number(selectedClass.value)
    if (!isNaN(cls) && cls >= 1 && cls <= 30) {
      return `${sName} 3학년 ${cls}반 총원`
    }
    if (selectedClass.value === '졸업생' || selectedClass.value === 'GRADUATE') {
      return '수시 지원 졸업생 총원'
    }
    if (selectedClass.value === 'ALL' && scopeGraduateCount.value > 0) {
      return `3학년 ${currentEnrolledTotal.value}명 + 지원 졸업생 ${scopeGraduateCount.value}명`
    }
    return `${sName} 3학년 총원`
  })

  // Dynamic applicant rate (based on current target students)
  const currentApplicantRate = computed(() => {
    const target = currentTargetTotalStudents.value
    if (!target || target === '-' || target === 0) return '-'
    if (!currentStats.value.totalStudents || currentStats.value.totalStudents === 0 || currentStats.value.totalStudents === '-') return '-'
    return ((Number(currentStats.value.totalStudents) / Number(target)) * 100).toFixed(1)
  })

  // Dynamic statistics based on filtered data
  const currentStats = computed(() => {
    const list = filteredApplications.value
    const totalApps = list.length
    
    // 데이터 미등록 시 허수 데이터를 절대 표시하지 않고 '-' 처리
    if (totalApps === 0) {
      return {
        totalApps: 0,
        totalStudents: 0,
        avgApps: '-',
        metroApps: 0,
        metroRate: '-',
        nonMetroApps: 0,
        nonMetroRate: '-',
        gyeonggiApps: 0,
        seoulApps: 0,
        incheonApps: 0,
        recApps: 0,
        recRate: '-',
        recStudents: 0,
        recStudentRate: '-',
        ruralApps: 0,
        ruralRate: '-',
        ruralStudents: 0,
        ruralStudentRate: '-',
        topTierApps: 0,
        topTierStudents: 0,
        topTierRate: '-',
        typeCounts: { gyogwa: 0, jonghap: 0, silgi: 0, nonsul: 0, college: 0, other: 0 },
        fieldCounts: { humanities: 0, natural: 0, arts: 0 },
        regionalBreakdown: REGION_ORDER.map(region => ({ region, count: 0, rate: 0, metro: METRO_REGIONS.has(region) })),
        avgGrade: '-'
      }
    }

    // Unique students in filtered set
    const studentKeys = new Set(list.map(a => a.studentKey))
    const totalStudents = studentKeys.size

    // Average applications per student
    const avgApps = totalStudents > 0 ? (totalApps / totalStudents).toFixed(1) : '-'

    // Metropolitan count
    const metroApps = list.filter(a => a.isMetro).length
    const metroRate = totalApps > 0 ? ((metroApps / totalApps) * 100).toFixed(1) : '-'
    const nonMetroApps = totalApps - metroApps
    const nonMetroRate = totalApps > 0 ? ((nonMetroApps / totalApps) * 100).toFixed(1) : '-'

    // Specific metro regions
    const gyeonggiApps = list.filter(a => a.region === '경기').length
    const seoulApps = list.filter(a => a.region === '서울').length
    const incheonApps = list.filter(a => a.region === '인천').length

    // Recommendation count
    const recApps = list.filter(a => a.isRecommendation).length
    const recRate = totalApps > 0 ? ((recApps / totalApps) * 100).toFixed(1) : '0.0'
    const recStudents = new Set(list.filter(a => a.isRecommendation).map(a => a.studentKey)).size
    const recStudentRate = totalStudents > 0 ? ((recStudents / totalStudents) * 100).toFixed(1) : '0.0'

    // Rural count
    const ruralApps = list.filter(a => a.isRural).length
    const ruralRate = totalApps > 0 ? ((ruralApps / totalApps) * 100).toFixed(1) : '0.0'
    const ruralStudents = new Set(list.filter(a => a.isRural).map(a => a.studentKey)).size
    const ruralStudentRate = totalStudents > 0 ? ((ruralStudents / totalStudents) * 100).toFixed(1) : '0.0'

    // Top tier Sky & Tech
    const topTierAppsList = list.filter(a => TOP_TIER_TARGET_UNIVS.some(u => a.univName.includes(u) || a.univName === u))
    const topTierApps = topTierAppsList.length
    const topTierStudents = new Set(topTierAppsList.map(a => a.studentKey)).size
    const topTierRate = totalApps > 0 ? ((topTierApps / totalApps) * 100).toFixed(1) : '0.0'

    // Dynamic Regional Breakdown
    const regionCountsMap = {}
    list.forEach(a => {
      if (a.region) {
        regionCountsMap[a.region] = (regionCountsMap[a.region] || 0) + 1
      }
    })
    const regionalBreakdown = REGION_ORDER.map(region => {
      const count = regionCountsMap[region] || 0
      const rate = totalApps > 0 ? Number(((count / totalApps) * 100).toFixed(1)) : 0
      return {
        region,
        count,
        rate,
        metro: METRO_REGIONS.has(region)
      }
    })

    // 전형 유형별 건수 — 전문대는 전형(교과·종합·실기 등)을 나누지 않고 '전문대' 하나로 셈
    // 전형 유형 (학급별 그래프와 같은 규칙: utils/admissionTypeGroup.js)
    const typeCounts = { gyogwa: 0, jonghap: 0, silgi: 0, nonsul: 0, college: 0, other: 0 }
    const TYPE_KEY = { '학생부교과': 'gyogwa', '학생부종합': 'jonghap', '실기/실적': 'silgi', '논술': 'nonsul', '전문대': 'college', '기타': 'other' }
    for (const a of list) typeCounts[TYPE_KEY[admissionTypeGroup(a)]]++

    // Field counts
    const fieldCounts = {
      humanities: list.filter(a => a.field === '인문').length,
      natural: list.filter(a => a.field === '자연').length,
      arts: list.filter(a => a.field === '예체능').length
    }

    // Average grade of applied students
    const validGrades = list.map(a => a.allSubjectGrade).filter(g => g !== null && g > 0)
    const avgGrade = validGrades.length > 0 
      ? (validGrades.reduce((a, b) => a + b, 0) / validGrades.length).toFixed(2)
      : '-'

    return {
      totalApps,
      totalStudents,
      avgApps,
      metroApps,
      metroRate,
      nonMetroApps,
      nonMetroRate,
      gyeonggiApps,
      seoulApps,
      incheonApps,
      recApps,
      recRate,
      recStudents,
      recStudentRate,
      ruralApps,
      ruralRate,
      ruralStudents,
      ruralStudentRate,
      topTierApps,
      topTierStudents,
      topTierRate,
      typeCounts,
      fieldCounts,
      regionalBreakdown,
      avgGrade
    }
  })

  // Export filtered applications to Excel
  const exportToExcel = (customList = null, filename = null) => {
    const sName = (schoolName.value && schoolName.value !== '우리학교') ? schoolName.value : '우리학교'
    const actualFilename = filename || `${sName}_${selectedAcademicYear.value}수시지원통계`
    const list = customList || filteredApplications.value
    const fullMask = isFullMaskActive()
    const exportData = list.map(app => ({
      '학년': fullMask ? '*' : app.grade,
      '반': fullMask ? '*' : app.classNum,
      '번호': fullMask ? '*' : app.studentNum,
      '이름': maskName(app.name),
      '학교유형': app.schoolType,
      '지역': app.region,
      '대학명': app.univName,
      '모집시기': app.period,
      '전형유형': app.admissionType,
      '전형명(대)': app.admissionMajorType,
      '세부유형': app.admissionDetailType,
      '계열': app.field,
      '모집단위': app.dept,
      '모집인원': app.quota,
      '선발유형': app.selectionMethod,
      '최저학력기준': app.minScoreReq,
      '전교과등급(100)': app.allSubjectGrade,
      '국영수사/과(100)': app.mainSubjectGrade,
      '대학환산점수': app.univConvertedScore,
      '대학환산등급': app.univConvertedGrade,
      '1단계': app.stage1,
      '최종단계': app.finalStage,
      '비고': app.note,
      '면접일자': app.interviewDate,
      '실기일자': app.practicalDate,
      '논술일자': app.essayDate,
      '최종발표일': app.finalAnnounceDate
    }))

    const worksheet = XLSX.utils.json_to_sheet(exportData)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, '수시지원현황')
    // 날짜는 한국 시간 기준 (toISOString 은 UTC 라 오전 9시 전엔 전날로 나옴)
    const kstDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
    XLSX.writeFile(workbook, `${actualFilename}_${kstDate}.xlsx`)
  }

  // File upload parser
  const loadCustomData = (parsedApps) => {
    if (Array.isArray(parsedApps) && parsedApps.length > 0) {
      applications.value = parsedApps
    }
  }

  // 우리 학교 데이터 기반 수능최저 및 실질 경쟁률 종합 통계 (동적 산출)
  const schoolMinScoreStats = computed(() => {
    const apps = applications.value || []
    const minApps = apps.filter(a => a.hasMinScore || (a.minScoreReq && !a.minScoreReq.includes('없음') && a.minScoreReq.length > 2))
    
    // 수시 지원 데이터 미등록 또는 수능최저 전형 미존재 시 (더미 데이터 노출 방지)
    if (minApps.length === 0) {
      return {
        totalMinApps: 0,
        avgInitialRate: '-',
        avgRealRate: '-',
        avgEffectiveRate: '-',
        gpaCount: 0,
        gpaInitialRate: '-',
        gpaRealRate: '-',
        gpaEffectiveRate: '-',
        avgPassRate: '-',
        gpaPassRate: '-',
        schoolPassRate: '-',
        easeFactor: '-'
      }
    }

    const benchmarkList = (csatPassRateTable.value && csatPassRateTable.value.length > 0)
      ? csatPassRateTable.value
      : DEFAULT_CSAT_PASS_RATE_BENCHMARK

    let initialSum = 0
    let realSum = 0
    let effectiveSum = 0
    let passRateSum = 0
    let count = 0

    let gpaInitialSum = 0
    let gpaRealSum = 0
    let gpaEffectiveSum = 0
    let gpaPassRateSum = 0
    let gpaCount = 0

    minApps.forEach(app => {
      const normAppUniv = String(app.univName || '').replace(/\(.*\)/g, '').trim()
      const normAppDept = String(app.dept || '').trim()
      const normAppType = String(app.admissionDetailType || app.admissionType || '').trim()
      const isGpa = normAppType.includes('교과') || String(app.admissionType || '').includes('교과')

      let found = benchmarkList.find(item => {
        const itemUniv = String(item.univName || '').replace(/\(.*\)/g, '').trim()
        const itemDept = String(item.dept || '').trim()
        const itemType = String(item.admissionType || '').trim()
        return normAppUniv.includes(itemUniv) && 
               (normAppDept.includes(itemDept) || itemDept.includes(normAppDept)) &&
               (normAppType.includes(itemType) || itemType.includes(normAppType))
      })

      if (!found) {
        found = benchmarkList.find(item => {
          const itemUniv = String(item.univName || '').replace(/\(.*\)/g, '').trim()
          const itemType = String(item.admissionType || '').trim()
          const isUnivMatch = normAppUniv.includes(itemUniv) || itemUniv.includes(normAppUniv)
          const isTypeMatch = (normAppType.includes('논술') && itemType.includes('논술')) ||
                              (normAppType.includes('교과') && itemType.includes('교과')) ||
                              (normAppType.includes('종합') && itemType.includes('종합'))
          return isUnivMatch && isTypeMatch
        })
      }

      if (!found) {
        found = benchmarkList.find(item => {
          const itemUniv = String(item.univName || '').replace(/\(.*\)/g, '').trim()
          return normAppUniv.includes(itemUniv) || itemUniv.includes(normAppUniv)
        })
      }

      let init = 0
      let pass = 0
      let fill = 100

      if (found) {
        init = Number(found.initialRate || 0)
        pass = Number(found.passRate || 0)
        fill = Number(found.fillRate || 100)
      } else {
        if (/논술/.test(normAppType)) {
          init = 34.2
          pass = 25.0
          fill = 50
        } else if (/한경|공주|충북|강원/.test(normAppUniv)) {
          init = 6.8
          pass = 38.0
          fill = 130
        } else if (/고려대|연세대|이화여대|한양대|경희대|세종대|숭실대/.test(normAppUniv)) {
          init = 10.5
          pass = 45.0
          fill = 150
        } else {
          init = 7.8
          pass = 37.4
          fill = 120
        }
      }

      if (init > 0) {
        const real = init * (pass / 100)
        const eff = real / (1 + fill / 100)
        initialSum += init
        realSum += real
        effectiveSum += eff
        passRateSum += pass
        count++

        if (isGpa) {
          gpaInitialSum += init
          gpaRealSum += real
          gpaEffectiveSum += eff
          gpaPassRateSum += pass
          gpaCount++
        }
      }
    })

    const avgInitialRate = count > 0 ? Number((initialSum / count).toFixed(1)) : '-'
    const avgRealRate = count > 0 ? Number((realSum / count).toFixed(1)) : '-'
    const avgEffectiveRate = count > 0 ? Number((effectiveSum / count).toFixed(1)) : '-'
    const avgPassRate = count > 0 ? Number((passRateSum / count).toFixed(1)) : '-'
    const easeFactor = (typeof avgRealRate === 'number' && avgRealRate > 0) ? Number((avgInitialRate / avgRealRate).toFixed(1)) : '-'

    const gpaInitialRate = gpaCount > 0 ? Number((gpaInitialSum / gpaCount).toFixed(1)) : '-'
    const gpaRealRate = gpaCount > 0 ? Number((gpaRealSum / gpaCount).toFixed(1)) : '-'
    const gpaEffectiveRate = gpaCount > 0 ? Number((gpaEffectiveSum / gpaCount).toFixed(1)) : '-'
    const gpaPassRate = gpaCount > 0 ? Number((gpaPassRateSum / gpaCount).toFixed(1)) : '-'

    const curYear = String(selectedAcademicYear.value || '2027')
    const yearStats = reactiveMultiYearStats.byYear[curYear]
    // 자료가 없으면 이번 지원 자료의 실충족률, 그것도 없으면 '-'
    const schoolPassRate = (yearStats && yearStats.csatMinPassRate != null) ? yearStats.csatMinPassRate : avgRealRate

    return {
      totalMinApps: minApps.length,
      avgInitialRate,
      avgRealRate,
      avgEffectiveRate,
      gpaCount,
      gpaInitialRate,
      gpaRealRate,
      gpaEffectiveRate,
      avgPassRate,
      gpaPassRate,
      schoolPassRate,
      easeFactor
    }
  })

  return {
    auth,
    schoolMinScoreStats,
    applications,
    officialStats,
    selectedClass,
    defaultClass,
    applyTabDefaultClass,
    multiYearClass,
    selectedField,
    selectedType,
    selectedMajorType,
    selectedRegion,
    searchKeyword,
    matchesTopFilters,
    adminMaskMode,
    adminMaskToggle,
    cycleAdminMaskMode,
    adminMaskLabel,
    adminMaskTooltip,
    MASK_MODES,
    isPrivacyMasked,
    filteredApplications,
    scopeApplicationCount,
    currentStats,
    currentTargetTotalStudents,
    enrolledLabel,
    enrolledSubText,
    applicantLabel,
    currentApplicantRate,
    basicSchoolStats,
    resetFilters,
    exportToExcel,
    loadCustomData,
    maskName,
    maskStudentGradeClass,
    maskShortClassNum,
    maskClassBadge,
    maskGpa,
    isFullMaskActive,
    formatGrade,
    formatStudentCode,
    selectedAcademicYear,
    availableAcademicYears,
    selectedScope,
    scopeOptions: SCOPE_OPTIONS,
    setAcademicYear,
    setScope,
    refreshYearSheets: () => initYearSheets(true),
    ensureStatDataInitialized,
    resetStatSessionData,
    isLoadingYearData,
    hasLoadedYearData,
    yearDataError,
    reloadCurrentYear: () => applyYearAndScope(selectedAcademicYear.value, selectedScope.value, true),
    multiYearStats: reactiveMultiYearStats,
    filteredMultiYear,
    filteredMultiYearAllClasses,
    isDropdownFilterActive,
    generateMultiYearStatsForYear,
    resetMultiYearStatsForYear,
    syncAllAvailableSheetYears,
    mockExamRecords,
    studentMockExamsMap,
    isLoadingMockExams,
    loadMockExamData,
    csatMinScoreTable,
    isLoadingCsatMinScore,
    loadCsatMinScoreData,
    csatPassRateTable,
    isLoadingCsatPassRate,
    loadCsatPassRateData,
    cohortTrackingData,
    isLoadingCohortTracking,
    loadCohortMockTracking,
    comprehensiveAiReport,
    isLoadingComprehensiveAiReport,
    loadComprehensiveAiReport,
    compileComprehensiveStatPayload,
    getSeniorApplications,
    loadPeriodData,
    sheetSyncedAt: latestSheetSyncedAt
  }
}

// Aliases for seamless imports across all components
export { useStatData as useData }
