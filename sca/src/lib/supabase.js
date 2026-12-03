import { createClient } from '@supabase/supabase-js'

// ggomsuite(Vue)와 동일한 Supabase 프로젝트를 사용합니다.
// 1순위: 빌드 환경변수(GitHub Secrets) / 2순위: ggomsuite 초기 설정 화면에서 브라우저에 저장한 값
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || localStorage.getItem('pcm_supabase_url') || ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || localStorage.getItem('pcm_supabase_anon_key') || ''

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured) {
  // 설정이 없으면 ggomsuite 첫 화면(초기 설정)으로 이동
  window.location.replace(import.meta.env.BASE_URL || '/')
}

export const supabase = createClient(supabaseUrl || 'http://localhost', supabaseAnonKey || 'missing-key', {
  // 꼼스카 테이블은 모두 `sca` 스키마에 있습니다 (supabase_sca.sql 참고)
  db: { schema: 'sca' },
  // 로그인 세션 저장 위치/키를 ggomsuite 기본값과 동일하게 두어 교사·관리자 로그인을 공유합니다.
  // (학생·학부모는 Supabase 로그인을 쓰지 않으므로 영향 없음)
  auth: {
    persistSession: true,
  },
})
