import { supabase } from '../utils/supabaseClient'
import { fetchSchoolName } from '../utils/schoolConfig'

export const GEMINI_CONFIG_KEY = 'gemini_api_key'
export const GEMINI_LOCAL_KEY = 'pcm_gemini_api_key'
export const GEMINI_MODEL_CONFIG_KEY = 'gemini_selected_model'
export const GEMINI_MODEL_LOCAL_KEY = 'pcm_gemini_selected_model'
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash'
export const GEMINI_PRIMARY_MODEL = 'gemini-3.8-flash'
export const GEMINI_FALLBACK_MODEL = 'gemini-3.7-flash'
export const AI_GRADE_REPORT_PREFIX = 'ai_report_grade_comparison_'
export const COMPREHENSIVE_AI_REPORT_PREFIX = 'ai_report_stat_comprehensive_'
export const STUDENT_COUNSEL_PREFIX = 'ai_counsel_student_'

/**
 * 404(미지원) 또는 503(High Demand 과부하) 발생 시 안전하게 우회할 직전 안정 모델 탐색
 */
export function getFallbackGeminiModel(currentModel) {
  if (currentModel === 'gemini-3.8-flash') return 'gemini-3.7-flash'
  if (currentModel === 'gemini-3.7-flash') return 'gemini-3.8-flash-lite'
  if (currentModel === 'gemini-3.8-flash-lite') return 'gemini-2.5-flash'
  if (currentModel === 'gemini-2.5-flash') return 'gemini-2.5-flash-lite'
  return 'gemini-3.8-flash-lite'
}

/**
 * 0. 현재 선택/저장된 Gemini AI 모델 조회 (Supabase config -> localStorage -> 기본값)
 */
export async function getSelectedGeminiModel() {
  let model = ''
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('value')
        .eq('key', GEMINI_MODEL_CONFIG_KEY)
        .maybeSingle()

      if (!error && data && data.value && String(data.value).trim()) {
        model = String(data.value).trim()
      }
    } catch (e) {
      console.warn('Supabase config에서 Gemini 모델 조회 실패 (로컬 스토리지 확인 중):', e)
    }
  }

  if (!model) {
    const localVal = localStorage.getItem(GEMINI_MODEL_LOCAL_KEY)
    if (localVal && localVal.trim()) {
      model = localVal.trim()
    }
  }

  // Google에서 지원 중단된 2.0 모델이 남아있는 경우 자동으로 최신 3.8로 보정
  if (!model || model.includes('gemini-2.0')) {
    model = GEMINI_DEFAULT_MODEL
  }

  localStorage.setItem(GEMINI_MODEL_LOCAL_KEY, model)
  return model
}

/**
 * 0-1. 선택된 Gemini AI 모델 저장 (Supabase config + localStorage)
 */
export async function saveSelectedGeminiModel(modelName) {
  const cleanModel = modelName ? String(modelName).trim() : GEMINI_DEFAULT_MODEL

  if (supabase) {
    try {
      const { error } = await supabase
        .from('config')
        .upsert({ key: GEMINI_MODEL_CONFIG_KEY, value: cleanModel }, { onConflict: 'key' })

      if (error) {
        console.error('Supabase Gemini 모델 저장 오류:', error)
      }
    } catch (e) {
      console.warn('Supabase Gemini 모델 저장 실패:', e)
    }
  }

  localStorage.setItem(GEMINI_MODEL_LOCAL_KEY, cleanModel)
  return cleanModel
}

/**
 * 최신 버전 vs 직전 버전 간의 토큰 소비 배율(추정) 산출
 * - 기본적으로 동일 Flash 제품군은 동일 프롬프트/JSON 규격에 대해 거의 1.0배 (동일 토큰)
 * - Thinking/Reasoning 등 사고 토큰이 대량 발생하는 특수 모델은 소비 배율을 반영
 */
export function estimateTokenConsumptionRatio(latest, prev) {
  if (!latest || !prev) return 1.0

  // 1. Thinking / Reasoning / CoT 모델 감지 시 (사고 토큰으로 인해 33% 이상 추가 소비 발생)
  const isLatestThinking = /thinking|reasoning|cot/i.test(latest.id || '')
  const isPrevThinking = /thinking|reasoning|cot/i.test(prev.id || '')
  if (isLatestThinking && !isPrevThinking) {
    return 1.6 // 사고 토큰으로 인해 약 60% 이상 추가 소비
  }

  // 2. 표준 Flash 세대 간 업그레이드는 동일 프롬프트/JSON 규격에서 토큰 소비량이 동일 (1.0배)
  return 1.0
}

/**
 * 0-2. Gemini API의 ModelService.ListModels 응답에서 후보 모델 고르기
 *
 * [구성 규칙] (2026-12 사용자 결정)
 *  - 일반 모델: 이름(Flash 여부)과 상관없이 버전이 높은 순서로 3개
 *  - 경량 모델: 이름에 lite 가 들어간 모델 중 버전이 가장 높은 1개
 *  - 유료 전용(AI Studio 'Paid' 표시) 모델은 제외
 *      · 이름으로 아는 유료 계열(pro, neon, carbon, ultra)은 바로 제외
 *      · 그 밖의 모델은 [모델선택] 때 아주 짧은 시험 호출로 확인 → 무료 한도가 0이거나 권한 없음이면 유료로 보고 제외 (7일 기억)
 *  - 글 생성용이 아닌 모델(음성·이미지·임베딩·판정 전용 등)은 제외
 *  - 같은 모델의 미리보기·날짜 붙은 판은 하나로 (정식판 우선)
 *
 * [기본 권장] 가장 최신 모델. 단, 최신 모델의 토큰 소비가 바로 아래 모델보다 33% 이상 많으면 바로 아래 모델.
 */
// 글 생성용이 아닌 특수 모델(이미지·음성·실시간·임베딩·판정 전용 등)은 후보에서 제외
const NON_TEXT_MODEL_RE = /image|tts|audio|live|embed|vision|robotics|computer-use|native|veo|imagen|decision|aqa/i
// AI Studio 에서 'Paid'(유료 전용)로 표시되는 계열 이름
const PAID_NAME_RE = /(^|-)(pro|neon|carbon|ultra)(-|$)/i

const MAIN_MODEL_COUNT = 3
const LITE_MODEL_COUNT = 1

function modelFamilyKey(id) {
  return id
    .replace(/-(preview|exp|experimental|latest)(-.*)?$/i, '')
    .replace(/-\d{2,}(-\d+)*$/, '')
}

function modelLabel(item, suffix) {
  const name = item.displayName && item.displayName !== item.id ? item.displayName : item.id
  return `${name} (${suffix})`
}

/**
 * @param modelsList ListModels 원본 배열
 * @param statusMap  시험 호출 결과 { [id]: 'ok' | 'paid' | 'missing' } (없으면 이름 규칙만 적용)
 */
export function parseGeminiModelList(modelsList, statusMap = {}) {
  const contentModels = (modelsList || []).filter(m => {
    const methods = m.supportedGenerationMethods || []
    const rawId = (m.name || '').replace(/^models\//, '')
    return methods.includes('generateContent') && !NON_TEXT_MODEL_RE.test(rawId)
  })

  const mainModels = []
  const liteModels = []

  for (const m of contentModels) {
    const rawId = (m.name || '').replace(/^models\//, '')
    const verMatch = rawId.match(/^gemini-(\d+(?:\.\d+)?)-/i)
    if (!verMatch) continue
    if (PAID_NAME_RE.test(rawId)) continue
    if (statusMap[rawId] === 'paid' || statusMap[rawId] === 'missing') continue

    const item = {
      id: rawId,
      versionStr: verMatch[1],
      versionNum: parseFloat(verMatch[1]),
      displayName: m.displayName || rawId,
      isCanonical: !/-(exp|preview|latest)|-\d{3}$/i.test(rawId),
      family: modelFamilyKey(rawId)
    }
    if (/lite|8b/i.test(rawId)) liteModels.push(item)
    else mainModels.push(item)
  }

  // 버전 내림차순 (같은 버전이면 정식판 우선, 짧은 이름 우선)
  const sortFn = (a, b) => {
    if (b.versionNum !== a.versionNum) return b.versionNum - a.versionNum
    if (a.isCanonical !== b.isCanonical) return a.isCanonical ? -1 : 1
    return a.id.length - b.id.length
  }
  const uniqueByFamily = (list) => {
    const seen = new Set()
    return list.sort(sortFn).filter(m => (seen.has(m.family) ? false : (seen.add(m.family), true)))
  }
  const mainSorted = uniqueByFamily(mainModels)
  const liteSorted = uniqueByFamily(liteModels)

  const mains = mainSorted.slice(0, MAIN_MODEL_COUNT)
  const lites = liteSorted.slice(0, LITE_MODEL_COUNT)

  const tokenRatio = estimateTokenConsumptionRatio(mains[0], mains[1])
  const defaultIsSecond = tokenRatio >= 1.33 && mains.length > 1

  const mainSuffix = ['최신', '직전', '그 이전']
  const results = mains.map((m, i) => {
    const isDefault = defaultIsSecond ? i === 1 : i === 0
    return {
      role: `main_${i + 1}`,
      isDefault,
      id: m.id,
      version: m.versionStr,
      label: modelLabel(m, isDefault ? `${mainSuffix[i]} / 기본 권장` : mainSuffix[i])
    }
  })
  for (const l of lites) {
    results.push({ role: 'lite', isDefault: false, id: l.id, version: l.versionStr, label: modelLabel(l, '경량') })
  }

  // 검색 결과가 비었을 때를 위한 안전 기본값
  if (results.length === 0) {
    results.push(
      { role: 'main_1', isDefault: true, id: 'gemini-3.8-flash', version: '3.8', label: 'Gemini 3.8 Flash (최신 / 기본 권장)' },
      { role: 'main_2', isDefault: false, id: 'gemini-3.7-flash', version: '3.7', label: 'Gemini 3.7 Flash (직전)' },
      { role: 'lite', isDefault: false, id: 'gemini-3.5-flash-lite', version: '3.5', label: 'Gemini 3.5 Flash Lite (경량)' }
    )
  }

  const defaultId = (results.find(r => r.isDefault) || results[0]).id
  return {
    models: results,
    defaultModel: defaultId,
    tokenRatio,
    // 분석 호출 순서에 쓸 후보 (버전 높은 순 일반 모델 → 경량). 비었으면 검색 실패로 간주
    availableIds: mains.length + lites.length > 0 ? [...mains.map(m => m.id), ...lites.map(m => m.id)] : [],
    // 시험 호출 대상: 이름 규칙을 통과한 전체 후보 (버전 높은 순)
    rankedMainIds: mainSorted.map(m => m.id),
    rankedLiteIds: liteSorted.map(m => m.id)
  }
}

// ---- 유료 전용 여부 시험 호출 결과 기억 (API 키별, 7일) ----
const PROBE_LOCAL_KEY = 'pcm_gemini_model_probe'
const PROBE_TTL_MS = 7 * 24 * 60 * 60 * 1000

function keyTag(key) {
  return String(key || '').slice(-6)
}

function loadProbeStatus(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(PROBE_LOCAL_KEY) || '{}')
    if (raw.k !== keyTag(key)) return {}
    const out = {}
    for (const [id, v] of Object.entries(raw.ids || {})) {
      if (v && Date.now() - v.at < PROBE_TTL_MS) out[id] = v.s
    }
    return out
  } catch {
    return {}
  }
}

function saveProbeStatus(key, statusMap) {
  try {
    const now = Date.now()
    const prev = JSON.parse(localStorage.getItem(PROBE_LOCAL_KEY) || '{}')
    const ids = prev.k === keyTag(key) ? (prev.ids || {}) : {}
    for (const [id, s] of Object.entries(statusMap)) ids[id] = { s, at: now }
    localStorage.setItem(PROBE_LOCAL_KEY, JSON.stringify({ k: keyTag(key), ids }))
  } catch {}
}

/**
 * 이 API 키로 무료 호출이 되는지 아주 짧게 확인
 *  'ok' 호출됨 / 'paid' 무료 한도 0·권한 없음·결제 필요 / 'missing' 없는 모델 / 'unknown' 과부하·시간초과 등 (판단 보류)
 */
async function probeModelAccess(key, id) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 25000)
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${id}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'OK' }] }], generationConfig: { maxOutputTokens: 16, temperature: 0 } }),
      signal: controller.signal
    })
    if (res.ok) return 'ok'
    const errText = await res.text().catch(() => '')
    if (res.status === 404) return 'missing'
    if (res.status === 403) return 'paid'
    if (/billing|paid tier|requires a paid|not available on the free tier/i.test(errText)) return 'paid'
    if (res.status === 429 && /limit:\s*0\b|"quotaValue"\s*:\s*"0"/i.test(errText)) return 'paid'
    return 'unknown'
  } catch {
    return 'unknown'
  } finally {
    clearTimeout(timeoutId)
  }
}

// ListModels 원본을 잠시 기억 (같은 키로 10분 안에 다시 묻지 않음)
let modelListCache = { key: '', at: 0, raw: null }
const MODEL_LIST_TTL_MS = 10 * 60 * 1000

async function fetchRawModelList(key, forceRefresh = false) {
  if (!forceRefresh && modelListCache.raw && modelListCache.key === key && Date.now() - modelListCache.at < MODEL_LIST_TTL_MS) {
    return modelListCache.raw
  }
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 15000)
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(key)}`
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}))
      throw new Error(errJson?.error?.message || `HTTP ${res.status}: 모델 목록 조회 실패`)
    }
    const data = await res.json()
    modelListCache = { key, at: Date.now(), raw: data.models || [] }
    return modelListCache.raw
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * 모델 목록 + (필요하면) 유료 여부 시험 호출 → 후보 확정
 *  withProbe=false 이면 기억된 시험 결과와 이름 규칙만 사용 (분석 호출 때)
 */
async function getParsedModelList(key, { forceRefresh = false, withProbe = false } = {}) {
  const raw = await fetchRawModelList(key, forceRefresh)
  const status = loadProbeStatus(key)
  if (!withProbe) return parseGeminiModelList(raw, status)

  // 버전 높은 순으로 시험해 무료로 되는 모델이 일반 3개·경량 1개 찰 때까지 (이미 확인한 모델은 다시 안 함)
  const base = parseGeminiModelList(raw, status)
  const fresh = {}
  const pick = async (ids, need) => {
    let got = 0
    for (const id of ids) {
      if (got >= need) break
      let s = status[id]
      if (!s) {
        s = await probeModelAccess(key, id)
        if (s !== 'unknown') fresh[id] = s
      }
      if (s !== 'paid' && s !== 'missing') got++
    }
  }
  await pick(base.rankedMainIds, MAIN_MODEL_COUNT)
  await pick(base.rankedLiteIds, LITE_MODEL_COUNT)
  if (Object.keys(fresh).length > 0) saveProbeStatus(key, fresh)
  return parseGeminiModelList(raw, { ...status, ...fresh })
}

/**
 * 실제 호출 순서 만들기: 선택 모델 → 기본 권장 → 버전 높은 순 일반 모델 → 경량 (최대 4개)
 *  - 검색된(유료 전용 제외) 후보만 사용 (없는 모델 이름으로 404 나는 일 방지)
 *  - 검색이 안 되면 선택 모델과 기존 고정 순서로 시도
 */
async function buildModelChain(key, selectedModel) {
  let parsed = null
  try {
    parsed = await getParsedModelList(key)
  } catch (e) {
    console.warn('[geminiApi] 모델 목록 검색 실패, 고정 순서로 시도합니다:', e?.message || e)
  }

  const available = parsed?.availableIds || []
  if (available.length === 0) {
    const chain = [selectedModel]
    let m = selectedModel
    for (let i = 0; i < 3; i++) {
      m = getFallbackGeminiModel(m)
      if (!chain.includes(m)) chain.push(m)
    }
    return { chain, fromList: false }
  }

  const ordered = [selectedModel, parsed.defaultModel, ...available]
  const chain = []
  for (const id of ordered) {
    if (id && available.includes(id) && !chain.includes(id)) chain.push(id)
    if (chain.length >= 4) break
  }
  return { chain, fromList: true, selectedMissing: !available.includes(selectedModel) }
}

/**
 * 0-3. 사용자의 API Key로 사용 가능한 모델 검색 ([모델선택] 버튼)
 *  - 모델 목록을 새로 받고, 처음 보는 후보는 유료 전용인지 짧게 시험 호출해 확인
 */
export async function fetchAvailableGeminiModels(apiKey) {
  const key = apiKey || await getGeminiApiKey()
  if (!key) {
    throw new Error('API Key가 입력되지 않았습니다.')
  }
  return getParsedModelList(key, { forceRefresh: true, withProbe: true })
}

/**
 * 1. Gemini API Key 조회 (Supabase config 우선 -> localStorage -> .env)
 */
export async function getGeminiApiKey() {
  let key = ''

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('value')
        .eq('key', GEMINI_CONFIG_KEY)
        .maybeSingle()

      if (!error && data && data.value && String(data.value).trim()) {
        key = String(data.value).trim()
        localStorage.setItem(GEMINI_LOCAL_KEY, key)
        return key
      }
    } catch (e) {
      console.warn('Supabase config에서 Gemini API Key 조회 실패 (로컬 스토리지 확인 중):', e)
    }
  }

  const localKey = localStorage.getItem(GEMINI_LOCAL_KEY)
  if (localKey && localKey.trim()) {
    return localKey.trim()
  }

  const envKey = import.meta.env.VITE_GEMINI_API_KEY
  if (envKey && String(envKey).trim()) {
    return String(envKey).trim()
  }

  return ''
}

/**
 * 2. Gemini API Key 저장 (Supabase config + localStorage)
 */
export async function saveGeminiApiKey(rawKey) {
  const cleanKey = rawKey ? String(rawKey).trim() : ''

  if (supabase) {
    const { error } = await supabase
      .from('config')
      .upsert({ key: GEMINI_CONFIG_KEY, value: cleanKey }, { onConflict: 'key' })

    if (error) {
      console.error('Supabase Gemini API Key 저장 오류:', error)
      throw error
    }
  }

  if (cleanKey) {
    localStorage.setItem(GEMINI_LOCAL_KEY, cleanKey)
  } else {
    localStorage.removeItem(GEMINI_LOCAL_KEY)
  }

  return cleanKey
}

/**
 * 3. Gemini API Key 연결 테스트 (Ping)
 */
export async function testGeminiApiKey(apiKey, modelName) {
  const key = apiKey || await getGeminiApiKey()
  if (!key) {
    return { success: false, error: 'API 키가 입력되지 않았습니다.' }
  }

  const targetModel = modelName || await getSelectedGeminiModel() || GEMINI_DEFAULT_MODEL
  const testPayload = {
    contents: [
      {
        parts: [{ text: 'OK' }]
      }
    ],
    generationConfig: {
      maxOutputTokens: 5,
      temperature: 0.1
    }
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${encodeURIComponent(key)}`
      const controller = new AbortController()
      // 최신 Flash 는 짧은 질문에도 생각하는 시간이 있어 12초로는 자주 끊김 → 45초
      const timeoutId = setTimeout(() => controller.abort(), 45000)

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(testPayload),
        signal: controller.signal
      })
      clearTimeout(timeoutId)

      if (res.ok) {
        // 연결 테스트 성공 시 선택된 모델을 기본값으로 영구 저장
        await saveSelectedGeminiModel(targetModel).catch(e => console.warn(e))
        return { success: true, model: targetModel }
      }

      const errJson = await res.json().catch(() => ({}))
      let rawError = errJson?.error?.message || `HTTP ${res.status}`
      const isHighDemand = res.status === 503 || rawError.includes('high demand') || rawError.includes('overloaded')

      // High Demand 일시 과부하인 경우 1.5초 대기 후 즉시 1회 자동 재시도
      if (isHighDemand && attempt === 1) {
        await new Promise(r => setTimeout(r, 1500))
        continue
      }

      if (isHighDemand) {
        rawError = `Google 서버 일시적 과부하 (${targetModel}). 보통 1~2분 후 해소됩니다. 급하면 드롭다운에서 다른 모델을 골라 다시 테스트해 주세요.`
      } else if (res.status === 404) {
        rawError = `이 API 키로는 '${targetModel}' 모델을 쓸 수 없습니다. [모델선택]을 눌러 실제 사용 가능한 모델로 바꿔 주세요.`
      }
      return { success: false, error: rawError, model: targetModel }
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: false, error: `Google API 응답 시간 초과 (45초, ${targetModel}). 잠시 후 다시 시도하거나 [모델선택]으로 다른 모델을 골라 주세요.`, model: targetModel }
      }
      if (attempt === 1) {
        await new Promise(r => setTimeout(r, 1500))
        continue
      }
      return { success: false, error: err.message || '네트워크 통신 오류', model: targetModel }
    }
  }
}

/**
 * 4. Supabase DB에서 저장된 학년별 AI 분석 리포트 조회
 */
export async function fetchSavedGradeAnalysis(round, academicYear) {
  const storageKey = `${AI_GRADE_REPORT_PREFIX}${round}_${academicYear}`

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('value')
        .eq('key', storageKey)
        .maybeSingle()

      if (!error && data && data.value) {
        const parsed = JSON.parse(data.value)
        if (parsed && typeof parsed === 'object') {
          // 로컬 스토리지에 미러링 캐시
          try {
            localStorage.setItem(`pcm_${storageKey}`, data.value)
          } catch {}
          return parsed
        }
      }
    } catch (e) {
      console.warn('Supabase에서 AI 분석 리포트 조회 실패:', e)
    }
  }

  // 로컬 스토리지 백업 조회
  try {
    const localVal = localStorage.getItem(`pcm_${storageKey}`)
    if (localVal) {
      return JSON.parse(localVal)
    }
  } catch {}

  return null
}

/**
 * 5. Supabase DB에 학년별 AI 분석 리포트 영구 저장 (덮어쓰기)
 */
export async function saveGradeAnalysis(round, academicYear, reportData) {
  const storageKey = `${AI_GRADE_REPORT_PREFIX}${round}_${academicYear}`
  const jsonStr = JSON.stringify(reportData)

  if (supabase) {
    const { error } = await supabase
      .from('config')
      .upsert(
        { key: storageKey, value: jsonStr },
        { onConflict: 'key' }
      )

    if (error) {
      console.error('Supabase AI 분석 리포트 저장 실패:', error)
      throw error
    }
  }

  // 로컬 스토리지 백업 저장
  try {
    localStorage.setItem(`pcm_${storageKey}`, jsonStr)
  } catch {}

  return true
}

/**
 * Google Gemini API generateContent 호출 통합 함수 (지능형 재시도 및 다단계 자동 안전 폴백)
 * 
/**
 * JSON 응답 안전 추출 헬퍼 (마크다운 및 전후 텍스트 자동 정제)
 */
export function extractCleanJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return ''
  let cleaned = rawText.trim()
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '')
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '')
  }
  const firstBrace = cleaned.indexOf('{')
  const lastBrace = cleaned.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.substring(firstBrace, lastBrace + 1)
  }
  return cleaned
}

/**
 * Gemini 응답에서 JSON 결과 읽기
 *  - 답이 여러 조각(parts)으로 올 수 있어 모두 이어 붙임 (생각 과정 조각 thought:true 는 제외)
 *  - 출력 한도에 걸려 잘린 경우(MAX_TOKENS)·JSON 이 깨진 경우를 구분해 알려 줌
 */
export function readGeminiJson(result, usedModel = '') {
  const cand = result?.candidates?.[0]
  const finish = cand?.finishReason || ''
  const rawText = (cand?.content?.parts || [])
    .filter(p => p && typeof p.text === 'string' && !p.thought)
    .map(p => p.text)
    .join('')

  if (!rawText.trim()) {
    if (finish === 'MAX_TOKENS') {
      throw new Error(`AI가 생각하는 데 출력 한도를 모두 써서 답을 만들지 못했습니다 (${usedModel}). 잠시 후 다시 시도해 주세요.`)
    }
    if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || result?.promptFeedback?.blockReason) {
      throw new Error(`Gemini 안전 필터에 걸려 답을 받지 못했습니다 (${finish || result?.promptFeedback?.blockReason}).`)
    }
    throw new Error('Gemini API로부터 응답 텍스트를 수신하지 못했습니다.')
  }

  try {
    return JSON.parse(extractCleanJson(rawText))
  } catch (e) {
    if (finish === 'MAX_TOKENS') {
      throw new Error(`AI 답변이 출력 한도에 걸려 중간에 잘렸습니다 (${usedModel}). 다시 분석하기를 눌러 주세요.`)
    }
    throw new Error(`AI 답변을 JSON으로 읽지 못했습니다 (${usedModel}): ${e.message}`)
  }
}

/**
 * Google Gemini API generateContent 호출 통합 함수 (검색된 모델 순서대로 자동 전환)
 *
 * 1) 호출 순서: 선택 모델 → 최신 Flash → 직전 Flash → 최신 Lite (ListModels 로 실제 확인된 모델만, 최대 4개)
 * 2) 일시 과부하(500/503)·분당 한도(429): 같은 모델로 한 번 더 (429 는 20초 대기) → 그래도 안 되면 다음 모델
 * 3) 시간 초과: 같은 모델 재시도 없이 다음(더 가벼운) 모델로
 * 4) 없는 모델(404)·지원 종료: 바로 다음 모델로
 * 5) 모두 실패하면 모델별 실패 원인을 모아 안내
 *
 * 시간 제한: 심층 분석은 긴 JSON 을 만들어 1분 넘게 걸리기도 하므로 모델당 150초 (이전 16초는 거의 항상 끊겼음)
 */
const GENERATE_TIMEOUT_MS = 150000

export async function callGeminiGenerateContent(key, initialModel, requestBody, onProgress = null) {
  const clean = (m) => String(m || '').replace(/^models\//, '').trim()
  const wait = (ms) => new Promise(r => setTimeout(r, ms))

  // 지원 중단된 구형 2.0 모델이 인입되면 최신 기본 모델로 자동 교체
  const selectedModel = clean((!initialModel || initialModel.includes('gemini-2.0'))
    ? GEMINI_DEFAULT_MODEL
    : initialModel)

  onProgress?.('사용 가능한 Gemini 모델을 확인하는 중...')
  const { chain, fromList, selectedMissing } = await buildModelChain(key, selectedModel)
  if (selectedMissing && chain.length > 0) {
    const msg = `선택 모델(${selectedModel})은 이 API 키로 쓸 수 없어 ${chain[0]} 로 진행합니다.`
    console.warn(`[geminiApi] ${msg}`)
    onProgress?.(msg)
  }

  const failures = [] // { model, reason, kind }

  for (let s = 0; s < chain.length; s++) {
    const currentModel = chain[s]
    if (s > 0) {
      const msg = `${chain[s - 1]} 실패 → ${currentModel} 로 바꿔 진행합니다... (${s + 1}/${chain.length})`
      console.warn(`[geminiApi] ${msg}`)
      onProgress?.(msg)
    } else {
      onProgress?.(`${currentModel} 로 분석 중... (최대 ${Math.round(GENERATE_TIMEOUT_MS / 1000)}초)`)
    }

    for (let attempt = 1; attempt <= 2; attempt++) {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS)
      let retrySameModel = false

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${encodeURIComponent(key)}`
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: controller.signal
        })
        clearTimeout(timeoutId)

        if (res.ok) {
          const data = await res.json()
          return { data, usedModel: currentModel }
        }

        const errData = await res.json().catch(() => ({}))
        const status = res.status
        const errMsg = errData?.error?.message || `HTTP ${status}`

        // 잘못된 API 키는 다른 모델로 바꿔도 소용없으므로 즉시 중단
        if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(errMsg)) {
          throw new Error('등록된 Gemini API Key가 유효하지 않습니다. 관리자 환경설정에서 API 키를 다시 확인해 주세요.')
        }

        const isNotFound = status === 404 || /no longer available|deprecated|is not found/i.test(errMsg)
        const isRateLimit = status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errMsg)
        const isOverload = status === 500 || status === 503 || /high demand|overloaded|spikes in demand|UNAVAILABLE/i.test(errMsg)

        if (isNotFound) {
          failures.push({ model: currentModel, kind: 'notfound', reason: '이 API 키로 쓸 수 없는 모델' })
        } else if (isRateLimit) {
          failures.push({ model: currentModel, kind: 'ratelimit', reason: '호출 한도 초과(429)' })
          if (attempt === 1) {
            onProgress?.(`${currentModel} 호출 한도에 걸려 20초 기다렸다가 다시 시도합니다...`)
            await wait(20000)
            retrySameModel = true
          }
        } else if (isOverload) {
          failures.push({ model: currentModel, kind: 'overload', reason: `서버 과부하(${status})` })
          if (attempt === 1) {
            onProgress?.(`${currentModel} 일시 과부하: 3초 후 다시 시도합니다...`)
            await wait(3000)
            retrySameModel = true
          }
        } else {
          failures.push({ model: currentModel, kind: 'other', reason: errMsg })
        }
      } catch (err) {
        clearTimeout(timeoutId)
        if (err.message?.includes('유효하지 않습니다')) throw err
        if (err.name === 'AbortError') {
          failures.push({ model: currentModel, kind: 'timeout', reason: `${Math.round(GENERATE_TIMEOUT_MS / 1000)}초 안에 응답 없음` })
        } else {
          // 네트워크 끊김 등은 같은 모델로 한 번 더
          failures.push({ model: currentModel, kind: 'network', reason: err.message || '네트워크 오류' })
          if (attempt === 1) {
            await wait(2000)
            retrySameModel = true
          }
        }
      }

      if (!retrySameModel) break
    }
  }

  // 모든 모델 실패: 모델별 원인과 처방 안내
  const lastByModel = new Map()
  for (const f of failures) lastByModel.set(f.model, f)
  const detail = [...lastByModel.values()].map(f => `- ${f.model}: ${f.reason}`).join('\n')
  const kinds = new Set([...lastByModel.values()].map(f => f.kind))

  let title = '[AI 분석 중단 안내: 모든 모델 호출 실패]'
  let advice = '잠시 후 [다시 분석하기]를 눌러 재시도하시거나, 관리자 환경설정에서 [모델선택] → [연결 테스트]로 상태를 확인해 주세요.'
  if (kinds.size === 1 && kinds.has('ratelimit')) {
    title = '[AI 분석 일시 중단 안내: 호출 한도 초과]'
    advice = 'Gemini API 무료 한도(분당/일일)를 넘었습니다. 1분 정도 뒤에 다시 시도하시고, 계속되면 일일 한도가 끝난 것이니 내일 다시 시도해 주세요.'
  } else if ([...kinds].every(k => k === 'timeout' || k === 'overload')) {
    title = '[AI 분석 일시 중단 안내: Google 서버 응답 지연]'
    advice = 'Google Gemini 서버가 일시적으로 느리거나 과부하 상태입니다. 몇 분 뒤 [다시 분석하기]를 눌러 주세요.'
  } else if (!fromList) {
    advice = '사용 가능한 모델 목록을 가져오지 못해 기본 모델 이름으로 시도했습니다. 관리자 환경설정에서 [모델선택]을 눌러 실제 모델로 바꾼 뒤 다시 시도해 주세요.'
  }

  const finalErr = new Error(
    `${title}\n` +
    `시도한 모델 ${lastByModel.size}개가 모두 실패했습니다.\n${detail}\n\n` +
    `📌 해결 방법 안내:\n${advice}`
  )
  finalErr.failureKinds = [...kinds] // 호출한 쪽에서 '한도 소진' 등을 구분할 때 사용
  throw finalErr
}

/**
 * callGeminiGenerateContent 가 던진 오류의 종류
 *  quota: 호출 한도 소진 / busy: 서버 지연·과부하 / key: API 키 오류 / other: 그 밖(응답 형식 오류 등)
 */
export function classifyGeminiFailure(err) {
  const kinds = err?.failureKinds || []
  if (kinds.length > 0 && kinds.every(k => k === 'ratelimit')) return 'quota'
  if (kinds.length > 0 && kinds.every(k => k === 'timeout' || k === 'overload')) return 'busy'
  if (/API_KEY_INVALID|API Key가 (올바르지|유효하지)|API key not valid/i.test(err?.message || '')) return 'key'
  return 'other'
}

export function geminiStopReasonText(kind) {
  if (kind === 'quota') return 'Gemini 호출 한도를 모두 사용했습니다. 한도는 보통 매일 한국시간 오후 4~5시쯤 회복됩니다.'
  if (kind === 'busy') return 'Google 서버가 바쁘거나 응답이 늦습니다. 몇 분 뒤 다시 시도해 주세요.'
  if (kind === 'key') return 'API Key에 문제가 있습니다. 관리자 환경설정에서 API Key를 확인해 주세요.'
  return '오류 내용을 확인해 주세요.'
}

/**
 * 6. Gemini API를 호출하여 학년별 학력 비교 심층 분석 리포트 생성
 */
export async function generateGradeLevelAiAnalysis(statsPayload, apiKey, onProgress = null) {
  const key = apiKey || await getGeminiApiKey()
  if (!key) {
    throw new Error('Gemini API Key가 설정되어 있지 않습니다. 관리자 환경설정을 확인해 주세요.')
  }
  // 학교 이름은 이 학교 환경설정(config.school_name)에서
  const sName = statsPayload?.schoolName || await fetchSchoolName()

  const systemInstruction = `
당신은 대한민국 '${sName}'의 공교육 대입 리더교사이자 진학지도 전문 연구위원 교사입니다. 데이터 분석에 기반한 혁신적이고 감각적인 입시 분석력을 갖추고 있습니다.
제공된 실제 전국연합학력평가/모의평가 성적 데이터를 분석하여 학년별 학력 진단과 진학 지도 처방을 작성해야 합니다.

[절대 불변의 분석 원칙 - 엄격 준수]
1. 한국 고등학교 내신 및 수능 등급은 1등급이 최상위(최우수)이고 9등급이 최하위(가장 취약)입니다.
   - 숫자가 작을수록 성적이 우수합니다. (예: 5.06등급은 5.55등급보다 훨씬 우수함)
   - 이 규칙을 절대 거꾸로 해석하거나 숫자가 크다고 우수하다고 표현하지 마십시오.
2. 절대로 없는 사실이나 가짜 수치를 지어내지 마십시오.
   - 전달된 JSON 데이터의 실제 등급 수치, 응시 인원, 고3 대비 격차 수치만을 정확히 인용하십시오.
   - 데이터가 없는 영역이나 학년은 단정적으로 평가하지 말고 '데이터 미실시' 또는 '추후 확인 필요'로 기재하십시오.
3. ${sName}의 실질적인 수능최저 충족 및 수시·정시 지도 관점에서 현실적이고 실행 가능한 지도 처방을 작성하십시오.
   - 비현실적인 희망고문(예: 중하위권 등급으로 최상위 의약학계열 합격 운운)은 절대 금지합니다.
   - 고3의 강세 영역을 바탕으로 한 수능최저 충족 조합, 1·2학년의 고3 대비 학력 격차 극복을 위한 과목별 기초 클리닉 로드맵을 제시하십시오.

[출력 형식 - 순수 JSON만 반환]
반드시 마크다운 코드블록 없이 다음 JSON 구조에 정확히 맞춰서 응답하십시오.
{
  "gradeCards": {
    "3": {
      "statusTitle": "한 줄 종합 위상 요약 (예: 전체 학력 압도적 1위 👑)",
      "statusDesc": "고3의 종합 성적 특성 및 저학년 대비 우위 요약 (실제 등급 수치 인용)",
      "strengthTitle": "가장 두드러진 최우수 강세 영역명",
      "strengthDesc": "해당 영역의 우수성 및 수능최저 기여도 설명",
      "weaknessTitle": "상대적 보완 필요 영역명",
      "weaknessDesc": "실전 수능 대비 취약 영역 보완점 설명",
      "actionDesc": "고3 학생 맞춤형 수시/수능최저 최종 지도 처방"
    },
    "2": {
      "statusTitle": "한 줄 종합 위상 요약 (예: 종합 2위 🥈 (고3 대비 격차 분석))",
      "statusDesc": "고2의 종합 성적 및 고3과의 격차 진단",
      "strengthTitle": "고1 대비 또는 자체 선방 영역명",
      "strengthDesc": "해당 영역의 상대적 위치 설명",
      "weaknessTitle": "고3 대비 최대 격차 취약 영역명",
      "weaknessDesc": "고3 대비 벌어진 등급 격차 및 위기 요인 설명",
      "actionDesc": "고2 학생의 고3 수준 도약을 위한 집중 학습 처방"
    },
    "1": {
      "statusTitle": "한 줄 종합 위상 요약 (예: 종합 3위 🥉 (고3 대비 격차 분석))",
      "statusDesc": "고1의 종합 성적 및 기초 학력 상태 진단",
      "strengthTitle": "자체 선방 영역명",
      "strengthDesc": "상대적으로 기초가 잡힌 영역 설명",
      "weaknessTitle": "고3 대비 최대 격차 취약 영역명",
      "weaknessDesc": "고3 대비 기초 학력 격차가 큰 영역 설명",
      "actionDesc": "고1 학생의 수능/모의고사 기초 체력 확립을 위한 클리닉 처방"
    }
  },
  "roadmap": {
    "g1": {
      "title": "1학년: 기초 학력 보강 & 핵심 역량 확립",
      "bullets": [
        "첫 번째 실행 전략 (실제 취약 영역 격차 극복)",
        "두 번째 실행 전략 (문해력 및 기초 다지기)",
        "세 번째 실행 전략 (향후 수능 체제 대비)"
      ]
    },
    "g2": {
      "title": "2학년: 고3 수준 도약 & 전략 과목 완성",
      "bullets": [
        "첫 번째 실행 전략 (고3 대비 최대 격차 과목 집중 보강)",
        "두 번째 실행 전략 (수능최저 충족 전략 과목 조기 완성)",
        "세 번째 실행 전략 (교과 내신 및 수시 포트폴리오 관리)"
      ]
    },
    "g3": {
      "title": "3학년: 수능최저 충족률 극대화 & 수시 6장 전략",
      "bullets": [
        "첫 번째 실행 전략 (전 영역 우위 유지 및 실전 감각 완성)",
        "두 번째 실행 전략 (전략적 수능최저 2합/3합 타겟팅)",
        "세 번째 실행 전략 (수시 6장 지원 포트폴리오 최적화)"
      ]
    }
  }
}
`

  const userPrompt = `
다음은 ${sName}의 ${statsPayload.roundLabel} (대입연도: ${statsPayload.academicYear}학년도) 전국연합학력평가/모의평가 실제 학년별 성적 집계 데이터입니다.

[집계 통계 데이터]
${JSON.stringify(statsPayload, null, 2)}

위 데이터를 바탕으로 공교육 대입 리더교사의 관점에서 ${sName} 학생들의 실제 성적 격차와 수시/수능최저 지도를 위한 구조화된 심층 분석 리포트 JSON을 작성해 주십시오.
`

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [{ text: `${systemInstruction}\n\n${userPrompt}` }]
      }
    ],
    generationConfig: {
      temperature: 0.2, // 환각 억제 및 수치 일치성을 위해 낮은 온도 설정
      topP: 0.8,
      responseMimeType: 'application/json'
    }
  }

  // 지능형 재시도 및 자동 다단계 폴백 호출
  const targetModel = await getSelectedGeminiModel() || GEMINI_DEFAULT_MODEL
  const { data: result, usedModel } = await callGeminiGenerateContent(key, targetModel, requestBody, onProgress)

  const parsed = readGeminiJson(result, usedModel || targetModel)
  if (!parsed.gradeCards || !parsed.roadmap) {
    throw new Error('Gemini 응답 형식이 올바르지 않습니다 (gradeCards 또는 roadmap 누락).')
  }

  return {
    success: true,
    model: usedModel || targetModel,
    data: parsed
  }
}

/**
 * 7. Supabase DB에서 대입통계시스템 전체 AI 심층 분석 리포트 조회
 */
export async function fetchComprehensiveAiReport(academicYear) {
  const yr = String(academicYear || '2027')
  const storageKey = `${COMPREHENSIVE_AI_REPORT_PREFIX}${yr}`

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('value')
        .eq('key', storageKey)
        .maybeSingle()

      if (!error && data && data.value) {
        const parsed = JSON.parse(data.value)
        if (parsed && typeof parsed === 'object') {
          try {
            localStorage.setItem(`pcm_${storageKey}`, data.value)
          } catch {}
          return parsed
        }
      }
    } catch (e) {
      console.warn(`[geminiApi] Supabase에서 전체 AI 분석 리포트(${yr}) 조회 실패:`, e)
    }
  }

  // 로컬 스토리지 백업 조회
  try {
    const localVal = localStorage.getItem(`pcm_${storageKey}`)
    if (localVal) {
      return JSON.parse(localVal)
    }
  } catch {}

  return null
}

/**
 * 8. Supabase DB에 대입통계시스템 전체 AI 심층 분석 리포트 영구 저장 (덮어쓰기)
 */
export async function saveComprehensiveAiReport(academicYear, reportData) {
  const yr = String(academicYear || '2027')
  const storageKey = `${COMPREHENSIVE_AI_REPORT_PREFIX}${yr}`
  const jsonStr = JSON.stringify(reportData)

  if (supabase) {
    const { error } = await supabase
      .from('config')
      .upsert(
        { key: storageKey, value: jsonStr },
        { onConflict: 'key' }
      )

    if (error) {
      console.error(`[geminiApi] Supabase 전체 AI 분석 리포트(${yr}) 저장 실패:`, error)
      throw error
    }

    // 학년별 성적 비교 탭 호환성을 위해 ai_report_grade_comparison_10_11_${yr} 에도 동시 반영
    // (학년 비교 카드가 실제로 생성된 경우에만: 빈 카드로 덮어써 화면이 비는 일 방지)
    if (reportData.gradeComparison?.gradeCards && Object.keys(reportData.gradeComparison.gradeCards).length > 0) {
      const legacyPayload = {
        analyzedAt: reportData.analyzedAt,
        analyzedBy: '시스템 관리자 (전체 대입통계 AI 분석 연동)',
        model: reportData.model,
        round: '10_11',
        academicYear: yr,
        gradeCards: reportData.gradeComparison.gradeCards || {},
        roadmap: reportData.gradeComparison.roadmap || {}
      }
      try {
        await supabase
          .from('config')
          .upsert(
            { key: `${AI_GRADE_REPORT_PREFIX}10_11_${yr}`, value: JSON.stringify(legacyPayload) },
            { onConflict: 'key' }
          )
      } catch (err) {
        console.warn('[geminiApi] 하위 호환 학년별 AI 분석 키 저장 실패:', err)
      }
    }
  }

  // 로컬 스토리지 백업 저장
  try {
    localStorage.setItem(`pcm_${storageKey}`, jsonStr)
  } catch {}

  return true
}

/**
 * 9. 대입통계시스템 전체 AI 심층 분석 — 주제별 나눠 생성·저장
 *
 *  한 번에 큰 JSON을 받으면 과부하·시간초과에 약하므로, 작은 주제 6개로 나눠 하나씩 호출하고
 *  하나 끝날 때마다 바로 DB에 저장합니다. (중간에 실패해도 끝난 주제는 남음)
 *  종합성 유지: 1번 '종합 총평'을 먼저 만들고, 이후 주제는 그 총평과 전체 요약 수치를 함께 받아 같은 관점으로 씁니다.
 */
export const COMPREHENSIVE_AI_SECTIONS = [
  { id: 'summary', label: '종합 총평' },
  { id: 'strategy', label: '5대 핵심 전략' },
  { id: 'groups', label: '대학 그룹별 분석' },
  { id: 'bands', label: '내신 등급대별 분석' },
  { id: 'gradeCards', label: '학년별 학력 비교' },
  { id: 'roadmap', label: '학년별 학습 로드맵' }
]

const COMPREHENSIVE_PRINCIPLES = `
당신은 대한민국 고등학교 공교육 대입 리더교사 그룹의 진학지도 전문 연구위원이자 대입 통계 분석 최고 권위자입니다. 다년간의 진학 지도 노하우와 함께, 급변하는 최신 입시 트렌드와 복잡한 입시 전형을 데이터에 근거해 예리하게 꿰뚫어 보는 공교육 입시 분석가입니다.
제공된 대입 수시 지원 실제 결과 데이터와 전국연합학력평가/모의평가 성적 데이터를 근거로, 학교 전체 구성원(교사, 학생, 학부모)이 공유할 '대입 통계 시스템 전체 심층 분석 리포트'의 한 부분을 작성합니다.

[절대 불변의 분석 원칙 - 엄격 준수]
1. 한국 고등학교 내신 및 수능 등급 체계: 1등급이 최상위(최우수), 9등급이 최하위(가장 취약)입니다.
   - 숫자가 작을수록 성적이 우수합니다 (예: 2.15등급은 3.40등급보다 우수).
   - 등급 숫자가 크다고 우수하다고 해석하는 환각을 절대 일으키지 마십시오.
2. 사실 일치성 및 수치 검증:
   - 절대로 없는 가짜 합격 건수나 지어낸 수치를 인용하지 마십시오.
   - 전달받은 JSON의 실제 지원 건수, 합격률, 등급 수치만을 정확히 인용하십시오.
   - 데이터가 없는 항목(total 0, hasData false 등)은 "데이터 미등록/추후 분석 필요"로 솔직하게 표기하십시오.
3. 실질적이고 실행 가능한 진학 지도 처방:
   - 비현실적인 희망고문 대신, 학생부교과/종합/농어촌/기회균형 전형의 실증적 유불리와 수능최저 충족 전략(영어·탐구 2합 중심)을 현실적으로 처방하십시오.
   - 고3의 입결 성과를 토대로 고2·고1의 학력 보강 로드맵을 구체적으로 제시하십시오.
4. 리포트의 다른 부분과 관점이 어긋나지 않도록, 아래 [이미 작성된 종합 총평]이 있으면 그 진단과 일관되게 쓰십시오.

[출력 형식] 마크다운 코드블록 없이, 아래 형식의 순수 JSON 하나만 출력하십시오.
`

const STRATEGY_EXAMPLE = `{
  "strategyCards": [
    {
      "num": 1,
      "badge": "내신 중심 교과 우세",
      "title": "등급에 관계없이 학생부교과 전형이 일관되게 유리합니다",
      "summary": "우리 학교의 실제 수시 결과에 비추어 볼 때 주요 등급대에서 교과 전형 합격률이 종합 전형을 앞섭니다.",
      "details": [
        "1.0 ~ 1.9등급: 서울권 대학 주요 타깃 (교과 추천 적극 활용)",
        "2.0 ~ 2.9등급: 서울 하위권 대학 & 지거국 본교 & 수도권 주요대학",
        "충실한 학생부 관리 시 종합 전형으로 0.5등급 내외 보완 합격 가능"
      ]
    }
  ]
}
- strategyCards 는 정확히 5개(num 1~5). 아래 5개 주제를 우리 학교 실제 수치로 검증해 쓰되, 데이터가 다른 결론을 가리키면 데이터를 따르십시오.
  1) 교과 vs 종합 전형 유불리  2) 농어촌·기회균형 전형의 양면성  3) 수능최저 충족 시 실질 경쟁률 하락 효과
  4) 수능은 정시보다 수시 최저 충족을 위한 전략 무기  5) 수시 원서 전 정시 가능 대학 라인 확정(수시 납치 방지)
- details 는 카드마다 3~4개.`

function pickSectionSpec(id, payload) {
  const summaryOnly = { academicYear: payload.academicYear, summary: payload.summary }
  switch (id) {
    case 'summary':
      return {
        data: payload,
        maxTokens: 4096,
        format: `{
  "overallSummary": "대입 수시 지원 및 전국연합/모의평가 성적 종합 총평 (3~4문장으로 우리 학교의 전체 합격률, 전형별 우위, 대학 그룹·등급대별 특징, 학년별 학력 지형을 명확하고 힘있게 요약)"
}`,
        task: '수시 지원 결과, 대학 그룹, 등급대, 학년별 모의고사 성적을 모두 종합한 총평',
        valid: (p) => typeof p.overallSummary === 'string' && p.overallSummary.trim().length > 0,
        apply: (r, p) => { r.overallSummary = p.overallSummary }
      }
    case 'strategy':
      return {
        data: { ...summaryOnly, groupStats: payload.groupStats, bandStats: payload.bandStats },
        maxTokens: 8192,
        format: STRATEGY_EXAMPLE,
        task: '우리 학교 대입 5대 핵심 전략 카드',
        valid: (p) => Array.isArray(p.strategyCards) && p.strategyCards.length >= 3,
        apply: (r, p) => { r.strategyCards = p.strategyCards }
      }
    case 'groups':
      return {
        data: { ...summaryOnly, groupStats: payload.groupStats },
        maxTokens: 8192,
        format: `{
  "groupInsights": {
    "ALL": "전체 주요대 통합 합격률 및 전형별 종합 패턴 분석",
    "SKYSSHE": "SKY 및 서성한 라인 입결 분석 코멘트 (실제 합격률, 교과vs종합, 농어촌, 최저 영향 등 실제 수치 인용)",
    "JKYSKDHS": "중경외시 및 건동홍숙 라인 입결 분석 코멘트",
    "KSSDAGIEK": "국숭세단/아주/인하/경기/가천 라인 입결 분석 코멘트",
    "JIGEOK_EDU": "거점국립대 및 교대 라인 입결 분석 코멘트",
    "SPECIAL": "특수목적대 및 이공계특성화대 입결 분석 코멘트"
  }
}
- 6개 키 모두 작성. 각 2~4문장.`,
        task: '대학 그룹별 입결 분석',
        valid: (p) => p.groupInsights && typeof p.groupInsights === 'object' && Object.keys(p.groupInsights).length >= 3,
        apply: (r, p) => { r.groupInsights = p.groupInsights }
      }
    case 'bands':
      return {
        data: { ...summaryOnly, bandStats: payload.bandStats },
        maxTokens: 8192,
        format: `{
  "bandInsights": {
    "ALL": "수시 전체 지원자의 등급 분포 및 전형 선택 총평",
    "1": "1등급대 (1.0~1.9등급) 입결 핵심 인사이트 (서울 주요대 및 교과/종합/최저 합격 패턴)",
    "2": "2등급대 (2.0~2.9등급) 입결 핵심 인사이트 (수도권 상위권 및 지거국 합격 분석)",
    "3": "3등급대 (3.0~3.9등급) 입결 핵심 인사이트 (수도권 4년제 교과 안정 지원 및 종합 보완)",
    "4": "4등급대 (4.0~4.9등급) 입결 핵심 인사이트 (수능최저 충족 및 틈새 전형 도약 분석)",
    "5": "5등급대 (5.0~5.9등급) 입결 핵심 인사이트 (정량 교과 및 전문대 유망학과 전략)",
    "6": "6등급대 (6.0~6.9등급) 입결 핵심 인사이트 (적성 및 실기/전문대 맞춤형 전략)",
    "7_9": "7~9등급대 입결 핵심 인사이트 (전문대 및 진로 맞춤형 학과 진학 지도)"
  }
}
- 8개 키 모두 작성. 각 2~4문장.`,
        task: '내신 등급대별 입결 분석',
        valid: (p) => p.bandInsights && typeof p.bandInsights === 'object' && Object.keys(p.bandInsights).length >= 3,
        apply: (r, p) => { r.bandInsights = p.bandInsights }
      }
    case 'gradeCards':
      return {
        data: { ...summaryOnly, mockGradesData: payload.mockGradesData },
        maxTokens: 8192,
        format: `{
  "radarBalanceCommentary": "고3 대비 고2·고1의 국수영탐 영역 방사형 학력 밸런스 총평 (2~3문장)",
  "gradeCards": {
    "3": {
      "statusTitle": "고3 종합 위상 요약 (예: 전체 학력 압도적 1위 👑)",
      "statusDesc": "고3 종합 성적 및 저학년 대비 우위 요약 (실제 등급 수치 인용)",
      "strengthTitle": "최우수 강세 영역명",
      "strengthDesc": "해당 영역 우수성 및 수능최저 기여도",
      "weaknessTitle": "보완 필요 영역명",
      "weaknessDesc": "실전 수능 대비 보완점",
      "actionDesc": "고3 수시/수능최저 최종 지도 처방"
    },
    "2": { "statusTitle": "고2 종합 위상 요약", "statusDesc": "고2 종합 성적 및 고3 대비 격차 진단", "strengthTitle": "상대적 선방 영역명", "strengthDesc": "해당 영역 설명", "weaknessTitle": "고3 대비 최대 격차 취약 영역명", "weaknessDesc": "고3 대비 격차 및 위기 요인", "actionDesc": "고2 집중 학습 처방" },
    "1": { "statusTitle": "고1 종합 위상 요약", "statusDesc": "고1 종합 성적 및 기초 학력 진단", "strengthTitle": "자체 선방 영역명", "strengthDesc": "기초가 잡힌 영역 설명", "weaknessTitle": "고3 대비 최대 격차 취약 영역명", "weaknessDesc": "기초 학력 격차가 큰 영역 설명", "actionDesc": "고1 기초 클리닉 처방" }
  }
}`,
        task: '고3 대비 고2·고1 학년별 학력 비교 진단',
        valid: (p) => p.gradeCards && typeof p.gradeCards === 'object' && Object.keys(p.gradeCards).length > 0,
        apply: (r, p) => {
          r.gradeComparison = { ...(r.gradeComparison || {}), gradeCards: p.gradeCards }
          if (p.radarBalanceCommentary) r.gradeComparison.radarBalanceCommentary = p.radarBalanceCommentary
        }
      }
    case 'roadmap':
      return {
        data: { ...summaryOnly, mockGradesData: payload.mockGradesData },
        maxTokens: 6144,
        format: `{
  "roadmap": {
    "g1": { "title": "1학년: 기초 학력 보강 & 핵심 역량 확립", "bullets": ["첫 번째 실행 전략 (실제 취약 영역 격차 극복)", "두 번째 실행 전략 (문해력 및 기초 다지기)", "세 번째 실행 전략 (향후 수능 체제 대비)"] },
    "g2": { "title": "2학년: 고3 수준 도약 & 전략 과목 완성", "bullets": ["첫 번째 실행 전략 (고3 대비 최대 격차 과목 집중 보강)", "두 번째 실행 전략 (수능최저 충족 전략 과목 조기 완성)", "세 번째 실행 전략 (교과 내신 및 수시 포트폴리오 관리)"] },
    "g3": { "title": "3학년: 수능최저 충족률 극대화 & 수시 6장 전략", "bullets": ["첫 번째 실행 전략 (전 영역 우위 유지 및 실전 감각 완성)", "두 번째 실행 전략 (전략적 수능최저 2합/3합 타겟팅)", "세 번째 실행 전략 (수시 6장 지원 포트폴리오 최적화)"] }
  }
}`,
        task: '학년별(고1·고2·고3) 학습 로드맵',
        valid: (p) => p.roadmap && typeof p.roadmap === 'object' && Object.keys(p.roadmap).length > 0,
        apply: (r, p) => { r.gradeComparison = { ...(r.gradeComparison || {}), roadmap: p.roadmap } }
      }
    default:
      return null
  }
}

/**
 * @param options.onlySections  이 주제들만 생성 (없으면 전체)
 * @param options.existingReport 지금 저장된 리포트 (나머지 주제는 그대로 유지)
 * @returns { success, report, done: [id], failure: { id, label, message, kind } | null, remaining: [id], cycleComplete }
 *   주제 하나가 끝날 때마다 saveComprehensiveAiReport 로 바로 저장하고, 남은 주제를 report.incompleteSections 에 순서대로 기록합니다.
 *   한 주제라도 실패하면 거기서 멈추고, 다음 실행 때 그 주제부터 이어서 진행합니다.
 *   (kind: quota 한도 소진 / busy 서버 지연·과부하 / key API 키 오류 / other 기타)
 */
export async function generateComprehensiveAiStatReport(apiKey, academicYear, statsPayload, onProgress = null, options = {}) {
  const key = apiKey || await getGeminiApiKey()
  if (!key) {
    throw new Error('Google Gemini API Key가 설정되어 있지 않습니다. 관리자 환경설정을 확인해 주세요.')
  }

  const yr = String(academicYear || '2027')
  const sName = statsPayload.schoolName || '우리고등학교'
  const targetModel = await getSelectedGeminiModel() || GEMINI_DEFAULT_MODEL

  const allIds = COMPREHENSIVE_AI_SECTIONS.map(s => s.id)
  const runIds = (options.onlySections && options.onlySections.length > 0)
    ? allIds.filter(id => options.onlySections.includes(id))
    : allIds

  const base = options.existingReport && options.existingReport.academicYear === yr ? options.existingReport : null
  const report = {
    ...(base || {}),
    academicYear: yr,
    schoolName: sName,
    sectionMeta: { ...(base?.sectionMeta || {}) }
  }

  const nowStr = () => new Date().toLocaleString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  })

  const done = []
  let failure = null // { id, label, message, kind }

  for (let i = 0; i < runIds.length; i++) {
    const id = runIds[i]
    const label = COMPREHENSIVE_AI_SECTIONS.find(s => s.id === id).label
    const step = `[${allIds.indexOf(id) + 1}/${allIds.length}] ${label}`

    const spec = pickSectionSpec(id, statsPayload)
    const contextSummary = id !== 'summary' && report.overallSummary
      ? `\n[이미 작성된 종합 총평]\n${report.overallSummary}\n`
      : ''

    const prompt = `${COMPREHENSIVE_PRINCIPLES}${spec.format}

[이번에 작성할 부분] ${spec.task}
${contextSummary}
[${sName} ${yr}학년도 대입 통계 데이터]
${JSON.stringify(spec.data)}
`
    const requestBody = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        topP: 0.8,
        // 최신 모델은 답하기 전 '생각'에도 토큰을 쓰므로 넉넉히
        maxOutputTokens: spec.maxTokens * 2,
        responseMimeType: 'application/json'
      }
    }

    try {
      onProgress?.(`${step} 분석 시작...`)
      const { data: result, usedModel } = await callGeminiGenerateContent(
        key, targetModel, requestBody,
        (msg) => onProgress?.(`${step}: ${msg}`)
      )
      const parsed = readGeminiJson(result, usedModel || targetModel)
      if (!spec.valid(parsed)) {
        throw new Error('AI 응답에 필요한 항목이 빠져 있습니다.')
      }
      spec.apply(report, parsed)
      const at = nowStr()
      report.sectionMeta[id] = { at, model: usedModel || targetModel }
      report.analyzedAt = at
      report.model = usedModel || targetModel
      // 이번 사이클에서 아직 남은 주제 (순서 유지) → 중간에 멈춰도 다음 실행 때 여기서부터 이어감
      report.incompleteSections = runIds.slice(i + 1)
      onProgress?.(`${step} 저장 중...`)
      await saveComprehensiveAiReport(yr, report)
      done.push(id)
    } catch (err) {
      // 한 주제라도 실패하면 그 자리에서 멈춤 (한도 소진·과부하 때 뒤 주제까지 헛되이 시도하지 않음)
      failure = { id, label, message: err?.message || String(err), kind: classifyGeminiFailure(err) }
      break
    }

    // 다음 주제 전에 잠깐 쉬어 호출 한도·과부하 완화
    if (i < runIds.length - 1) {
      await new Promise(r => setTimeout(r, 2000))
    }
  }

  const remaining = failure ? runIds.slice(runIds.indexOf(failure.id)) : []
  report.incompleteSections = remaining

  return {
    success: !failure,
    report,
    done,
    failure,
    remaining,
    // 이번 실행으로 6개 주제 한 사이클이 모두 채워졌는지
    cycleComplete: !failure
  }
}

/**
 * 10. Supabase DB에서 특정 학생의 맞춤형 AI 상담 리포트 조회
 */
export async function fetchStudentAiCounsel(academicYear, studentKey) {
  if (!studentKey) return null
  const yr = String(academicYear || '2027')
  const storageKey = `${STUDENT_COUNSEL_PREFIX}${yr}_${studentKey}`

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('value')
        .eq('key', storageKey)
        .maybeSingle()

      if (!error && data && data.value) {
        const parsed = JSON.parse(data.value)
        if (parsed && typeof parsed === 'object') {
          try {
            localStorage.setItem(`pcm_${storageKey}`, data.value)
          } catch {}
          return parsed
        }
      }
    } catch (e) {
      console.warn(`[geminiApi] Supabase 학생 AI 상담 리포트(${storageKey}) 조회 실패:`, e)
    }
  }

  // 로컬 스토리지 백업 조회
  try {
    const localVal = localStorage.getItem(`pcm_${storageKey}`)
    if (localVal) {
      return JSON.parse(localVal)
    }
  } catch {}

  return null
}

/**
 * 11. Supabase DB에 특정 학생의 맞춤형 AI 상담 리포트 영구 저장 (덮어쓰기)
 */
export async function saveStudentAiCounsel(academicYear, studentKey, reportData) {
  if (!studentKey) return false
  const yr = String(academicYear || '2027')
  const storageKey = `${STUDENT_COUNSEL_PREFIX}${yr}_${studentKey}`

  // AI 리포트를 새로 만들어 저장할 때 교사 상담 메모가 지워지지 않도록 기존 메모를 이어 붙임
  if (reportData && !('teacherMemo' in reportData)) {
    const prev = await fetchStudentAiCounsel(yr, studentKey).catch(() => null)
    if (prev?.teacherMemo) {
      reportData = { ...reportData, teacherMemo: prev.teacherMemo, memoUpdatedAt: prev.memoUpdatedAt }
    }
  }
  const jsonStr = JSON.stringify(reportData)

  // 1. 로컬 스토리지에 무조건 먼저 안전 저장 (DB/네트워크 오류 시에도 생성된 결과 보존)
  try {
    localStorage.setItem(`pcm_${storageKey}`, jsonStr)
  } catch (e) {
    console.warn('[geminiApi] localStorage 백업 저장 실패:', e)
  }

  // 2. Supabase DB 영구 저장
  if (supabase) {
    try {
      const { error } = await supabase
        .from('config')
        .upsert(
          { key: storageKey, value: jsonStr },
          { onConflict: 'key' }
        )

      if (error) {
        console.warn(`[geminiApi] Supabase 학생 AI 상담 리포트(${storageKey}) 저장 경고:`, error)
      }
    } catch (dbErr) {
      console.warn(`[geminiApi] Supabase 연결 예외:`, dbErr)
    }
  }

  return true
}

/**
 * 12. Gemini API를 호출하여 특정 학생 1:1 맞춤 대입 심층 상담 리포트 생성
 * ※ 엄격한 개인정보보호: 학생 실명, 주민번호, 학번 등 개인식별정보(PII)는 절대 전달되지 않음
 */
export async function generateStudentIndividualAiCounsel(apiKey, academicYear, anonymizedPayload, onProgress = null) {
  const key = apiKey || await getGeminiApiKey()
  if (!key) {
    throw new Error('Google Gemini API Key가 설정되어 있지 않습니다. 관리자 환경설정을 확인해 주세요.')
  }

  const yr = String(academicYear || '2027')

  const systemInstruction = `
당신은 대한민국 일반계 고등학교 공교육 대입 리더교사 그룹의 진학지도 전문 연구위원 교사입니다. 풍부한 진학 지도 경험은 물론, 경력의 길고 짧음을 떠나 최신 대입 전형 변화와 전형별 유불리를 데이터에 기반해 감각적이고 날카롭게 꿰뚫어 보는 혁신적인 입시 분석력을 갖춘 공교육 대입 전문가입니다.
제공된 학생의 내신 성적, 모의고사 성적 추이, 수시 6장 지망/지원 현황, 특별전형(농어촌/기회균형) 자격 요건을 정밀 진단하여, 학생과 학부모에게 실질적인 합격 가능성을 극대화할 수 있는 심층 맞춤 진학 상담 리포트를 작성해야 합니다.

[절대 불변의 분석 원칙 - 엄격 준수]
1. 등급 해석: 1등급이 최상위(최우수), 9등급이 최하위(가장 취약)입니다. 숫자가 작을수록 우수합니다 (예: 2.15등급은 3.40등급보다 우수).
2. 사실 일치성: 제공된 실제 내신과 모의고사 성적, 지망 대학 목록만을 바탕으로 냉정하고 객관적으로 분석하십시오. 절대로 지어낸 가짜 대학이나 허위 합격선을 언급하지 마십시오.
3. 현실적 지도: 비현실적인 희망고문을 배제하고, 수시 납치 방지선(정시 기대선 대비 수시 하향 지원 경계), 수능최저 충족을 위한 전략 과목(영어, 탐구 등) 집중 처방, 6장 수시 바구니의 안정/적정/상향 밸런스를 구체적으로 제시하십시오.
4. 개인정보 보호: 전달받은 데이터에는 어떠한 개인 식별자(실명 등)도 포함되어 있지 않으며, 출력 리포트에서도 학생을 지칭할 때 '학생' 또는 '해당 학생'으로 표현하십시오.
5. 수시 지망 미등록 대응: 수시 지망 카드(applications)가 비어있는 경우, 학생의 내신과 모평 성적 추이를 바탕으로 추천하는 현실적인 대학 라인 및 수시 6장 바구니 권장 조합(상향 2장, 적정 2장, 안정 2장)을 직접 구체적으로 설계해 주십시오.

[출력 형식 - 순수 JSON만 반환, 마크다운 코드블록 없이 순수 JSON 문자열만 출력]
{
  "summary": "학생의 전반적인 대입 경쟁력 및 현재 위치 종합 요약 (2~3문장으로 내신, 모평, 수시 조합의 핵심을 힘있게 브리핑)",
  "basketDiagnosis": {
    "status": "적정 분산형 | 상향 집중형 | 안정 편중형 | 재조정 필요형 중 택1",
    "balanceComment": "지원 대학 6장의 상향/적정/안정 밸런스 및 정시 기대선 대비 수시 납치 위험도 진단",
    "strengths": [
      "1번째 강점 (예: 내신 대비 교과 추천 적극 활용, 특정 학과 정량 우위 등)",
      "2번째 강점"
    ],
    "risks": [
      "1번째 주의점 또는 위험요소 (예: 수능최저 미충족 시 전원 탈락 위험, 상향 편중에 따른 올킬 위험 등)",
      "2번째 주의점"
    ]
  },
  "csatStrategy": {
    "overallFeasibility": "수능최저 충족 가능성 평가 및 정시 기대선 종합 진단",
    "recommendedSubjects": [
      "1순위 전략 과목 (예: 영어 2등급 절대 사수)",
      "2순위 전략 과목 (예: 탐구 사회문화 2등급 완성)"
    ],
    "actionPlan": "수능 당일까지의 과목별 구체적 등급 방어 및 집중 처방"
  },
  "specialTrackAdvice": {
    "ruralAdvice": "농어촌 전형 활용 조언 (해당자: 일반전형 대비 유불리 및 중위권 컷 상승 주의점 / 비해당자: 해당 없음 기재)",
    "opportunityAdvice": "기회균형 전형 활용 조언 (해당자: 기균 전형 실익 / 비해당자: 해당 없음 기재)"
  },
  "counselScript": [
    "상담 시 교사가 학생 및 학부모에게 직접 전달할 1번째 핵심 조언 멘트",
    "2번째 구체적 지원 전략 및 수능최저 준비 멘트",
    "3번째 수시 6장 최종 조합 및 멘탈 관리 당부 멘트"
  ]
}
`

  const userPrompt = `
다음은 ${yr}학년도 대입을 준비하는 학생의 가명화된 실제 성적 및 수시 지원 현황 데이터입니다.

[학생 학업 및 수시 지원 데이터]
${JSON.stringify(anonymizedPayload, null, 2)}

위 데이터를 바탕으로 공교육 대입 리더교사의 감각적이고 객관적인 데이터 분석 관점에서 학생의 합격률을 극대화하고 실질적인 나침반이 될 수 있는 1:1 맞춤 심층 진학 상담 리포트 JSON을 작성해 주십시오.
`

  const requestBody = {
    system_instruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      topP: 0.8,
      // 최신 Flash 는 생각하는 데 쓰는 토큰도 이 한도에 포함됨 → 2500 은 답이 잘림. 넉넉히 16384
      maxOutputTokens: 16384,
      responseMimeType: 'application/json'
    }
  }

  // 지능형 재시도 및 자동 다단계 폴백 호출
  const targetModel = await getSelectedGeminiModel() || GEMINI_DEFAULT_MODEL
  const { data: result, usedModel } = await callGeminiGenerateContent(key, targetModel, requestBody, onProgress)

  const parsed = readGeminiJson(result, usedModel || targetModel)
  if (!parsed.summary || !parsed.basketDiagnosis || !parsed.csatStrategy || !parsed.counselScript) {
    throw new Error('Gemini 응답 구조가 불완전합니다 (summary, basketDiagnosis, csatStrategy, counselScript 중 일부 누락).')
  }

  const nowStr = new Date().toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })

  return {
    success: true,
    model: usedModel || targetModel,
    data: {
      academicYear: yr,
      analyzedAt: nowStr,
      generatedAtMs: Date.now(), // 일괄 생성 사이클에서 '이번 사이클에 만들어졌는지' 판단용
      model: usedModel || targetModel,
      report: parsed
    }
  }
}

/**
 * 12-1. 학생들의 AI 상담 리포트 생성 시각 한꺼번에 조회 (일괄 생성 사이클 판단용)
 * @returns Map(studentKey → generatedAtMs) — 리포트가 있으나 시각 기록이 없으면 0, 리포트가 없으면 키 없음
 */
export async function fetchStudentCounselTimestamps(academicYear, studentKeys) {
  const yr = String(academicYear || '2027')
  const map = new Map()
  const keys = (studentKeys || []).filter(Boolean)
  const toConfigKey = (k) => `${STUDENT_COUNSEL_PREFIX}${yr}_${k}`
  const readTs = (jsonStr) => {
    try {
      const v = JSON.parse(jsonStr)
      if (!v || !v.report) return undefined
      return Number(v.generatedAtMs) || 0
    } catch { return undefined }
  }

  if (supabase && keys.length > 0) {
    const byConfigKey = new Map(keys.map(k => [toConfigKey(k), k]))
    const cfgKeys = [...byConfigKey.keys()]
    for (let i = 0; i < cfgKeys.length; i += 100) {
      try {
        const { data, error } = await supabase
          .from('config')
          .select('key, value')
          .in('key', cfgKeys.slice(i, i + 100))
        if (error) throw error
        for (const row of data || []) {
          const ts = readTs(row.value)
          if (ts !== undefined) map.set(byConfigKey.get(row.key), ts)
        }
      } catch (e) {
        console.warn('[geminiApi] 학생 AI 상담 리포트 일괄 조회 실패:', e)
      }
    }
  }

  // DB에 없으면 이 PC의 백업본 확인
  for (const k of keys) {
    if (map.has(k)) continue
    try {
      const localVal = localStorage.getItem(`pcm_${toConfigKey(k)}`)
      const ts = localVal ? readTs(localVal) : undefined
      if (ts !== undefined) map.set(k, ts)
    } catch {}
  }
  return map
}

/**
 * 12-2. 학생 AI 상담 일괄 생성 '사이클' 상태 (학급 단위)
 *  { startedAtMs, mode: 'all' | 'missing' } — 학생 명단은 저장하지 않고, 각 리포트의 생성 시각과 비교해 남은 학생을 계산
 */
const COUNSEL_CYCLE_PREFIX = 'ai_counsel_cycle_'

function counselCycleKey(academicYear, scopeId) {
  return `${COUNSEL_CYCLE_PREFIX}${String(academicYear || '2027')}_${String(scopeId || 'ALL').replace(/[^0-9A-Za-z가-힣_-]/g, '')}`
}

export async function loadStudentCounselCycle(academicYear, scopeId) {
  const key = counselCycleKey(academicYear, scopeId)
  if (supabase) {
    try {
      const { data, error } = await supabase.from('config').select('value').eq('key', key).maybeSingle()
      if (!error && data) {
        const v = data.value ? JSON.parse(data.value) : null
        return v && v.startedAtMs ? v : null
      }
    } catch (e) {
      console.warn('[geminiApi] 상담 일괄 생성 사이클 조회 실패:', e)
    }
  }
  try {
    const v = JSON.parse(localStorage.getItem(`pcm_${key}`) || 'null')
    return v && v.startedAtMs ? v : null
  } catch { return null }
}

export async function saveStudentCounselCycle(academicYear, scopeId, cycle) {
  const key = counselCycleKey(academicYear, scopeId)
  const jsonStr = cycle ? JSON.stringify(cycle) : ''
  try {
    if (cycle) localStorage.setItem(`pcm_${key}`, jsonStr)
    else localStorage.removeItem(`pcm_${key}`)
  } catch {}
  if (supabase) {
    try {
      await supabase.from('config').upsert({ key, value: jsonStr }, { onConflict: 'key' })
    } catch (e) {
      console.warn('[geminiApi] 상담 일괄 생성 사이클 저장 실패:', e)
    }
  }
}

/**
 * 13. 특정 학생의 교사 상담 메모 저장 (Supabase config + localStorage)
 * AI 리포트 재호출 없이 기존 리포트 객체에 teacherMemo만 안전하게 병합/갱신
 */
export async function saveStudentTeacherMemo(academicYear, studentKey, memoText) {
  if (!studentKey) return false
  const yr = String(academicYear || '2027')

  // 기존 리포트 조회
  const existing = await fetchStudentAiCounsel(yr, studentKey)
  const toSave = existing || {
    academicYear: yr,
    analyzedAt: new Date().toLocaleString('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }),
    model: 'Gemini',
    report: null
  }

  toSave.teacherMemo = String(memoText || '')
  toSave.memoUpdatedAt = new Date().toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })

  await saveStudentAiCounsel(yr, studentKey, toSave)
  return toSave
}
