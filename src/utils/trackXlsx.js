/**
 * 학교장추천(학추)·농어촌 전형 모집요강 xlsx — 양식·읽기·비교 (순수 함수, DB 의존 없음)
 *
 *  · 머리글(열 이름)로 열을 찾으므로 열 순서가 바뀌거나 위에 제목 줄이 있어도 읽습니다.
 *  · 구글시트 내보내기 파일(농어촌: 4행 머리글, 학추: 1행 머리글)과 빈 양식 모두 같은 방식으로 읽습니다.
 *  · 행 식별 키
 *      농어촌: 구분 + 메디컬 + 대학 + 전형유형 + 전형명
 *      학추  : 지역 + 대학명 + 전형 + 전형명   (중앙대 지역균형처럼 서울/경기 캠퍼스가 따로 있음)
 *    키가 같은 기존 행은 id 를 그대로 이어받아 '수정'으로 처리 → 학생 신청(rural_applications.track_id) 연결 유지
 */
import * as XLSX from 'xlsx'
import { normalizeQuotaLimitRaw, normalizeUnivName, sortRegionalRows, getTrackCategory, getRecruitQuota } from './admissionTrackRules.js'

const RURAL_COLUMNS = [
  { key: 'term_type', header: '구분', required: true, width: 8, note: '수시 또는 정시' },
  { key: 'medical_type', header: '메디컬', width: 8, note: '의/치/한/약/수 (해당 없으면 빈칸)' },
  { key: 'region', header: '지역', width: 8, note: '서울, 경기, 인천 …' },
  { key: 'univ_name', header: '대학', required: true, width: 22, note: '예: 가천대 (성남)' },
  { key: 'track_type', header: '전형유형', required: true, width: 10, note: '교과/종합/실기, 정시는 가/나/다' },
  { key: 'track_name', header: '전형명', required: true, width: 22, note: '예: 농어촌학생' },
  { key: 'recruitment_quota', header: '모집인원', width: 10, note: '숫자 또는 글' },
  { key: 'eval_method', header: '전형방법', width: 26, note: '예: 학생부100' },
  { key: 'suneung_minimum', header: '수능최저', width: 18, note: '' },
  { key: 'remarks', header: '비고', width: 40, note: '기회균형 구분, 수능최저 등' }
]

const PRINCIPAL_COLUMNS = [
  { key: 'term_type', header: '구분', aliases: ['수시정시', '수시/정시'], width: 8, note: '수시 또는 정시 (빈칸이면 올리는 화면에서 고른 구분)' },
  { key: 'region', header: '지역', width: 8, note: '서울, 경기, 인천 … (빈칸이면 위 행을 이어받음)' },
  { key: 'univ_name', header: '대학명', required: true, width: 22, note: '빈칸이면 위 행을 이어받음. ○○대 → ○○대학교 자동 변환' },
  { key: 'track_category', header: '전형유형', aliases: ['전형', '전형구분'], required: true, width: 8, note: '교과 / 종합 (빈칸이면 위 행을 이어받음)' },
  { key: 'track_name', header: '전형명', required: true, width: 20, note: '예: 지역균형' },
  { key: 'recruitment_quota', header: '모집정원', aliases: ['모집인원'], width: 10, note: '숫자 (예: 261)' },
  { key: 'quota_limit', header: '인원제한', width: 10, note: '숫자, 3% 또는 0.03 (비율)' },
  { key: 'grad_condition', header: '졸업년도조건', width: 12, note: '예: 2025 (졸업 연도 이후 지원 가능), × = 졸업생 불가' },
  { key: 'csat_min', header: '수능최저학력기준', width: 14, note: '○ / × 등' },
  { key: 'target_students', header: '본교지원가능여부', width: 14, note: '× = 본교 지원 불가' },
  { key: 'remarks', header: '사전마감여부', width: 12, note: '마감 등' }
]

export const TRACK_KINDS = {
  rural: {
    label: '농어촌 및 기회균형(농어촌) 전형',
    table: 'rural_tracks',
    sheetName: '농어촌',
    fileName: '농어촌전형_모집요강',
    columns: RURAL_COLUMNS,
    keyFields: ['term_type', 'medical_type', 'univ_name', 'track_type', 'track_name'],
    compareFields: RURAL_COLUMNS.map(c => c.key)
  },
  principal: {
    label: '학교장추천 전형',
    table: 'regional_recommendations',
    sheetName: '학추',
    fileName: '학교장추천전형_모집요강',
    columns: PRINCIPAL_COLUMNS,
    keyFields: ['term_type', 'region', 'univ_name', 'track_category', 'track_name'],
    compareFields: ['seq_no', ...PRINCIPAL_COLUMNS.map(c => c.key)]
  }
}

/** 선택 열: 대입학년도 (있으면 파일의 학년도로 씀, 없으면 화면에서 고른 학년도) */
export const YEAR_HEADER = '대입학년도'
const YEAR_HEADERS = ['대입학년도', '학년도', '대입년도']
const MIN_YEAR = 2020
const MAX_YEAR = 2100

const normHeader = v => String(v ?? '').replace(/\([^)]*\)/g, '').replace(/\s+/g, '').trim()

/** '2027', 2027, '2027학년도' → 2027 (범위 밖이면 null) */
export function toAdmissionYear(v) {
  const m = String(v ?? '').match(/(20\d{2})/)
  if (!m) return null
  const y = Number(m[1])
  return y >= MIN_YEAR && y <= MAX_YEAR ? y : null
}

/** 셀 값 → 글자. 숫자는 그대로 문자열로 (2025, 0.03 …) */
function cellText(v) {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).trim()
}

/** 값 비교용 정규화 (null 과 빈칸을 같게) */
const cmp = v => (v == null ? '' : String(v).trim())
/** 키 비교용: 공백 제거 */
const keyText = v => cmp(v).replace(/\s+/g, '')

function findHeader(matrix, columns) {
  const required = columns.filter(c => c.required)
  for (let r = 0; r < Math.min(matrix.length, 20); r++) {
    const row = matrix[r] || []
    const map = {}
    row.forEach((cell, ci) => {
      const h = normHeader(cell)
      const col = columns.find(c => normHeader(c.header) === h) ||
        columns.find(c => (c.aliases || []).some(a => normHeader(a) === h))
      if (col && map[col.key] == null) map[col.key] = ci
    })
    if (required.every(c => map[c.key] != null)) return { rowIdx: r, map }
  }
  return null
}

/**
 * 워크북 읽기 → { sheetName, headerRow, rows, errors, warnings, missingOptional }
 *  rows: DB 열 이름으로 된 객체 (학추는 seq_no 포함, 정렬 완료)
 */
export function parseTrackWorkbook(kind, workbook) {
  const def = TRACK_KINDS[kind]
  if (!def) throw new Error('알 수 없는 종류: ' + kind)

  let picked = null
  for (const name of workbook.SheetNames || []) {
    const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' })
    const h = findHeader(matrix, def.columns)
    if (h) { picked = { name, matrix, ...h }; break }
  }
  if (!picked) {
    const need = def.columns.filter(c => c.required).map(c => c.header).join(', ')
    throw new Error(`머리글(${need})이 있는 시트를 찾지 못했습니다. 빈 양식의 열 이름을 그대로 쓰세요.`)
  }

  const { matrix, rowIdx, map } = picked
  const missingCols = def.columns.filter(c => !c.required && map[c.key] == null)
  const missingOptional = missingCols.map(c => c.header)
  const missingKeys = missingCols.map(c => c.key)
  const get = (row, key) => (map[key] == null ? '' : cellText(row[map[key]]))
  const errors = []
  const warnings = []
  const rows = []

  // 학년도: ① '대입학년도' 열  ② 머리글 위 제목 줄의 '2027학년도'
  const yearCol = (matrix[rowIdx] || []).findIndex(c => YEAR_HEADERS.includes(normHeader(c)))
  const rowYears = new Map() // 엑셀 행 번호 → 학년도
  let titleYear = null
  for (let r = 0; r < rowIdx && titleYear == null; r++) {
    for (const c of matrix[r] || []) {
      const m = String(c ?? '').match(/(20\d{2})\s*(?:학년도|대입)/)
      if (m && toAdmissionYear(m[1])) { titleYear = Number(m[1]); break }
    }
  }
  const readYear = (row, line) => {
    if (yearCol < 0) return
    const raw = cellText(row[yearCol])
    if (!raw) return
    const y = toAdmissionYear(raw)
    if (y == null) errors.push(`${line}행: 대입학년도 '${raw}'를 읽을 수 없습니다 (예: 2027)`)
    else rowYears.set(line, y)
  }

  if (kind === 'rural') {
    for (let r = rowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || []
      const o = {}
      def.columns.forEach(c => { o[c.key] = get(row, c.key) })
      if (def.columns.every(c => !o[c.key])) continue // 빈 줄
      const line = r + 1
      readYear(row, line)
      if (o.term_type !== '수시' && o.term_type !== '정시') {
        errors.push(`${line}행: 구분은 '수시' 또는 '정시'여야 합니다 (지금: '${o.term_type || '빈칸'}')`)
        continue
      }
      if (!o.univ_name || !o.track_name) {
        errors.push(`${line}행: 대학과 전형명은 비울 수 없습니다`)
        continue
      }
      if (!o.track_type) warnings.push(`${line}행: 전형유형이 비어 있습니다 (${o.univ_name} ${o.track_name})`)
      o.medical_type = o.medical_type || '없음'
      o._line = line
      rows.push(o)
    }
  } else {
    let lastRegion = ''
    let lastUniv = ''
    let lastCat = ''
    for (let r = rowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || []
      const o = {}
      def.columns.forEach(c => { o[c.key] = get(row, c.key) })
      if (def.columns.every(c => !o[c.key])) continue
      const line = r + 1
      readYear(row, line)
      let univ = normalizeUnivName(o.univ_name)
      // 병합 셀처럼 비운 대학명/지역/전형은 위 행을 이어받음 (기존 구글시트 동기화와 같은 규칙)
      if (univ) {
        lastUniv = univ
        if (o.region) lastRegion = o.region; else o.region = lastRegion
        if (o.track_category) lastCat = o.track_category; else o.track_category = lastCat
      } else if (o.track_name && lastUniv) {
        univ = lastUniv
        o.region = o.region || lastRegion
        o.track_category = o.track_category || lastCat
      }
      if (!univ || !o.track_name) {
        errors.push(`${line}행: 대학명과 전형명은 비울 수 없습니다`)
        continue
      }
      o.univ_name = univ
      if (o.term_type && o.term_type !== '수시' && o.term_type !== '정시') {
        errors.push(`${line}행: 구분은 '수시' 또는 '정시'여야 합니다 (지금: '${o.term_type}')`)
        continue
      }
      o.quota_limit = normalizeQuotaLimitRaw(o.quota_limit)
      // 표에 있는데 화면에서 쓰지 않는 칸은 기존 동기화처럼 빈칸으로
      Object.assign(o, {
        evaluation_method: '', reflected_subjects: '', reflected_indicators: '', course_unit_reflection: '',
        grade_ratio: '', grad_semesters: '', career_elective_method: ''
      })
      o._line = line
      rows.push(o)
    }
  }

  // 같은 키 중복 검사
  const seen = new Map()
  for (const o of rows) {
    const k = trackRowKey(kind, o)
    if (seen.has(k)) errors.push(`${o._line}행: ${seen.get(k)}행과 같은 전형이 두 번 들어 있습니다 (${describeRow(kind, o)})`)
    else seen.set(k, o._line)
  }

  // 한 파일 = 한 학년도
  const colYears = [...new Set(rowYears.values())].sort()
  if (colYears.length > 1) errors.push(`한 파일에는 한 대입 연도만 넣을 수 있습니다 (지금: ${colYears.join(', ')})`)
  if (colYears.length === 1 && rowYears.size < rows.length) {
    warnings.push(`대입학년도가 비어 있는 행이 ${rows.length - rowYears.size}건 있습니다 → ${colYears[0]}대입으로 저장`)
  }
  const fileYear = colYears.length === 1 ? colYears[0] : (colYears.length === 0 ? titleYear : null)
  const fileYearSource = colYears.length === 1 ? '대입학년도 열' : (fileYear ? '제목 줄' : '')

  const finalRows = kind === 'principal' ? sortRegionalRows(rows) : rows
  return { sheetName: picked.name, headerRow: rowIdx + 1, rows: finalRows, errors, warnings, missingOptional, missingKeys, fileYear, fileYearSource }
}

/**
 * 행의 칸 값. 학추 전형유형·모집정원은 recruitment_quota 칸에 교과/종합이 든 파일도 읽음
 */
export function fieldVal(kind, row, f) {
  if (kind === 'principal' && f === 'term_type') return row.term_type === '정시' ? '정시' : '수시'
  if (kind === 'principal' && f === 'track_category') return getTrackCategory(row)
  if (kind === 'principal' && f === 'recruitment_quota') return getRecruitQuota(row)
  return row[f]
}

export function trackRowKey(kind, row) {
  return TRACK_KINDS[kind].keyFields.map(f => keyText(fieldVal(kind, row, f))).join('|')
}

export function describeRow(kind, row) {
  return kind === 'rural'
    ? `${row.term_type} ${row.univ_name} ${row.track_type} ${row.track_name}${row.medical_type && row.medical_type !== '없음' ? ` [${row.medical_type}]` : ''}`
    : `${row.term_type === '정시' ? '[정시] ' : ''}${row.region} ${row.univ_name} ${getTrackCategory(row)} ${row.track_name}`
}

/**
 * 새 행 ↔ 현재 DB 행 비교. 같은 키의 기존 id 를 새 행에 붙여 줌.
 *  → { rows(id 포함, DB 저장용), added, changed:[{row, fields}], removed, unchanged }
 */
/** 느슨한 키: 지역·전형구분·메디컬 표기가 달라도 같은 전형으로 보기 위한 2차 맞춤 */
function looseRowKey(kind, row) {
  return kind === 'rural'
    ? [keyText(row.term_type), keyText(row.univ_name), keyText(row.track_name)].join('|')
    : [keyText(normalizeUnivName(cmp(row.univ_name))), keyText(row.track_name)].join('|')
}

/** 중간 키(학추): 지역 + 대학 + 전형명 — 전형유형이 없거나 달라도, 캠퍼스(지역)가 다른 같은 이름 전형은 구분 */
const regionKey = v => keyText(v).replace(/(특별자치시|특별자치도|특별시|광역시|도)$/, '')
function midRowKey(kind, row) {
  return kind === 'rural'
    ? looseRowKey(kind, row)
    : [regionKey(row.region), keyText(normalizeUnivName(cmp(row.univ_name))), keyText(row.track_name)].join('|')
}

export function diffTrackRows(kind, incoming, existing, { keepKeys = [] } = {}) {
  const def = TRACK_KINDS[kind]
  const used = new Set()
  const index = keyFn => {
    const m = new Map()
    for (const e of existing || []) {
      const k = keyFn(kind, e)
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(e)
    }
    return m
  }
  const exact = index(trackRowKey)
  const mid = index(midRowKey)
  const loose = index(looseRowKey)
  const take = (map, k) => {
    const list = map.get(k) || []
    const hit = list.find(e => !used.has(e))
    if (hit) used.add(hit)
    return hit
  }
  // 1차: 정확한 키 → 2차: 지역+대학+전형명 → 3차: 남은 것끼리 대학+전형명 (순서대로)
  const matches = incoming.map(o => take(exact, trackRowKey(kind, o)))
  incoming.forEach((o, i) => { if (!matches[i]) matches[i] = take(mid, midRowKey(kind, o)) })
  incoming.forEach((o, i) => { if (!matches[i]) matches[i] = take(loose, looseRowKey(kind, o)) })

  const added = []
  const changed = []
  let unchanged = 0
  const rows = incoming.map((o, i) => {
    const clean = { ...o }
    delete clean._line
    const match = matches[i]
    if (!match) { added.push(clean); return clean }
    clean.id = match.id
    // 파일에 없는 열은 기존 값 유지 (예: 모집정원 열이 없는 시트를 올려도 모집정원은 그대로)
    for (const k of keepKeys) clean[k] = fieldVal(kind, match, k) ?? ''
    const fields = def.compareFields.filter(f => cmp(fieldVal(kind, match, f)) !== cmp(clean[f]))
      .map(f => ({ field: f, before: cmp(fieldVal(kind, match, f)), after: cmp(clean[f]) }))
    if (fields.length) changed.push({ row: clean, fields })
    else unchanged++
    return clean
  })
  const removed = (existing || []).filter(e => !used.has(e))
  return { rows, added, changed, removed, unchanged }
}

export function columnLabel(kind, key) {
  if (key === 'seq_no') return '순번'
  const c = TRACK_KINDS[kind].columns.find(x => x.key === key)
  return c ? c.header : key
}

/**
 * 빈 양식(rows 없음) 또는 기존 자료 워크북. 첫 열 '대입학년도'
 *  year: 기존 자료의 학년도(모든 행에 채움). 빈 양식은 빈칸 — 올릴 때 화면에서 고른 학년도로 저장
 */
export function buildTrackWorkbook(kind, rows = [], year = null) {
  const def = TRACK_KINDS[kind]
  const header = [YEAR_HEADER, ...def.columns.map(c => c.header)]
  const body = rows.map(r => [year ?? r.admission_year ?? '', ...def.columns.map(c => {
    const v = fieldVal(kind, r, c.key)
    if (kind === 'rural' && c.key === 'medical_type' && (v === '없음' || v == null)) return ''
    return v == null ? '' : v
  })])
  const ws = XLSX.utils.aoa_to_sheet([header, ...body])
  ws['!cols'] = [{ wch: 10 }, ...def.columns.map(c => ({ wch: c.width }))]
  const guide = XLSX.utils.aoa_to_sheet([
    ['열 이름', '필수', '적는 법'],
    [YEAR_HEADER, '', '예: 2027. 비우면 올릴 때 화면에서 고른 대입 연도(오늘 날짜 기준 자동, 바꿀 수 있음)로 저장. 한 파일에는 한 대입 연도만'],
    ...def.columns.map(c => [c.header, c.required ? '필수' : '', c.note]),
    [],
    ['※ 첫 시트의 1행 열 이름은 바꾸지 마세요. 열 순서는 바뀌어도 됩니다.'],
    ['※ 올리면 그 대입 연도 자료만 이 파일 내용으로 바뀝니다. 다른 대입 연도 자료는 그대로입니다.'],
    ['※ 그 대입 연도에서 파일에 없는 전형은 지워집니다.'],
    ['※ 반영 전 미리보기에서 추가·변경·삭제 건수를 확인할 수 있고, 반영 후에도 직전 상태로 되돌릴 수 있습니다.']
  ])
  guide['!cols'] = [{ wch: 18 }, { wch: 6 }, { wch: 60 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, def.sheetName)
  XLSX.utils.book_append_sheet(wb, guide, '작성 안내')
  return wb
}
