/**
 * 학교장추천(학추) 수시 / 정시 구분
 *
 *  · 지금 운영 구분: config 'principal_term' = '수시' | '정시' (관리자 [차수별 선발일정]의 드롭다운)
 *    → 교사·학생 화면은 그 구분의 차수·대학만 씀
 *  · 차수 번호: 수시 1, 2, 3 … / 정시 101, 102, 103 … (화면에는 '정시 1차'로 표시)
 *    기존 수시 자료(1~N차)는 번호가 그대로라 바뀌는 것이 없음
 *  · 총 선발 회수: 수시 config 'total_rounds', 정시 config 'total_rounds_jungsi'
 *  · 대학(universities)·요강(regional_recommendations)은 term_type 열('수시'/'정시', 없으면 수시)
 */
import { supabase } from './supabaseClient'

export const TERMS = ['수시', '정시']
export const JUNGSI_BASE = 100

export const normTerm = t => (t === '정시' ? '정시' : '수시')
export const termOf = row => normTerm(row?.term_type)
export const filterByTerm = (list, term) => (list || []).filter(r => termOf(r) === normTerm(term))

export const isJungsiRound = id => Number(id) > JUNGSI_BASE
export const roundTerm = id => (isJungsiRound(id) ? '정시' : '수시')
/** 101 → 1, 2 → 2 */
export const roundNo = id => (isJungsiRound(id) ? Number(id) - JUNGSI_BASE : Number(id))
export const termBase = term => (normTerm(term) === '정시' ? JUNGSI_BASE : 0)
const totalKey = term => (normTerm(term) === '정시' ? 'total_rounds_jungsi' : 'total_rounds')

/** 화면 표시용 차수 이름: 2 → '2차', 101 → '정시 1차' (single: 그 구분이 1회뿐이면 '선발') */
export function roundLabel(id, { single = false } = {}) {
  if (id == null || id === '') return ''
  const prefix = isJungsiRound(id) ? '정시 ' : ''
  return single ? `${prefix}선발` : `${prefix}${roundNo(id)}차`
}

const CACHE_MS = 10_000
let cache = null // { at, promise }

function readLocal(key) {
  try { return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null } catch { return null }
}
function writeLocal(key, v) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, v) } catch { /* 무시 */ }
}
const toLimit = v => {
  const n = parseInt(v, 10)
  return n >= 1 && n <= 5 ? n : null
}

async function loadState() {
  let term = normTerm(readLocal('principal_term'))
  let limits = { 수시: toLimit(readLocal('total_rounds')) || 3, 정시: toLimit(readLocal('total_rounds_jungsi')) || 1 }
  if (supabase) {
    try {
      const { data } = await supabase.from('config').select('key, value')
        .in('key', ['principal_term', 'total_rounds', 'total_rounds_jungsi'])
      const m = Object.fromEntries((data || []).map(r => [r.key, r.value]))
      if (m.principal_term != null) { term = normTerm(m.principal_term); writeLocal('principal_term', term) }
      if (toLimit(m.total_rounds)) { limits.수시 = toLimit(m.total_rounds); writeLocal('total_rounds', String(limits.수시)) }
      if (toLimit(m.total_rounds_jungsi)) { limits.정시 = toLimit(m.total_rounds_jungsi); writeLocal('total_rounds_jungsi', String(limits.정시)) }
    } catch { /* 저장된 값 사용 */ }
  }
  return { term, limits }
}

/** { term, limits: { 수시, 정시 } } — 10초 캐시 */
export function getPrincipalTermState({ force = false } = {}) {
  if (force || !cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), promise: loadState() }
  return cache.promise
}
export function clearPrincipalTermCache() { cache = null }

export async function getPrincipalTerm() {
  return (await getPrincipalTermState()).term
}

/** 그 구분(없으면 지금 운영 구분)의 차수 범위 { term, base, limit, lo, hi } */
export async function getTermRoundRange(term) {
  const st = await getPrincipalTermState()
  const t = term ? normTerm(term) : st.term
  const base = termBase(t)
  const limit = st.limits[t]
  return { term: t, base, limit, lo: base + 1, hi: base + limit }
}

/** 차수 목록을 그 구분 범위로 거름 */
export function filterRoundsInRange(rounds, range) {
  return (rounds || []).filter(r => Number(r.id) >= range.lo && Number(r.id) <= range.hi)
}

export async function savePrincipalTerm(term) {
  const t = normTerm(term)
  writeLocal('principal_term', t)
  if (supabase) {
    const { error } = await supabase.from('config').upsert({ key: 'principal_term', value: t }, { onConflict: 'key' })
    if (error) throw error
  }
  clearPrincipalTermCache()
  return t
}

export async function saveTermTotalRounds(term, n) {
  const key = totalKey(term)
  writeLocal(key, String(n))
  if (supabase) {
    const { error } = await supabase.from('config').upsert({ key, value: String(n) }, { onConflict: 'key' })
    if (error) throw error
  }
  clearPrincipalTermCache()
}
