/**
 * 학교장추천·농어촌 전형 모집요강 xlsx 업로드 (Supabase 직접 저장)
 *  서버 함수: scratch/track_xlsx_upload.sql (track_upload_replace / _rollback / _history)
 */
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'
import { TRACK_KINDS, parseTrackWorkbook, diffTrackRows, buildTrackWorkbook } from '../utils/trackXlsx'
import { syncRegionalToUniversities, getRegionalRecommendations } from './admin'
import { sortRuralTracks } from './ruralApi'

const SQL_MISSING = /function .*track_upload_.* does not exist|Could not find the function/i

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    if (SQL_MISSING.test(error.message || '')) {
      throw new Error('서버에 xlsx 업로드 기능(track_xlsx_upload.sql)이 아직 설치되지 않았습니다. 관리자에게 SQL 실행을 요청하세요.')
    }
    throw new Error(error.message || String(error))
  }
  return data
}

/** 지금 DB 에 들어 있는 전체 행 */
export async function fetchCurrentTracks(kind) {
  if (kind === 'principal') return await getRegionalRecommendations()
  const { data, error } = await supabase.from('rural_tracks').select('*')
  if (error) throw error
  return sortRuralTracks(data || [])
}

/** 파일 읽기 + 현재 DB 와 비교 */
export async function prepareTrackUpload(kind, file) {
  const buffer = await file.arrayBuffer()
  const wb = XLSX.read(buffer, { type: 'array' })
  const parsed = parseTrackWorkbook(kind, wb)
  const current = await fetchCurrentTracks(kind)
  const diff = diffTrackRows(kind, parsed.rows, current)
  return { parsed, diff, currentCount: current.length }
}

export async function commitTrackUpload(kind, rows, fileName) {
  const res = await rpc('track_upload_replace', { p_kind: kind, p_rows: rows, p_file_name: fileName || null })
  const after = await afterChange(kind)
  return { ...res, ...after }
}

export async function rollbackTrackUpload(kind) {
  const res = await rpc('track_upload_rollback', { p_kind: kind })
  const after = await afterChange(kind)
  return { ...res, ...after }
}

export async function trackUploadHistory(kind) {
  return (await rpc('track_upload_history', { p_kind: kind })) || []
}

/** 학추는 반영 뒤 2단계 대학 목록(universities)을 DB 자료로 다시 맞춤 (기존 동기화와 같은 동작) */
async function afterChange(kind) {
  if (kind !== 'principal') return {}
  try {
    const s = await syncRegionalToUniversities()
    return { univSync: s }
  } catch (e) {
    return { univSyncError: e.message }
  }
}

function saveWorkbook(wb, name) {
  XLSX.writeFile(wb, name)
}

export function downloadTrackTemplate(kind) {
  saveWorkbook(buildTrackWorkbook(kind), `${TRACK_KINDS[kind].fileName}_빈양식.xlsx`)
}

export async function downloadCurrentTracks(kind) {
  const rows = await fetchCurrentTracks(kind)
  const stamp = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  saveWorkbook(buildTrackWorkbook(kind, rows), `${TRACK_KINDS[kind].fileName}_현재DB_${stamp}.xlsx`)
  return rows.length
}
