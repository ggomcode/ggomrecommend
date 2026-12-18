/**
 * 학교장추천·농어촌 전형 모집요강 xlsx 업로드 (Supabase 직접 저장, 대입학년도별)
 *  서버 함수: scratch/track_xlsx_upload.sql (track_upload_replace / _rollback / _history)
 */
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'
import { TRACK_KINDS, parseTrackWorkbook, diffTrackRows, buildTrackWorkbook } from '../utils/trackXlsx'
import { syncRegionalToUniversities } from './admin'
import { sortRuralTracks } from './ruralApi'
import { sortRegionalRows } from '../utils/admissionTrackRules'
import { TRACK_TABLES, clearTrackYearCache, hasColumn } from './trackYearApi'

const SQL_MISSING = /track_upload_|admission_year|Could not find the function/i

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    const m = error.message || String(error)
    if (SQL_MISSING.test(m) && /does not exist|Could not find/i.test(m)) {
      throw new Error('서버에 xlsx 업로드 기능(track_xlsx_upload.sql)이 아직 설치되지 않았거나 예전 버전입니다. 관리자에게 SQL 실행을 요청하세요.')
    }
    throw new Error(m)
  }
  return data
}

/** 저장된 학년도별 건수 { 2027: 413, … } — 학년도 열이 없으면 null */
export async function trackYearCounts(kind) {
  const { data, error } = await supabase.from(TRACK_TABLES[kind]).select('admission_year').limit(10000)
  if (error) return null
  const out = {}
  for (const r of data || []) out[r.admission_year] = (out[r.admission_year] || 0) + 1
  return out
}

const NO_YEAR_COL_MSG = '서버 DB에 대입학년도(admission_year) 열이 없습니다. 이 학교 Supabase SQL Editor에서 scratch/track_xlsx_upload.sql 을 실행한 뒤 새로고침하세요.'
const isNoYearCol = e => /admission_year/.test(e?.message || '') && /does not exist|schema cache/i.test(e?.message || '')

/** 그 학년도 전체 행 */
export async function fetchTrackRows(kind, year) {
  let q = supabase.from(TRACK_TABLES[kind]).select('*')
  if (year != null) q = q.eq('admission_year', year)
  const { data, error } = await q
  if (error) throw (isNoYearCol(error) ? new Error(NO_YEAR_COL_MSG) : error)
  return kind === 'principal' ? sortRegionalRows(data || []) : sortRuralTracks(data || [])
}

/** 파일 읽기 (학년도와 무관) */
export async function readTrackFile(kind, file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  return parseTrackWorkbook(kind, wb)
}

/** 읽은 파일 ↔ 그 학년도 DB 비교 */
export async function diffForYear(kind, parsed, year) {
  if (kind === 'principal' && !(await hasColumn('regional_recommendations', 'track_category'))) {
    throw new Error('서버 DB에 전형유형(track_category) 열이 없습니다. 이 학교 Supabase SQL Editor에서 최신 scratch/track_xlsx_upload.sql 을 실행한 뒤 새로고침하세요.')
  }
  const current = await fetchTrackRows(kind, year)
  // 파일에 없는 열은 기존 값 유지
  const diff = diffTrackRows(kind, parsed.rows, current, { keepKeys: parsed.missingKeys || [] })
  return { diff, currentCount: current.length }
}

export async function commitTrackUpload(kind, year, rows, fileName) {
  const res = await rpc('track_upload_replace', { p_kind: kind, p_year: year, p_rows: rows, p_file_name: fileName || null })
  clearTrackYearCache()
  return { ...res, ...(await afterChange(kind)) }
}

export async function rollbackTrackUpload(kind, year) {
  const res = await rpc('track_upload_rollback', { p_kind: kind, p_year: year })
  clearTrackYearCache()
  return { ...res, ...(await afterChange(kind)) }
}

export async function trackUploadHistory(kind) {
  return (await rpc('track_upload_history', { p_kind: kind })) || []
}

/** 학추는 반영 뒤 2단계 대학 목록(universities)을 '지금 쓰는 학년도' 자료로 다시 맞춤 (기존 동기화와 같은 동작) */
async function afterChange(kind) {
  if (kind !== 'principal') return {}
  try {
    return { univSync: await syncRegionalToUniversities() }
  } catch (e) {
    return { univSyncError: e.message }
  }
}

export function downloadTrackTemplate(kind) {
  XLSX.writeFile(buildTrackWorkbook(kind), `${TRACK_KINDS[kind].fileName}_빈양식.xlsx`)
}

/** 기존 자료(그 학년도) 내려받기 — 같은 양식이라 고쳐서 그대로 다시 올릴 수 있음 */
export async function downloadTrackRows(kind, year) {
  const rows = await fetchTrackRows(kind, year)
  XLSX.writeFile(buildTrackWorkbook(kind, rows, year), `${TRACK_KINDS[kind].fileName}_${year}대입_기존자료.xlsx`)
  return rows.length
}
