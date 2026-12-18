/**
 * 학교장추천·농어촌 전형 모집요강의 '대입학년도' 결정 (admission_year 열)
 *
 *  · 화면은 '지금 대입학년도'(한국시간 3월 1일 기준, academicYear.js) 자료를 씁니다.
 *  · 그 학년도 자료가 아직 없으면 그 이전 학년도 중 가장 최근 자료를, 그것도 없으면 가장 최근 자료를 씁니다.
 *    (예: 2027.3.1 에 2028 대입으로 넘어갔지만 2028 요강을 아직 안 올린 경우 → 2027 자료)
 *  · 서버에 admission_year 열이 아직 없으면(SQL 실행 전) null → 학년도 구분 없이 예전처럼 동작
 */
import { supabase } from '../utils/supabaseClient'
import { getAdmissionYearNumber } from '../utils/academicYear'

export const TRACK_TABLES = { rural: 'rural_tracks', principal: 'regional_recommendations' }

const CACHE_MS = 60 * 1000
const cache = new Map() // kind -> { at, years }

/** 저장된 학년도 목록 (내림차순). 열이 없으면 null */
export async function listTrackYears(kind, { force = false } = {}) {
  const hit = cache.get(kind)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.years
  if (!supabase) return null
  const { data, error } = await supabase.from(TRACK_TABLES[kind]).select('admission_year').limit(10000)
  let years = null
  if (!error) {
    years = [...new Set((data || []).map(r => Number(r.admission_year)).filter(Number.isFinite))].sort((a, b) => b - a)
  }
  cache.set(kind, { at: Date.now(), years })
  return years
}

/** 화면에서 쓸 학년도. 열이 없으면 null (= 필터 안 함) */
export async function resolveTrackYear(kind) {
  const years = await listTrackYears(kind)
  if (years == null) return null
  const now = getAdmissionYearNumber()
  if (!years.length || years.includes(now)) return now
  return years.find(y => y <= now) ?? years[0]
}

export function clearTrackYearCache() {
  cache.clear()
}

const colCache = new Map()
/** 표에 열이 있는지 (SQL 실행 전후 모두 동작하게) */
export async function hasColumn(table, column) {
  const k = `${table}.${column}`
  if (colCache.has(k)) return colCache.get(k)
  if (!supabase) return false
  const { error } = await supabase.from(table).select(column).limit(1)
  const ok = !error
  colCache.set(k, ok)
  return ok
}

/** supabase 쿼리에 학년도 조건 붙이기 (year 가 null 이면 그대로) */
export function withTrackYear(query, year) {
  return year == null ? query : query.eq('admission_year', year)
}
