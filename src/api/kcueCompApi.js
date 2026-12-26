// 대입 경쟁률 자료 (학년도별) — 구글 스프레드시트 동기화 대신 xlsx 로 관리
//  서버: ggom_scratch/kcue_comp_xlsx_upload.sql (comp_batches / comp_rows / comp_current)
//  · 통계는 이 자료로 학생 지원 건의 경쟁률을 자동으로 짝지음 (전문대 제외)
//  · 보충 자료(서울대·한예종 등)는 서버가 올릴 때마다 다시 붙임 → [지금 내용 받기]에는 나오지 않음
import { supabase } from '../utils/supabaseClient'

export const COMP_HEADERS = [
  '학년도', '대학명', '지역', '전형명', '선발유형', '통합그룹명', '계열', '모집단위',
  '모집인원(표시용)', '모집인원(합산용)', '지원인원', '경쟁률(표시용)', '경쟁률(수치)', '통합모집학과군',
]
// 꼭 있어야 하는 열 (경쟁률은 둘 중 하나)
export const COMP_REQUIRED = ['대학명', '지역', '모집단위']
const RATE_NAMES = ['경쟁률(수치)', '경쟁률']

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 교사·관리자만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. ggom_scratch/kcue_comp_xlsx_upload.sql 을 먼저 실행하세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

export const listComp = () => rpc('kcue_staff_comp_list')
export const rollbackComp = (year) => rpc('kcue_staff_comp_rollback', { p_year: Number(year) })

/** 그 학년도 현재 자료 → [머리글, ...행] (보충 자료 제외) */
export async function fetchCompAoa(year, onProgress = null) {
  const out = [COMP_HEADERS.slice()]
  const PAGE = 5000
  for (let off = 0; ; off += PAGE) {
    const rows = (await rpc('kcue_staff_comp_rows', { p_year: Number(year), p_offset: off, p_limit: PAGE })) || []
    rows.forEach((r) => out.push(r.map((v) => (v == null ? '' : v))))
    onProgress?.(out.length - 1)
    if (rows.length < PAGE) break
  }
  return out
}

const norm = (v) => String(v ?? '').replace(/\s+/g, '')
const p2 = (n) => String(n).padStart(2, '0')
function cellValue(v) {
  if (v == null) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`
  if (typeof v === 'number') return isFinite(v) ? v : ''
  return v
}

/**
 * xlsx 행 배열 → 올릴 준비 (머리글 줄은 첫 10줄 중 대학명·모집단위가 있는 줄)
 * @returns {{ header, rows:[{r,c}], missing:string[], extra:string[], otherYears:string[] }}
 */
export function prepareCompRows(aoa, year) {
  const hIdx = aoa.slice(0, 10).findIndex((row) => {
    const names = (row || []).map(norm)
    return names.includes('대학명') && names.includes('모집단위')
  })
  if (hIdx === -1) throw new Error("머리글 줄을 찾지 못했습니다. '대학명'·'모집단위' 열이 있는 [빈 양식]에 맞춰 주세요.")
  const header = (aoa[hIdx] || []).map((v) => String(v ?? '').trim())
  const names = header.map(norm)
  const missing = COMP_REQUIRED.filter((h) => !names.includes(h))
  if (!RATE_NAMES.some((h) => names.includes(h))) missing.push('경쟁률(수치)')
  const extra = header.filter((h) => h && !COMP_HEADERS.map(norm).includes(norm(h)) && norm(h) !== '모집인원' && norm(h) !== '경쟁률')
  const width = header.length
  const yIdx = names.indexOf('학년도')
  const otherYears = new Set()
  const rows = []
  for (let i = hIdx + 1; i < aoa.length; i++) {
    const raw = aoa[i] || []
    const c = Array.from({ length: width }, (_, j) => cellValue(raw[j]))
    if (!c.some((v) => String(v).trim() !== '')) continue
    if (yIdx !== -1) {
      const y = String(c[yIdx] ?? '').trim()
      if (y && !y.startsWith(String(year))) otherYears.add(y)
    }
    rows.push({ r: i + 1, c })
  }
  if (rows.length > 999998) throw new Error('줄이 너무 많습니다.')
  return { header, rows, missing, extra, otherYears: [...otherYears].slice(0, 5) }
}

/** 올리기: begin → push(나눠서) → commit. 실패하면 그 학년도 자료는 그대로 */
export async function uploadComp(year, prepared, fileName, onProgress = null) {
  const { header, rows } = prepared
  if (!rows.length) throw new Error('올릴 자료 줄이 없습니다.')
  const batchId = await rpc('kcue_staff_comp_upload_begin', {
    p_year: Number(year), p_header: header, p_expected_rows: rows.length, p_file_name: fileName || '',
  })
  try {
    const CHUNK = 1500
    for (let i = 0; i < rows.length; i += CHUNK) {
      await rpc('kcue_staff_comp_upload_push', { p_batch_id: batchId, p_rows: rows.slice(i, i + CHUNK) })
      onProgress?.(Math.min(i + CHUNK, rows.length), rows.length)
    }
    return await rpc('kcue_staff_comp_upload_commit', { p_batch_id: batchId })
  } catch (e) {
    try { await rpc('kcue_staff_comp_upload_cancel', { p_batch_id: batchId }) } catch (_) { /* 서버가 1시간 뒤 정리 */ }
    throw e
  }
}
