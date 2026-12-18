// 구글 시트 대신 xlsx 로 관리하는 자료 (서버: scratch/kcue_supabase_phase22_sheet_files.sql)
//   YYYY대입전형자료전송 · YYYY모의결과 · YYYY모의가채점 · YYYY모의등급컷 · YYYY수능최저 · 수능최저충족률
//  · 읽기: 교사·관리자 kcue_get_sheet / 게스트 kcue_guest_get_sheet → 원래 시트와 같은 행 배열(빈 줄 위치까지 그대로)
//  · 올리기: begin → push → commit (직전 본 하나는 [되돌리기]용으로 서버에 남음)
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'

export const MANAGED_SHEET_RE = /^(\d{4}(대입전형자료전송|모의결과|모의가채점|모의등급컷|수능최저|정시)|수능최저충족률)$/
export const isManagedSheet = (name) => MANAGED_SHEET_RE.test(String(name || '').trim())
/** 행 객체(o)를 함께 보관하는 시트 (서버 mode = object) */
export const isObjectSheet = (name) => /(모의결과|모의가채점)/.test(String(name || ''))
const isMockLike = (name) => /(모의|가채점)/.test(String(name || ''))

// 관리 화면에 보여 줄 종류
export const SHEET_KINDS = [
  { key: '대입전형자료전송', label: '대입전형자료전송', yearly: true, desc: '대교협 원서 전송 자료 (지원 건·학생 본인 확인의 기준)' },
  { key: '모의결과', label: '모의결과 (실채점)', yearly: true, desc: '모의고사·11월 수능 실채점 성적 (44열 표준, 1·2행 머리글)' },
  { key: '모의가채점', label: '모의가채점', yearly: true, desc: '가채점 원점수. 올릴 때 같은 학년도 모의등급컷으로 등급(AS:BB)을 자동 계산' },
  { key: '모의등급컷', label: '모의등급컷', yearly: true, desc: '가채점 등급 계산 기준표 (달마다 한 묶음, 노란 칸에 입력). 2028학년도~ 양식은 국어·수학 선택과목 없음, 탐구 통합사회·통합과학. 영어·한국사는 절대평가 기준 내장' },
  { key: '수능최저', label: '수능최저', yearly: true, desc: '대학·전형별 수능최저학력기준 목록' },
  { key: '수능최저충족률', label: '수능최저충족률', yearly: false, desc: '대학 발표 수능최저 충족률. A열 학년도로 해마다 누적 — [지금 내용 받기]에 새 학년도 줄을 더해 통째로 올림. 같은 대학·전형·모집단위는 가장 최근 학년도 값을 씀' },
  { key: '정시', label: '정시', yearly: true, desc: '대교협에서 내려받은 정시진학관리 xlsx 를 그대로 올림 (수시처럼 열 이름을 자동으로 맞춤). 대입 통계의 정시 범위에 쓰임' },
]
export const sheetNameOf = (kind, year) => (SHEET_KINDS.find((k) => k.key === kind)?.yearly ? `${year}${kind}` : kind)

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 교사·관리자만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. 관리자에게 22단계 SQL 실행을 요청하세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

// ── 읽기 ──
const sheetCache = new Map()   // name → { at, value }
const CACHE_MS = 60000

/** 서버 자료 → 원래 시트 모양의 행 배열 (1행 = 머리글, 빈 줄 위치 유지). 없으면 null */
export function sheetPayloadToAoa(p) {
  if (!p || !Array.isArray(p.header)) return null
  const aoa = [p.header.slice()]
  const rows = Array.isArray(p.rows) ? [...p.rows].sort((a, b) => a.r - b.r) : []
  for (const row of rows) {
    const idx = Number(row.r) - 1
    if (!(idx >= 1)) continue
    while (aoa.length < idx) aoa.push([])
    aoa[idx] = Array.isArray(row.d) ? row.d : (Array.isArray(row.c) ? row.c : [])
  }
  return aoa
}

/**
 * Supabase 에 있는 시트 한 장 읽기
 * @param {string} name 시트 이름
 * @param {{ guestToken?: string, force?: boolean }} opt
 * @returns {Promise<{ aoa: any[][], header: any[], header2: any[]|null, rows: any[], committedAt: string }|null>}
 */
export async function fetchManagedSheet(name, opt = {}) {
  if (!supabase || !name) return null
  const key = `${opt.guestToken ? 'g:' : ''}${name}`
  const hit = sheetCache.get(key)
  if (!opt.force && hit && Date.now() - hit.at < CACHE_MS) return hit.value
  const { data, error } = opt.guestToken
    ? await supabase.rpc('kcue_guest_get_sheet', { p_token: opt.guestToken, p_sheet_name: name })
    : await supabase.rpc('kcue_get_sheet', { p_sheet_name: name })
  if (error) throw new Error(error.message || '시트를 읽지 못했습니다.')
  const value = data ? { aoa: sheetPayloadToAoa(data), header: data.header || [], header2: data.header2 || null, rows: data.rows || [], committedAt: data.committed_at } : null
  sheetCache.set(key, { at: Date.now(), value })
  return value
}
export const clearManagedSheetCache = () => sheetCache.clear()

/** Supabase 에 있는 시트 이름 목록 (교사·관리자 또는 게스트) */
let namesCache = null
export async function fetchSupabaseSheetNames(guestToken = '') {
  if (!supabase) return []
  if (namesCache && Date.now() - namesCache.at < CACHE_MS && namesCache.g === !!guestToken) return namesCache.names
  try {
    const { data, error } = guestToken
      ? await supabase.rpc('kcue_guest_list_sheets', { p_token: guestToken })
      : await supabase.rpc('kcue_list_sheets')
    const names = !error && Array.isArray(data) ? data.map((x) => x.sheet_name).filter(Boolean) : []
    namesCache = { at: Date.now(), g: !!guestToken, names }
    return names
  } catch (e) {
    return []
  }
}

// ── 관리 화면 ──
export const listManagedTabs = () => rpc('kcue_staff_tab_list')
export const rollbackManagedTab = async (name) => { const r = await rpc('kcue_staff_tab_upload_rollback', { p_sheet_name: name }); clearManagedSheetCache(); return r }

/** 모의 계열 시트의 행 객체 키 (Apps Script 동기화와 같은 규칙: 1·2행 머리글이면 '국어_원점수') */
export function objectKeysOf(header, header2) {
  const keys = []
  let top = ''
  for (let j = 0; j < header.length; j++) {
    const t = String(header[j] ?? '').trim()
    if (t) top = t
    const s = header2 ? String(header2[j] ?? '').trim() : ''
    if (header2 && top && s) keys.push(`${top}_${s}`)
    else if (t) keys.push(t)
    else keys.push(`col_${j}`)
  }
  return keys
}

/**
 * 시트 통째로 올리기
 * @param {string} name 시트 이름
 * @param {any[][]} aoa 원래 시트 모양 행 배열 (1행 머리글, 모의 계열은 2행도 머리글)
 * @param {{ fileName?: string, display?: any[][] }} opt display: 화면 표시값 행 배열(없으면 aoa)
 */
export async function uploadManagedSheet(name, aoa, opt = {}, onProgress = null) {
  if (!isManagedSheet(name)) throw new Error(`올릴 수 없는 자료 이름입니다: ${name}`)
  const header = (aoa[0] || []).map((v) => (v == null ? '' : v))
  if (!header.some((v) => String(v).trim())) throw new Error('1행 머리글이 비어 있습니다.')
  const width = header.length
  const row2 = aoa[1] || []
  const twoRow = isMockLike(name) && row2.some((v) => /등급|표준점수|백분위|원점수|과목명/.test(String(v ?? '')))
  const header2 = twoRow ? Array.from({ length: width }, (_, j) => (row2[j] == null ? '' : row2[j])) : null
  const keys = isObjectSheet(name) ? objectKeysOf(header, header2) : null
  const dataStart = twoRow ? 2 : 1

  const out = []
  for (let i = 1; i < aoa.length; i++) {
    const raw = aoa[i] || []
    const c = Array.from({ length: width }, (_, j) => normalizeCell(raw[j]))
    if (!c.some((v) => v !== '')) continue
    const row = { r: i + 1, c }
    if (keys && i >= dataStart) {
      const o = { __row: c.slice() }
      c.forEach((v, j) => { if (v !== '') o[keys[j]] = v })
      row.o = o
    }
    if (!keys) {
      const disp = opt.display?.[i] || raw
      row.d = Array.from({ length: width }, (_, j) => (disp[j] == null ? '' : String(disp[j])))
    }
    out.push(row)
  }
  if (!out.length) throw new Error('올릴 자료 행이 없습니다.')

  const batchId = await rpc('kcue_staff_tab_upload_begin', {
    p_sheet_name: name, p_header: header, p_header2: header2, p_expected_rows: out.length, p_file_name: opt.fileName || '',
  })
  try {
    const CHUNK = 300
    for (let i = 0; i < out.length; i += CHUNK) {
      await rpc('kcue_staff_tab_upload_push', { p_batch_id: batchId, p_rows: out.slice(i, i + CHUNK) })
      onProgress?.(Math.min(i + CHUNK, out.length), out.length)
    }
    const res = await rpc('kcue_staff_tab_upload_commit', { p_batch_id: batchId })
    clearManagedSheetCache()
    return res
  } catch (e) {
    try { await rpc('kcue_staff_tab_upload_cancel', { p_batch_id: batchId }) } catch (_) { /* 서버가 1시간 뒤 정리 */ }
    throw e
  }
}

const p2 = (n) => String(n).padStart(2, '0')
/** Apps Script 동기화와 같은 값 정리: 날짜 → yyyy-MM-dd, 무한대 → '' */
function normalizeCell(v) {
  if (v == null) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`
  if (typeof v === 'number') return isFinite(v) ? v : ''
  return v
}

/** xlsx 파일 → { aoa(값), display(표시값), sheetName } — 첫 번째 시트 (이름이 같은 시트가 있으면 그 시트) */
export async function readXlsxFile(file, preferName = '') {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  const sn = wb.SheetNames.includes(preferName) ? preferName : wb.SheetNames[0]
  const ws = wb.Sheets[sn]
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true })
  const display = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true })
  return { aoa, display, sheetName: sn }
}

/** 행 배열 → xlsx 내려받기 */
export function downloadAoa(aoa, fileName, sheetName = 'Sheet1') {
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31))
  XLSX.writeFile(wb, fileName)
}

// ── 가채점 등급 자동 계산 (예전 Apps Script '모의등급컷 기준 등급 자동 변환 (AS:BB)' 과 같은 규칙) ──
export function cleanSubjName(name) {
  if (!name) return ''
  const s = String(name).replace(/[\r\n\s·ㆍ]+/g, '').replace(/[Ⅰ1]/g, '1').replace(/[Ⅱ2]/g, '2')
  if (s.startsWith('물리1') || s.startsWith('물리학1')) return '물리학1'
  if (s.startsWith('물리2') || s.startsWith('물리학2')) return '물리학2'
  if (s.startsWith('화학1') || s.startsWith('화1')) return '화학1'
  if (s.startsWith('화학2') || s.startsWith('화2')) return '화학2'
  if (s.startsWith('생명과학1') || s.startsWith('생명1') || s.startsWith('생물1')) return '생명과학1'
  if (s.startsWith('생명과학2') || s.startsWith('생명2') || s.startsWith('생물2')) return '생명과학2'
  if (s.startsWith('지구과학1') || s.startsWith('지학1') || s.startsWith('지구1')) return '지구과학1'
  if (s.startsWith('지구과학2') || s.startsWith('지학2') || s.startsWith('지구2')) return '지구과학2'
  return s
}
const isNum = (v) => v !== '' && v != null && !isNaN(Number(v))
/** 등급컷 시트 행 배열 → { 월: { 과목: [1~8등급 컷 원점수] } } */
export function parseAllMonthCutoffs(cRows) {
  const monthCutoffs = {}
  for (let r = 0; r < cRows.length; r++) {
    const txt = String(cRows[r]?.[0] ?? '').trim()
    if (!txt.includes('월')) continue
    const mNum = parseInt(txt, 10)
    if (isNaN(mNum)) continue
    monthCutoffs[mNum] = {}
    const subjRow = cRows[r + 1] || []
    const typeRow = cRows[r + 2] || []
    for (let c = 0; c < subjRow.length; c++) {
      const rawSubj = subjRow[c]
      if (!rawSubj) continue
      let sc = -1
      if (String(typeRow[c] ?? '').includes('원점수')) sc = c
      else if (String(typeRow[c + 1] ?? '').includes('원점수')) sc = c + 1
      else if (String(typeRow[c + 2] ?? '').includes('원점수')) sc = c + 2
      if (sc === -1) continue
      const cuts = []
      for (let g = 1; g <= 8; g++) {
        const v = cRows[r + 5 + g]?.[sc]
        cuts.push(isNum(v) ? Number(v) : null)
      }
      monthCutoffs[mNum][cleanSubjName(rawSubj)] = cuts
    }
  }
  return monthCutoffs
}
function calcCutoffGrade(score, cuts) {
  if (!isNum(score) || !cuts || !cuts.length) return ''
  const n = Number(score)
  for (let i = 0; i < cuts.length; i++) if (cuts[i] != null && n >= cuts[i]) return i + 1
  return 9
}
function calcStep(score, steps) {
  if (!isNum(score)) return ''
  const n = Number(score)
  for (let i = 0; i < steps.length; i++) if (n >= steps[i]) return i + 1
  return 9
}
const ENG = [90, 80, 70, 60, 50, 40, 30, 20]
const HIST = [40, 35, 30, 25, 20, 15, 10, 5]

/**
 * 가채점 행 배열(1·2행 머리글, 3행부터 학생)의 AS:BB(45~54열) 를 등급컷으로 채움
 * @returns {{ aoa: any[][], converted: number, monthsMissing: number[] }}
 */
export function applyTentativeGrades(aoa, cutoffAoa) {
  const monthCutoffs = parseAllMonthCutoffs(cutoffAoa || [])
  const out = aoa.map((r) => (Array.isArray(r) ? r.slice() : []))
  let converted = 0
  const missing = new Set()
  for (let i = 2; i < out.length; i++) {
    const row = out[i]
    const name = String(row[5] ?? '').trim()
    if (!name) continue
    const month = parseInt(row[0], 10) || 3
    const mCuts = monthCutoffs[month] || monthCutoffs[3] || {}
    if (!monthCutoffs[month]) missing.add(month)
    const kS = String(row[6] ?? '').trim()
    const mS = String(row[13] ?? '').trim()
    const i1 = String(row[25] ?? '').trim()
    const i2 = String(row[30] ?? '').trim()
    // 과목 이름으로 컷을 찾고, 없으면 영역 컷 (2028학년도~ 국어·수학 선택과목 없음, 탐구 통합사회·통합과학 1과목)
    const cutOf = (subj, ...fallbacks) => mCuts[cleanSubjName(subj)] || fallbacks.map((f) => mCuts[f]).find(Boolean)
    const inqCut = (subj) => (/(과학|물리|화학|생명|지구)/.test(String(subj))
      ? cutOf(subj, '통합과학', '과학탐구')
      : cutOf(subj, '통합사회', '사회탐구'))
    const vals = [
      kS, calcCutoffGrade(row[9], cutOf(kS, '국어')),
      mS, calcCutoffGrade(row[16], cutOf(mS, '수학')),
      calcStep(row[20], ENG), calcStep(row[35], HIST),   // 영어·한국사: 절대평가 기준 내장
      i1, calcCutoffGrade(row[26], inqCut(i1)),
      i2, calcCutoffGrade(row[31], inqCut(i2)),
    ]
    while (row.length < 54) row.push('')
    for (let k = 0; k < 10; k++) row[44 + k] = vals[k]
    converted++
  }
  // 머리글 폭도 54칸으로
  for (let h = 0; h < Math.min(2, out.length); h++) while (out[h].length < 54) out[h].push('')
  return { aoa: out, converted, monthsMissing: [...missing] }
}
