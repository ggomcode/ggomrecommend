// 대입 일정 · 학사일정 (구글 시트 대신 Supabase, 학년도별 xlsx 관리)
//  서버: scratch/schedule_supabase.sql
//  · admission_schedule : 대입 일정 — 예전 시트의 주요일정·원서접수마감·4년제일정·전문대일정 4개 탭을 '한 줄 = 일정 하나' 한 형식으로
//  · school_events      : 학사일정 — 예전 출석부 시트 '행사및휴일' A:I 와 같은 칸 (학교마다 다름)
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'

export const ADM_CATEGORIES = ['주요일정', '원서접수마감', '4년제', '전문대']
export const ADM_HEADERS = ['학년도', '분류', '구분', '일정명', '대학', '전형/모집시기', '지역', '시작일', '종료일', '시각', '비고']
export const EVENT_HEADERS = ['날짜', '요일', '학년', '교시(빈칸=종일)', '행사(등교일)', '창체/변경수업', '원적/선택', '휴일(비등교)', '급식(빈칸=자동, O/X)']
const DOW = ['일', '월', '화', '수', '목', '금', '토']

// ── 공통 ──────────────────────────────────────────────────────────
async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 교사·관리자만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. scratch/schedule_supabase.sql 을 먼저 실행하세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

const norm = (v) => String(v ?? '').replace(/\s+/g, '')
const p2 = (n) => String(n).padStart(2, '0')
const str = (v) => String(v ?? '').trim()

/** 'YYYY-MM-DD' → 'YYYY.MM.DD.' (시트에서 쓰던 모양) */
export const toDot = (iso) => (iso ? `${iso.slice(0, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)}.` : '')
export const dowOf = (iso) => (iso ? DOW[new Date(`${iso}T00:00:00`).getDay()] : '')

function validIso(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${p2(m)}-${p2(d)}`
}

/**
 * 날짜 칸 → 'YYYY-MM-DD' (못 읽으면 null)
 *  엑셀 날짜(일련번호)·2026.09.07.·2026-09-07·2026년 9월 9일 수·9/7·9월 7일 등.
 *  연도가 없으면 baseYear(3~12월) / baseYear+1(1~2월)
 */
export function toIsoDate(v, baseYear) {
  if (v == null || v === '') return null
  if (v instanceof Date) return isNaN(v.getTime()) ? null : validIso(v.getFullYear(), v.getMonth() + 1, v.getDate())
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null
    // 엑셀 날짜 일련번호 (1899-12-30 기준 일수, 시각 부분은 버림)
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000)
    return validIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
  }
  const s = String(v).trim()
  if (!s) return null
  let m = s.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/)
  if (m) return validIso(+m[1], +m[2], +m[3])
  m = s.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/)
  if (m) return validIso(+m[1], +m[2], +m[3])
  const withYear = (mo, d) => validIso(mo <= 2 ? baseYear + 1 : baseYear, mo, d)
  m = s.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일?/)
  if (m && baseYear) return withYear(+m[1], +m[2])
  m = s.match(/^(\d{1,2})\s*[./]\s*(\d{1,2})\.?(?:\s*\(.\))?$/)
  if (m && baseYear) return withYear(+m[1], +m[2])
  if (/^\d{5}(\.\d+)?$/.test(s)) return toIsoDate(Number(s), baseYear)
  return null
}

/**
 * '9/7~30', '12/21~23', '12/28~1/3', '9/7' → { start, end, bad }
 *  전문대 칸은 연도 없이 적는 칸 — 구글 시트가 '1/24'를 입력한 해(예: 2026)의 날짜로 바꿔 두므로
 *  날짜 칸이어도 월·일만 쓰고 연도는 학년도로 다시 붙임 (3~12월 = baseYear, 1~2월 = baseYear+1)
 */
function parseRangeText(v, baseYear) {
  if (v == null || v === '') return { start: null, end: null, bad: false }
  if (typeof v === 'number' || v instanceof Date) {
    const iso = toIsoDate(v, baseYear)
    const mo = iso ? +iso.slice(5, 7) : 0
    const d = iso ? validIso(mo <= 2 ? baseYear + 1 : baseYear, mo, +iso.slice(8, 10)) : null
    return { start: d, end: d, bad: !d }
  }
  const s = String(v).trim()
  if (!s) return { start: null, end: null, bad: false }
  const parts = s.split(/~|∼|〜/)
  if (parts.length === 2) {
    const start = toIsoDate(parts[0].trim(), baseYear)
    let b = parts[1].trim()
    let end = null
    if (/^\d{1,2}$/.test(b) && start) {
      end = validIso(+start.slice(0, 4), +start.slice(5, 7), +b)
    } else {
      end = toIsoDate(b, baseYear)
    }
    return { start, end, bad: !start || !end }
  }
  const d = toIsoDate(s, baseYear)
  return { start: d, end: d, bad: !d }
}

/** 한 시트 → { raw, disp } 행 배열 (raw: 날짜는 일련번호, disp: 화면에 보이는 글자) */
function sheetRows(ws) {
  return {
    raw: XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true }),
    disp: XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }),
  }
}

export async function readWorkbook(file) {
  return XLSX.read(await file.arrayBuffer(), { type: 'array' })
}

/** 여러 시트 xlsx 내려받기: sheets = [{ name, aoa, widths? }] */
export function downloadSheets(sheets, fileName) {
  const wb = XLSX.utils.book_new()
  sheets.forEach(({ name, aoa, widths }) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }))
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31))
  })
  XLSX.writeFile(wb, fileName)
}

async function selectAllPaged(build) {
  const out = []
  const PAGE = 1000
  for (let off = 0; ; off += PAGE) {
    const { data, error } = await build().range(off, off + PAGE - 1)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return out
}

// ── 대입 일정 ─────────────────────────────────────────────────────
export const listAdmissionSchedule = () => rpc('staff_admission_schedule_list')
export const rollbackAdmissionSchedule = (year, category) => rpc('staff_admission_schedule_rollback', { p_year: Number(year), p_category: category })
export const replaceAdmissionSchedule = (year, categories, rows) =>
  rpc('staff_admission_schedule_replace', { p_year: Number(year), p_categories: categories, p_rows: rows })

/** 대입 일정 행 (years: 학년도 배열, 없으면 전체) */
export async function fetchAdmissionRows(years = null) {
  if (!supabase) return []
  return selectAllPaged(() => {
    let q = supabase.from('admission_schedule')
      .select('admission_year, category, sort_no, kind, title, univ_name, track, region, start_date, end_date, time_text, note')
    if (years?.length) q = q.in('admission_year', years.map(Number))
    return q.order('admission_year').order('category').order('sort_no').order('id')
  })
}

/** 대입 일정 행 → xlsx 행 배열 (통일 형식) */
export function admissionRowsToAoa(rows) {
  const aoa = [ADM_HEADERS.slice()]
  rows.forEach((r) => aoa.push([
    r.admission_year, r.category, r.kind || '', r.title || '', r.univ_name || '', r.track || '', r.region || '',
    toDot(r.start_date), toDot(r.end_date), r.time_text || '', r.note || '',
  ]))
  return aoa
}
export const ADM_COL_WIDTHS = [7, 11, 12, 30, 20, 26, 12, 12, 12, 8, 30]

function normCategory(v) {
  const s = norm(v)
  if (!s) return null
  if (s.startsWith('주요')) return '주요일정'
  if (s.includes('원서')) return '원서접수마감'
  if (s.startsWith('4년') || s.startsWith('사년') || s.startsWith('일반대')) return '4년제'
  if (s.startsWith('전문')) return '전문대'
  return null
}

/**
 * 대입 일정 xlsx → 올릴 행
 *  ① 통일 형식 시트(머리글에 '분류'·'시작일') — [빈 양식]·[지금 내용 받기] 모양
 *  ② 예전 구글 시트를 xlsx 로 받은 파일 — '주요일정'·'원서접수마감'·'4년제일정'·'전문대일정' 탭을 알아서 바꿈
 * @returns {{ rows, categories:string[], counts:{}, warnings:string[], otherYears:{}, source:string }}
 */
export function parseAdmissionWorkbook(wb, year) {
  const Y = Number(year)
  const base = Y - 1
  const rows = []
  const warnings = []
  const otherYears = {}
  const sources = []
  const W = (m) => { if (warnings.length < 200) warnings.push(m) }

  const yearOk = (cell, where) => {
    const t = str(cell)
    if (!t) return true
    const n = parseInt(t, 10)
    if (n === Y) return true
    otherYears[t] = (otherYears[t] || 0) + 1
    return false
  }
  const dateCell = (raw, where, label) => {
    if (raw == null || str(raw) === '') return null
    const d = toIsoDate(raw, base)
    if (!d) W(`${where}: ${label} '${str(raw)}' 을(를) 날짜로 읽지 못함`)
    return d
  }
  const push = (r) => rows.push(r)

  // ① 통일 형식
  const unifiedSheets = new Set()
  for (const sn of wb.SheetNames) {
    const { raw, disp } = sheetRows(wb.Sheets[sn])
    const hIdx = raw.slice(0, 10).findIndex((row) => {
      const names = (row || []).map(norm)
      return names.includes('분류') && (names.includes('시작일') || names.includes('종료일'))
    })
    if (hIdx === -1) continue
    unifiedSheets.add(sn)
    sources.push(`'${sn}' 시트(통일 형식)`)
    const names = raw[hIdx].map(norm)
    const col = (...cands) => { for (const c of cands) { const i = names.indexOf(norm(c)); if (i !== -1) return i } return -1 }
    const iY = col('학년도', '대입학년도'), iC = col('분류'), iK = col('구분'), iT = col('일정명'), iU = col('대학', '대학명')
    const iTr = col('전형/모집시기', '전형', '모집시기'), iR = col('지역'), iS = col('시작일'), iE = col('종료일', '마감일')
    const iTm = col('시각', '시간'), iN = col('비고')
    const g = (row, i) => (i === -1 ? '' : str(row[i]))
    for (let i = hIdx + 1; i < raw.length; i++) {
      const r = raw[i] || []
      const d = disp[i] || []
      if (!r.some((v) => str(v) !== '')) continue
      const where = `${sn} ${i + 1}행`
      if (iY !== -1 && !yearOk(r[iY], where)) continue
      const cat = normCategory(r[iC])
      if (!cat) { W(`${where}: 분류 '${str(r[iC])}' 을(를) 모름 (주요일정·원서접수마감·4년제·전문대) — 뺌`); continue }
      const start = dateCell(iS === -1 ? '' : r[iS], where, '시작일')
      const end = dateCell(iE === -1 ? '' : r[iE], where, '종료일')
      if (!start && !end) { W(`${where}: 날짜가 없어 뺌`); continue }
      push({
        category: cat, kind: g(d, iK), title: g(d, iT), univ_name: g(d, iU), track: g(d, iTr), region: g(d, iR),
        start_date: start, end_date: end, time_text: g(d, iTm), note: g(d, iN),
      })
    }
  }

  // ② 예전 시트 탭
  const findSheet = (...cands) => wb.SheetNames.find((n) => !unifiedSheets.has(n) && cands.some((c) => norm(n) === norm(c)))
  const legacy = (sn, fn) => {
    if (!sn) return
    const { raw, disp } = sheetRows(wb.Sheets[sn])
    if (raw.length < 2) return
    // 머리글이 여러 줄일 수 있음 (전문대: '면접' 아래 '시작/마감' 줄, A열 '대입 학년도'는 둘째 줄)
    const headTop = raw.slice(0, 3).map((r) => norm(r?.[0]))
    const firstData = raw.slice(1).find((r) => /^\d{4}$/.test(str(r?.[0]))) || []
    const off = (headTop.some((h) => h.includes('학년도') || h.includes('대입')) || /^\d{4}$/.test(str(firstData[0]))) ? 1 : 0
    sources.push(`'${sn}' 탭`)
    for (let i = 1; i < raw.length; i++) {
      const r = raw[i] || []
      if (!r.some((v) => str(v) !== '')) continue
      const where = `${sn} ${i + 1}행`
      if (off) {
        const y0 = str(r[0])
        if (y0 && !/^\d{4}$/.test(y0)) continue // 머리글 줄
        if (!yearOk(r[0], where)) continue
      }
      fn(r, disp[i] || [], off, where)
    }
  }

  legacy(findSheet('주요일정'), (r, d, o, where) => {
    const title = str(d[o + 1])
    if (!title) return
    const start = dateCell(r[o + 2], where, '시작')
    const end = dateCell(r[o + 3], where, '마감')
    if (!start && !end) return
    push({ category: '주요일정', kind: str(d[o]) || '공통', title, univ_name: '', track: '', region: '',
      start_date: start, end_date: end, time_text: str(d[o + 4]), note: str(d[o + 5]) })
  })

  legacy(findSheet('원서접수마감'), (r, d, o, where) => {
    const dt = dateCell(r[o], where, '마감일')
    if (!dt) return
    push({ category: '원서접수마감', kind: '원서접수마감', title: '', univ_name: str(d[o + 2]), track: '', region: '',
      start_date: dt, end_date: dt, time_text: str(d[o + 1]), note: '' })
  })

  legacy(findSheet('4년제일정', '4년제'), (r, d, o, where) => {
    const dt = dateCell(r[o], where, '날짜')
    if (!dt) return
    push({ category: '4년제', kind: str(d[o + 2]) || '일정', title: '', univ_name: str(d[o + 3]), track: str(d[o + 4]), region: '',
      start_date: dt, end_date: dt, time_text: str(d[o + 5]), note: str(d[o + 6]) })
  })

  legacy(findSheet('전문대일정', '전문대'), (r, d, o, where) => {
    const univ = str(d[o + 3])
    if (!univ) return
    const round = str(d[o + 4]) || '수시'
    const region = [str(d[o + 1]), str(d[o + 2])].filter(Boolean).join(' ')
    const add = (kind, start, end) => {
      if (!start && !end) return
      push({ category: '전문대', kind, title: '', univ_name: univ, track: round, region, start_date: start, end_date: end, time_text: '', note: '' })
    }
    const rng = (cell, kind) => {
      const x = parseRangeText(cell, base)
      if (x.bad) W(`${where}: ${kind} '${str(cell)}' 을(를) 날짜로 읽지 못함`)
      add(kind, x.start, x.end)
    }
    const one = (cell, label) => {
      const x = parseRangeText(cell, base)
      if (x.bad) W(`${where}: ${label} '${str(cell)}' 을(를) 날짜로 읽지 못함`)
      return x.start
    }
    rng(r[o + 5], '원서접수')
    add('면접', one(r[o + 6], '면접 시작'), one(r[o + 7], '면접 마감'))
    add('실기', one(r[o + 8], '실기 시작'), one(r[o + 9], '실기 마감'))
    rng(r[o + 10], '합격자발표')
    rng(r[o + 11], '등록')
    rng(r[o + 12], '충원')
  })

  const counts = {}
  rows.forEach((r) => { counts[r.category] = (counts[r.category] || 0) + 1 })
  const categories = ADM_CATEGORIES.filter((c) => counts[c])
  // 날짜가 학년도와 동떨어진 줄
  rows.forEach((r) => {
    const d = r.start_date || r.end_date
    if (d && (d < `${Y - 1}-01-01` || d > `${Y}-12-31`)) W(`${r.category} ${r.univ_name || r.title}: 날짜 ${d} 가 ${Y}학년도와 동떨어짐`)
  })
  return { rows, categories, counts, warnings, otherYears, source: sources.join(', ') }
}

// ── 학사일정 ─────────────────────────────────────────────────────
export const listSchoolEvents = () => rpc('staff_school_events_list')
export const rollbackSchoolEvents = (year) => rpc('staff_school_events_rollback', { p_year: Number(year) })
export const replaceSchoolEvents = (year, rows) => rpc('staff_school_events_replace', { p_year: Number(year), p_rows: rows })

/** 학사일정 행 (years: 학사 학년도 배열, 없으면 전체) */
export async function fetchSchoolEventRows(years = null) {
  if (!supabase) return []
  return selectAllPaged(() => {
    let q = supabase.from('school_events')
      .select('school_year, sort_no, event_date, grade, period, event_name, class_change, placement, holiday_name, lunch')
    if (years?.length) q = q.in('school_year', years.map(Number))
    return q.order('school_year').order('sort_no').order('id')
  })
}

export function schoolEventsToAoa(rows) {
  const aoa = [EVENT_HEADERS.slice()]
  rows.forEach((r) => aoa.push([
    toDot(r.event_date), dowOf(r.event_date), r.grade || '', r.period || '', r.event_name || '',
    r.class_change || '', r.placement || '', r.holiday_name || '', r.lunch || '',
  ]))
  return aoa
}
export const EVENT_COL_WIDTHS = [12, 5, 6, 9, 18, 12, 9, 16, 10]

/** 출석부가 예전 '행사및휴일' 시트 CSV 와 똑같이 읽도록 CSV 글자로 */
export function schoolEventsToCsv(rows) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return schoolEventsToAoa(rows).map((r) => r.map(esc).join(',')).join('\n')
}

const CHANGCHE = ['자율', '자치', '동아리', '봉사', '진로']
export function classifyClassChange(v) {
  const s = norm(v)
  if (!s) return { type: '' }
  if (/^(X|×|✕|✖|Ｘ|없음|수업없음|휴강)$/i.test(s)) return { type: 'cancel' }
  if (s === '시험' || s.includes('지필')) return { type: 'exam' }
  const cc = CHANGCHE.find((c) => s.includes(c))
  if (cc) return { type: 'changche', category: cc === '자치' ? '자율' : cc }
  const m = s.match(/^([월화수목금])(?:요일)?([1-7])?(?:교시)?$/)
  if (m) return { type: m[2] ? 'swap_period' : 'swap_day', day: m[1], period: m[2] ? +m[2] : null }
  return { type: 'unknown' }
}

/**
 * 학사일정 xlsx → 올릴 행 + 검사
 *  시트: 이름에 '행사'가 든 시트, 없으면 첫 시트. 머리글: '날짜'로 시작하는 칸이 있는 줄 (첫 10줄)
 * @returns {{ rows, errors:string[], warnings:string[], sheetName }}
 */
export function parseSchoolEventsWorkbook(wb, year) {
  const Y = Number(year)
  const sn = wb.SheetNames.find((n) => n.includes('행사')) || wb.SheetNames[0]
  const { raw, disp } = sheetRows(wb.Sheets[sn])
  const errors = []
  const warnings = []
  const E = (m) => { if (errors.length < 100) errors.push(m) }
  const W = (m) => { if (warnings.length < 200) warnings.push(m) }

  let hIdx = raw.slice(0, 10).findIndex((row) => (row || []).some((v) => norm(v).startsWith('날짜')))
  const names = hIdx === -1 ? [] : raw[hIdx].map(norm)
  const find = (re, fallback) => { const i = names.findIndex((n) => re.test(n)); return i === -1 ? fallback : i }
  const iD = find(/^날짜/, 0), iW = find(/^요일/, 1), iG = find(/^학년/, 2), iP = find(/^교시/, 3), iE = find(/^행사/, 4)
  const iC = find(/창체|변경/, 5), iPl = find(/원적|선택/, 6), iH = find(/^휴일/, 7), iL = find(/^급식/, 8)
  const from = `${Y}-03-01`
  const to = `${Y + 1}-03-01`
  const rows = []
  for (let i = hIdx + 1; i < raw.length; i++) {
    const r = raw[i] || []
    const d = disp[i] || []
    if (!r.some((v) => str(v) !== '')) continue
    const where = `${i + 1}행`
    const date = toIsoDate(r[iD], Y)
    if (!date) { E(`${where}: 날짜 '${str(d[iD])}' 을(를) 읽지 못함`); continue }
    if (date < from || date >= to) { E(`${where}: ${toDot(date)} 은(는) ${Y}학년도(${Y}.3.1 ~ ${Y + 1}.2월 말) 밖`); continue }
    const row = {
      event_date: date,
      grade: str(d[iG]),
      period: str(d[iP]).replace(/교시/g, ''),
      event_name: str(d[iE]),
      class_change: str(d[iC]),
      placement: str(d[iPl]),
      holiday_name: str(d[iH]),
      lunch: str(d[iL]).toUpperCase(),
    }
    const dow = dowOf(date)
    const wd = str(d[iW]).replace('요일', '')
    if (wd && wd !== dow) W(`${where}: ${toDot(date)} 은(는) ${dow}요일인데 요일 칸이 '${wd}'`)
    if (row.grade && !/^(전체|전학년|[1-3]([,·/~\-][1-3])*)$/.test(norm(row.grade).replace(/학년/g, ''))) W(`${where}: 학년 '${row.grade}' 을(를) 모름`)
    if (row.period && !/^[1-7]([~\-][1-7])?(,[1-7]([~\-][1-7])?)*$/.test(norm(row.period))) W(`${where}: 교시 '${row.period}' 을(를) 모름 (1~7, 1~4, 1,2)`)
    if (classifyClassChange(row.class_change).type === 'unknown') W(`${where}: 창체/변경수업 '${row.class_change}' 을(를) 모름`)
    if (row.placement && !/^(원적|원적학급|선택|선택학급|선택과목)$/.test(norm(row.placement))) W(`${where}: 원적/선택 '${row.placement}' 을(를) 모름`)
    if (row.lunch && !/^[OX]$/.test(row.lunch)) W(`${where}: 급식 '${row.lunch}' 은(는) O 또는 X`)
    if (row.holiday_name && (row.period || row.class_change)) W(`${where}: 휴일인데 교시·수업 칸이 채워짐`)
    if ((dow === '토' || dow === '일') && !row.holiday_name && (row.class_change || row.event_name)) W(`${where}: 주말(${dow})에 수업·행사`)
    rows.push(row)
  }
  return { rows, errors, warnings, sheetName: sn, hasHeader: hIdx !== -1 }
}

/**
 * 학사일정 분석 (화면 요약용)
 *  휴일·행사·정기시험·창체·수업 없는 교시·시간표 바뀐 날·원적 수업·급식 없는 날
 */
export function analyzeSchoolEvents(rows) {
  const holidays = new Map()      // date -> name (평일만 따로 셈)
  const events = new Map()        // name -> { dates:Set, grades:Set }
  const examDays = new Map()      // name -> Set(date)
  const changche = { 자율: 0, 동아리: 0, 봉사: 0, 진로: 0 }
  const changcheDays = { 자율: new Set(), 동아리: new Set(), 봉사: new Set(), 진로: new Set() }
  const cancelDates = new Set()
  let cancelPeriods = 0
  const swapDays = new Map()      // date -> '목요일 시간표' 등
  const wonjeokDates = new Set()
  let wonjeokPeriods = 0
  const noLunch = new Set()
  const periodCount = (p) => {
    const s = norm(p)
    if (!s) return 0
    let n = 0
    s.split(',').forEach((t) => {
      const m = t.match(/^([1-7])(?:[~\-]([1-7]))?$/)
      if (m) n += m[2] ? Math.abs(+m[2] - +m[1]) + 1 : 1
    })
    return n
  }
  rows.forEach((r) => {
    const d = r.event_date
    if (r.holiday_name) holidays.set(d, r.holiday_name)
    if (r.event_name) {
      const k = r.event_name
      if (!events.has(k)) events.set(k, { dates: new Set(), grades: new Set() })
      events.get(k).dates.add(d)
      events.get(k).grades.add(r.grade || '전체')
    }
    const cc = classifyClassChange(r.class_change)
    const pc = periodCount(r.period)
    if (cc.type === 'exam' || /정기시험|지필/.test(r.event_name || '')) {
      const k = r.event_name || '시험'
      if (!examDays.has(k)) examDays.set(k, new Set())
      examDays.get(k).add(d)
    }
    if (cc.type === 'changche') { changche[cc.category] += pc || 1; changcheDays[cc.category].add(d) }
    if (cc.type === 'cancel') { cancelPeriods += pc || 7; cancelDates.add(d) }
    if (cc.type === 'swap_day') swapDays.set(d, `${cc.day}요일 시간표`)
    if (cc.type === 'swap_period' && !swapDays.has(d)) swapDays.set(d, '교시별 시간표 변경')
    if (/원적/.test(r.placement || '')) { wonjeokPeriods += pc || 1; wonjeokDates.add(d) }
    if (r.lunch === 'X') noLunch.add(d)
  })
  const weekdayHolidays = [...holidays.keys()].filter((d) => !['토', '일'].includes(dowOf(d)))
  const dates = rows.map((r) => r.event_date).sort()
  return {
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
    holidays: [...holidays.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, name]) => ({ date, name })),
    weekdayHolidayCount: weekdayHolidays.length,
    events: [...events.entries()].map(([name, v]) => ({ name, dates: [...v.dates].sort(), grades: [...v.grades] }))
      .sort((a, b) => a.dates[0].localeCompare(b.dates[0])),
    exams: [...examDays.entries()].map(([name, s]) => ({ name, dates: [...s].sort() })).sort((a, b) => a.dates[0].localeCompare(b.dates[0])),
    changche: Object.entries(changche).map(([name, periods]) => ({ name, periods, days: changcheDays[name].size })),
    cancelPeriods,
    cancelDays: cancelDates.size,
    swapDays: [...swapDays.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, label]) => ({ date, label })),
    wonjeokPeriods,
    wonjeokDays: wonjeokDates.size,
    noLunchDays: [...noLunch].sort(),
  }
}
