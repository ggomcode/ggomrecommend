// 로그인 화면 대입·학사 캘린더 자료
//  예전: 대입 일정 구글 시트(주요일정·원서접수마감·4년제일정·전문대일정·학사일정 탭)를 브라우저가 직접 읽음
//  지금: Supabase 의 admission_schedule(대입 일정) + school_events(학사일정) — 관리자 환경설정에서 xlsx 로 올림
import { fetchAdmissionRows, fetchSchoolEventRows, classifyClassChange, dowOf } from '../api/scheduleApi.js'
import { getCurrentAcademicYear } from '../utils/academicYear.js'

const CACHE_KEY = 'pcm_admission_calendar_cache_v11'
const CACHE_TIME_KEY = 'pcm_admission_calendar_cache_time_v11'
const CACHE_TTL_MS = 30 * 60 * 1000 // 30분

const OLD_CACHE_KEYS = [5, 6, 7, 8, 9, 10].flatMap((v) => [`pcm_admission_calendar_cache_v${v}`, `pcm_admission_calendar_cache_time_v${v}`])
  .concat(['pcm_admission_sheet_id'])

function emptyData(extra = {}) {
  return {
    majorList: [],
    deadlineByDate: {},
    fourYearByDate: {},
    juniorByDate: {},
    academicByDate: {},
    academicEvents: [],
    rangeEvents: [],
    lastUpdated: null,
    ...extra,
  }
}

export function clearAdmissionCalendarCache() {
  try { [CACHE_KEY, CACHE_TIME_KEY, ...OLD_CACHE_KEYS].forEach((k) => localStorage.removeItem(k)) } catch {}
}

/** 캘린더에 쓸 자료가 있는지 (예전 '시트 ID 등록 여부' 자리) */
export async function checkAdmissionSheetStatus() {
  return { configured: true, sheetId: 'supabase', confirmed: true }
}

export function getCachedAdmissionCalendarData() {
  try {
    const cachedData = localStorage.getItem(CACHE_KEY)
    const cachedTime = localStorage.getItem(CACHE_TIME_KEY)
    if (cachedData && cachedTime && Date.now() - parseInt(cachedTime, 10) < CACHE_TTL_MS) {
      const parsed = JSON.parse(cachedData)
      if (parsed && !parsed.unconfigured) return parsed
    }
  } catch {}
  return null
}

/**
 * 대입 일정 + 학사일정 조회 → 캘린더 자료
 *  대입 일정은 지금 대입 학년도 ±1, 학사일정은 전체(한 해 수백 줄)
 */
export async function fetchAdmissionCalendarData({ forceRefresh = false } = {}) {
  try { OLD_CACHE_KEYS.forEach((k) => localStorage.removeItem(k)) } catch {}
  if (!forceRefresh) {
    const cached = getCachedAdmissionCalendarData()
    if (cached) return cached
  }

  const cur = Number(getCurrentAcademicYear())
  let admRows = []
  let eventRows = []
  let failed = 0
  const errors = []
  try { admRows = await fetchAdmissionRows([cur - 1, cur, cur + 1]) } catch (e) { failed++; errors.push(e) }
  try { eventRows = await fetchSchoolEventRows() } catch (e) { failed++; errors.push(e) }
  if (failed === 2) {
    console.warn('캘린더 자료 조회 실패:', errors)
    const msg = String(errors[0]?.message || '')
    if (/does not exist|Could not find the table|schema cache/.test(msg)) {
      return emptyData({ unconfigured: true })
    }
    throw new Error('캘린더 자료를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.')
  }

  const data = buildCalendarData(admRows, eventRows)
  if (!admRows.length && !eventRows.length) data.unconfigured = true
  if (!data.unconfigured) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data))
      localStorage.setItem(CACHE_TIME_KEY, String(Date.now()))
    } catch (e) {
      console.warn('캘린더 캐시 저장 실패:', e)
    }
  }
  return data
}

const COLOR_PALETTES = {
  major: [
    { name: 'emerald', bg: '#ecfdf5', border: '#a7f3d0', text: '#065f46', bar: '#10b981' },
    { name: 'sky', bg: '#f0f9ff', border: '#bae6fd', text: '#0369a1', bar: '#0ea5e9' },
    { name: 'teal', bg: '#f0fdfa', border: '#99f6e4', text: '#115e59', bar: '#14b8a6' },
    { name: 'amber', bg: '#fffbeb', border: '#fde68a', text: '#92400e', bar: '#f59e0b' },
  ],
}

/** 학사일정 행 → 날짜별 캘린더 항목 (행사·휴일·요일 시간표 바뀜) */
export function buildAcademicItems(eventRows) {
  const academicByDate = {}
  const academicEvents = []
  const seen = new Set()
  const add = (r, content, flags = {}) => {
    const key = `${r.event_date}|${content}`
    if (seen.has(key)) return
    seen.add(key)
    const item = {
      schoolYear: r.school_year,
      dateStr: r.event_date,
      dayOfWeek: dowOf(r.event_date),
      content,
      hours: '',
      isExam: false,
      isMockExam: false,
      isHoliday: false,
      isMilestone: false,
      ...flags,
    }
    ;(academicByDate[r.event_date] ||= []).push(item)
    academicEvents.push(item)
  }
  const gradeLabel = (g) => {
    const s = String(g || '').replace(/\s+/g, '')
    if (!s || /^(전체|전학년)$/.test(s)) return ''
    return ` (${s.replace(/학년/g, '')}학년)`
  }
  // 휴일 → 행사 → 시간표 바뀜 순서로 (캘린더 칸에 3줄까지 보임)
  eventRows.forEach((r) => {
    if (r.holiday_name) add(r, r.holiday_name, { isHoliday: true })
  })
  eventRows.forEach((r) => {
    if (!r.event_name || r.holiday_name) return
    const c = r.event_name
    add(r, `${c}${gradeLabel(r.grade)}`, {
      isExam: /시험|지필/.test(c),
      isMockExam: /모의|연합|학력평가/.test(c),
      isMilestone: /입학|개학|방학|졸업|종업|수능/.test(c),
    })
  })
  eventRows.forEach((r) => {
    if (r.holiday_name || r.period) return
    const cc = classifyClassChange(r.class_change)
    if (cc.type === 'swap_day') add(r, `${cc.day}요일 시간표${gradeLabel(r.grade)}`)
  })
  return { academicByDate, academicEvents }
}

/** Supabase 행 → 캘린더가 쓰는 모양 (예전 시트 파싱 결과와 같은 모양) */
export function buildCalendarData(admRows, eventRows) {
  const majorList = []
  const deadlineByDate = {}
  const fourYearByDate = {}
  const juniorByDate = {}

  admRows.forEach((r, i) => {
    const year = Number(r.admission_year)
    const s = r.start_date || null
    const e = r.end_date || null
    if (r.category === '주요일정') {
      const startDate = s || e
      const endDate = e || s
      majorList.push({
        id: `major-${year}-${i}`,
        admissionYear: year,
        group: r.kind || '공통',
        title: r.title || '',
        startDate,
        endDate,
        time: r.time_text || '',
        note: r.note || '',
        isRange: !!(s && e && s !== e),
      })
    } else if (r.category === '원서접수마감') {
      const d = e || s
      ;(deadlineByDate[d] ||= []).push({ university: r.univ_name || '', time: r.time_text || '', admissionYear: year })
    } else if (r.category === '4년제') {
      const d = s || e
      const type = r.kind || '일정'
      const bucket = (fourYearByDate[d] ||= { items: [], typeCounts: {} })
      bucket.items.push({ university: r.univ_name || '', type, track: r.track || '', time: r.time_text || '', note: r.note || '', admissionYear: year })
      bucket.typeCounts[type] = (bucket.typeCounts[type] || 0) + 1
    } else if (r.category === '전문대') {
      const round = r.track || '수시'
      const kind = r.kind || '일정'
      const addJ = (d, type) => {
        if (!d) return
        const bucket = (juniorByDate[d] ||= { items: [], typeCounts: {} })
        bucket.items.push({ university: r.univ_name || '', round, type, note: r.note || '', admissionYear: year })
        bucket.typeCounts[type] = (bucket.typeCounts[type] || 0) + 1
      }
      if (kind === '면접' || kind === '실기') {
        // 예전 시트: 시작·마감 칸이 따로 → '수시1차 면접시작' / '수시1차 면접마감'
        addJ(s, `${round} ${kind}시작`)
        addJ(e, `${round} ${kind}마감`)
      } else if (s && e && s !== e) {
        addJ(s, `${round} ${kind} 시작`)
        addJ(e, `${round} ${kind} 마감`)
      } else {
        addJ(s || e, `${round} ${kind}`)
      }
    }
  })

  const rangeEvents = []
  majorList.forEach((ev, idx) => {
    if (ev.startDate && ev.endDate && ev.startDate <= ev.endDate) {
      rangeEvents.push({
        id: ev.id,
        track: 'major',
        title: ev.title,
        group: ev.group,
        admissionYear: ev.admissionYear,
        startDate: ev.startDate,
        endDate: ev.endDate,
        isMultiDay: ev.startDate !== ev.endDate,
        time: ev.time,
        note: ev.note,
        palette: COLOR_PALETTES.major[idx % COLOR_PALETTES.major.length],
      })
    }
  })

  const { academicByDate, academicEvents } = buildAcademicItems(eventRows)
  return {
    majorList,
    deadlineByDate,
    fourYearByDate,
    juniorByDate,
    academicByDate,
    academicEvents,
    rangeEvents,
    lastUpdated: new Date().toISOString(),
  }
}
