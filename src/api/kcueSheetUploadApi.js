// 대교협 '수시진학관리' xlsx 업로드 (구글시트 'YYYY수시' 탭 대체)
// 서버: scratch/kcue_supabase_phase11_xlsx_upload.sql
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'

const CHUNK_ROWS = 200

// 통계·지원 건 계산이 직접 읽는 열 (없으면 업로드를 막음)
export const REQUIRED_COLUMNS = ['반', '번호', '이름', '대학명', '1단계', '최종단계', '불합격사유', '최초후보순위', '등록여부']

async function rpc(name, params) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw new Error(error.message || '서버 오류가 발생했습니다.')
  return data
}

const p2 = n => String(n).padStart(2, '0')

/** 파일명 '(2026년12월16일)' → { asOf: ISO, year: 대입 학년도 } (3월 이후면 다음 해 대입) */
export function guessFromFileName(name) {
  const m = String(name || '').match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/)
  if (!m) return { asOf: '', year: '' }
  const y = +m[1], mo = +m[2], d = +m[3]
  return {
    asOf: `${y}-${p2(mo)}-${p2(d)}T23:59`,
    year: String(mo >= 3 ? y + 1 : y)
  }
}

function normCell(v, header) {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`
  if (typeof v === 'number') return isFinite(v) ? v : ''
  if (typeof v === 'string') {
    // 텍스트 접두 따옴표 ("'-") 제거 + 앞뒤 공백 제거 ('경영학부 ' 같은 대교협 원본의 끝 공백 → 기존 시트 값과 같게)
    const s = v.replace(/^'/, '').trim()
    // 숫자로 보이는 글자는 숫자로 (구글시트가 숫자로 읽던 값과 같게: '917.60' → 917.6). '(56)' 같은 묶음 표기는 그대로 둠
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s.trim())) return Number(s.trim())
    return s
  }
  return v
}

/**
 * xlsx → 구글시트 동기화(SupabaseSync.gs)와 같은 모양의 행 배열
 *  · 1행 = 열 이름 (빈 칸은 col_N), 2행부터 전부 행으로 (원본 행 번호 r 유지, 완전히 빈 행은 제외)
 */
export async function parseSusiXlsx(file) {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  let picked = null
  for (const n of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true, range: 0 })
    const head = (rows[0] || []).map(v => String(v ?? '').trim())
    if (head.includes('이름') && head.includes('대학명')) { picked = { name: n, rows }; break }
  }
  if (!picked) throw new Error("'이름'·'대학명' 열이 있는 시트를 찾지 못했습니다. 대교협 '수시진학관리' 파일이 맞는지 확인하세요.")

  const values = picked.rows
  const header = (values[0] || []).map(v => String(v ?? '').trim())
  const keys = header.map((h, j) => h || `col_${j}`)
  const rows = []
  for (let i = 1; i < values.length; i++) {
    const raw = values[i] || []
    const c = []
    const o = {}
    let has = false
    for (let j = 0; j < header.length; j++) {
      const val = normCell(raw[j], header[j])
      c.push(val)
      if (val !== '') { has = true; o[keys[j]] = val }
    }
    if (has) rows.push({ r: i + 1, c, o })
  }
  const missing = REQUIRED_COLUMNS.filter(h => !header.includes(h))
  const dataRows = rows.filter(r => String(r.o['이름'] || '').trim() !== '').length
  return { sheetName: picked.name, header, rows, missing, dataRows }
}

export const listSheets = () => rpc('kcue_staff_sheet_list', {})

export async function uploadAndPreview({ year, header, rows, fileName, asOf }, onProgress) {
  const batchId = await rpc('kcue_staff_sheet_upload_begin', {
    p_year: year,
    p_header: header,
    p_expected_rows: rows.length,
    p_file_name: fileName,
    p_as_of: new Date(asOf).toISOString()
  })
  try {
    for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
      await rpc('kcue_staff_sheet_upload_push', { p_batch_id: batchId, p_rows: rows.slice(i, i + CHUNK_ROWS) })
      onProgress?.(Math.min(i + CHUNK_ROWS, rows.length), rows.length)
    }
    const preview = await rpc('kcue_staff_sheet_upload_preview', { p_batch_id: batchId })
    // 학생·교사 입력과 충돌하는 건 (12단계 SQL 이 없는 서버면 목록 없이 진행)
    let conflicts = []
    try { conflicts = (await rpc('kcue_staff_sheet_upload_conflicts', { p_batch_id: batchId })) || [] } catch (e) { conflicts = null }
    return { batchId, preview, conflicts }
  } catch (e) {
    await cancelUpload(batchId).catch(() => {})
    throw e
  }
}

export const commitUpload = (batchId, exclude = []) =>
  rpc('kcue_staff_sheet_upload_commit', { p_batch_id: batchId, p_exclude: exclude })
export const cancelUpload = batchId => rpc('kcue_staff_sheet_upload_cancel', { p_batch_id: batchId })
export const rollbackUpload = year => rpc('kcue_staff_sheet_upload_rollback', { p_year: year })
export const rebuildNow = () => rpc('kcue_staff_rebuild', {})
