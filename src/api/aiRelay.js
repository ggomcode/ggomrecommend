// AI 요청은 Supabase 서버 함수(ai-relay)를 거쳐 보낸다. 브라우저에는 AI 키가 없다.
//  돌려받는 값은 fetch 의 Response 그대로 (상태 코드·본문이 AI 서비스 답과 같음)
//  서버 함수가 거절하면(권한 없음·키 없음) relayRefused 가 붙은 오류를 던진다 → 다른 모델로 다시 시도할 일이 아님
import { supabase, getSupabaseConfig } from '../utils/supabaseClient'

/**
 * @param {'gemini'|'openai'} target
 * @param {string} path  gemini: 'models?pageSize=1000' | 'models/<id>:generateContent', openai: 'chat/completions'
 * @param {{ method?: 'GET'|'POST', payload?: any, signal?: AbortSignal }} [opt]
 */
export async function aiRelay(target, path, { method = 'POST', payload, signal } = {}) {
  const { url, anonKey } = getSupabaseConfig()
  if (!supabase || !url) throw new Error('Supabase 연결 정보가 없습니다.')
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('AI 기능은 선생님·관리자로 로그인해야 쓸 수 있습니다.')
  const res = await fetch(`${url.replace(/\/$/, '')}/functions/v1/ai-relay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ target, path, method, payload }),
    signal,
  })
  if (res.headers.get('x-relay-refused')) {
    const body = await res.json().catch(() => ({}))
    const err = new Error(body?.error?.message || 'AI 중계 서버 함수가 요청을 거절했습니다.')
    err.relayRefused = true
    throw err
  }
  return res
}

/** AI 기능을 쓸 수 있는 로그인 상태인지 (실제 권한은 서버 함수가 판단) */
export async function hasAiSession() {
  if (!supabase) return false
  const { data } = await supabase.auth.getSession()
  return !!data?.session?.access_token
}
