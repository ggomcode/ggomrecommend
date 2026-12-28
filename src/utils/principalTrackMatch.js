/**
 * 대입 통계의 '학추' 판정 = 학추 관리 '대학 설정'(universities 표)에 있는 대학·전형과 맞는 지원만
 *  (결과 보고서 '학교장추천전형 추천 명단 및 현황'에 나오는 전형과 같은 기준)
 *
 *  · 대학: 이름·캠퍼스가 맞아야 함 (isUnivCampusMatch)
 *  · 전형: 학추 시스템 목록을 먼저 보고, 한 줄('(교과) 추천형' 등)마다
 *          그 대학 지원들의 전형 중 구분(교과·종합…)이 같고 이름이 가장 비슷한 전형을 학추로
 *          (두 자료의 표기가 달라서: 학추 시스템 '(교과) 추천형' ↔ 대교협 '학생부교과(추천형)')
 *          설정 전형명이 비어 있으면 그 대학 지원 중 '추천·지역균형'이 들어간 전형만
 *  · 수시 지원은 수시 목록, 정시 지원은 정시 목록과 비교
 *  · 목록을 못 읽었거나 그 구분 목록이 비어 있으면 예전 규칙(전형명에 '추천'·'지역균형')을 그대로 씀
 *  · 목록은 지금 학년도 것 하나뿐이라 지난 연도 통계에도 같은 목록을 씀
 */
import { supabase } from './supabaseClient'
import { cleanUnivName } from './recommendationMasterData.js'
import { termOf, normTerm } from './principalTerm'

const normKey = s => String(s || '').trim().toLowerCase().replace(/\s+/g, '')

/** 자기추천: 학생이 스스로 지원하는 전형 → 학교장 추천이 아님 */
const isSelfRecommend = s => /자기\s*추천/.test(String(s || ''))
/** 전형명만 보는 규칙: '추천'·'지역균형'이 들어가되 '자기추천'은 제외 */
export const keywordRecommendation = app => {
  const names = [app?.admissionMajorType, app?.admissionDetailType].map(t => String(t || ''))
  if (names.some(isSelfRecommend)) return false
  return names.some(t => /추천|지역균형/.test(t))
}

/**
 * 대학명 및 캠퍼스 정밀 매칭
 * - 캠퍼스가 명시된 경우(예: '명지대학교(용인)' vs '명지대학교(서울)') 서로 다른 캠퍼스 간 오매칭 차단
 */
export function isUnivCampusMatch(nameA, nameB) {
  const normA = normKey(nameA)
  const normB = normKey(nameB)
  if (normA === normB) return true

  const campA = (String(nameA || '').match(/\(([^)]+)\)/) || [])[1] || ''
  const campB = (String(nameB || '').match(/\(([^)]+)\)/) || [])[1] || ''

  // 둘 다 캠퍼스가 명시되어 있는데 서로 다르면 불일치 (복합 캠퍼스인 경우 포함 여부 검사)
  if (campA && campB && campA !== campB) {
    const multiCampus = campA.includes('/') || campA.includes('=') || campB.includes('/') || campB.includes('=')
    if (multiCampus) {
      const matchInMulti = campA.includes(campB) || campB.includes(campA)
      if (!matchInMulti) return false
    } else {
      return false
    }
  }

  const cleanA = normKey(cleanUnivName(nameA))
  const cleanB = normKey(cleanUnivName(nameB))
  return cleanA === cleanB || normA.includes(cleanB) || normB.includes(cleanA)
}

const CACHE_MS = 60 * 1000
let cache = null // { at, promise }

/** 학추 '대학 설정' 목록 [{ univ_name, track_name, term }] — 못 읽으면 null */
export function loadPrincipalTrackList({ force = false } = {}) {
  if (force || !cache || Date.now() - cache.at > CACHE_MS) {
    cache = {
      at: Date.now(),
      promise: (async () => {
        if (!supabase) return null
        try {
          const { data, error } = await supabase.from('universities').select('*')
          if (error) return null
          return (data || [])
            .filter(u => u && u.univ_name)
            .map(u => ({ univ_name: u.univ_name, track_name: u.track_name || '', term: termOf(u) }))
        } catch {
          return null
        }
      })()
    }
  }
  return cache.promise
}

// ── 전형명 비교 ──
//  학추 시스템: '(교과) 추천형', '(종합) 농어촌'  /  대교협: 전형유형 '학생부위주(교과)', 전형명 '학생부교과(추천형)'
//  → 구분(교과·종합…)이 같고, 이름 핵심이 가장 비슷한 전형을 고름

/** 구분: 교과 / 종합 / 논술 / 실기 (모르면 '') */
function categoryOf(text) {
  const s = String(text || '')
  if (s.includes('교과')) return '교과'
  if (s.includes('종합')) return '종합'
  if (s.includes('논술')) return '논술'
  if (s.includes('실기') || s.includes('특기')) return '실기'
  return ''
}
const compact = s => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '').replace(/전형$/, '')

/** 학추 시스템 전형명 → { cat, cores } ('(교과) 추천형' → 교과, ['추천형']) */
function adminTrack(name) {
  const raw = String(name || '').trim()
  const m = raw.match(/^\(([^)]*)\)\s*(.*)$/)
  const cat = m ? categoryOf(m[1]) : ''
  const body = m ? m[2] : raw
  return { cat, cores: [compact(body)].filter(Boolean) }
}

/** 대교협 전형명 하나 → 비교용 핵심들 ('학생부교과(추천형)' → ['학생부교과추천형', '추천형']) */
function appCores(name) {
  const raw = String(name || '').trim()
  if (!raw) return []
  const out = [compact(raw)]
  const m = raw.match(/^(학생부\s*(?:교과|종합)|학생부위주|교과|종합)\s*\((.+)\)\s*$/)
  if (m) out.push(compact(m[2]))
  return [...new Set(out.filter(Boolean))]
}

function bigrams(s) {
  const out = []
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
  return out
}
/** 두 글자씩 겹치는 정도 (0~1) */
function dice(a, b) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0
  const A = bigrams(a)
  const B = bigrams(b)
  const pool = [...B]
  let hit = 0
  for (const g of A) {
    const k = pool.indexOf(g)
    if (k >= 0) { hit++; pool.splice(k, 1) }
  }
  return (2 * hit) / (A.length + B.length)
}
/** 이름 핵심 비슷한 정도: 같음 100 / 한쪽이 다른 쪽을 포함 80 / 그 밖엔 글자 겹침 (0.6 미만이면 0) */
function coreScore(a, b) {
  if (!a || !b) return 0
  if (a === b) return 100
  if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) return 80
  const d = dice(a, b)
  return d >= 0.6 ? Math.round(d * 60) : 0
}

/**
 * 지원 목록의 isRecommendation 을 '대학 설정' 목록 기준으로 다시 정함 (배열을 그대로 고침)
 *  목록의 한 줄(대학·전형)마다 → 그 대학 지원들의 전형 중 구분이 같고 이름이 가장 비슷한 전형을 학추로
 * @param {object[]} apps parseKcueRows 결과
 * @param {'수시'|'정시'} term
 */
export async function markPrincipalTracks(apps, term = '수시') {
  if (!Array.isArray(apps) || !apps.length) return apps
  const list = await loadPrincipalTrackList()
  const rows = (list || []).filter(r => r.term === normTerm(term))
  if (!rows.length) return apps // 목록이 없으면 예전 규칙 그대로

  // 지원을 대학명별로 묶고, 대학마다 '전형 이름 묶음'(구분 + 세부/대 전형명)별로 다시 묶음
  const byUniv = new Map()
  for (const app of apps) {
    app.isRecommendation = false
    const u = app.univName || ''
    if (!byUniv.has(u)) byUniv.set(u, new Map())
    const cat = categoryOf(app.admissionType) || categoryOf(app.admissionMajorType) || categoryOf(app.admissionDetailType)
    const key = `${cat}|${app.admissionMajorType || ''}|${app.admissionDetailType || ''}`
    const groups = byUniv.get(u)
    if (!groups.has(key)) {
      groups.set(key, {
        cat,
        cores: [...new Set([...appCores(app.admissionDetailType), ...appCores(app.admissionMajorType)])],
        apps: []
      })
    }
    groups.get(key).apps.push(app)
  }

  for (const row of rows) {
    const at = adminTrack(row.track_name)
    // 그 대학(캠퍼스까지 같은) 지원 묶음들
    const groups = []
    for (const [u, g] of byUniv) if (isUnivCampusMatch(u, row.univ_name)) groups.push(...g.values())
    if (!groups.length) continue

    // 전형명이 비어 있으면: 그 대학 지원 중 '추천·지역균형'이 들어간 전형
    if (!at.cores.length) {
      for (const g of groups) if (g.apps.some(keywordRecommendation)) g.apps.forEach(a => { a.isRecommendation = true })
      continue
    }

    const adminSelf = at.cores.some(isSelfRecommend)
    let best = 0
    const scored = groups.map(g => {
      if (at.cat && g.cat && at.cat !== g.cat) return { g, s: 0 } // 교과 ↔ 종합은 다른 전형
      if (!adminSelf && g.cores.some(isSelfRecommend)) return { g, s: 0 } // 자기추천은 목록에 그 이름이 있을 때만
      let s = 0
      for (const a of at.cores) for (const b of g.cores) s = Math.max(s, coreScore(a, b))
      if (s > best) best = s
      return { g, s }
    })
    if (best <= 0) continue
    for (const { g, s } of scored) if (s === best) g.apps.forEach(a => { a.isRecommendation = true })
  }
  return apps
}
